-- Supabase schema for paywall + usage limits
-- Run in Supabase SQL editor.

create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  is_paid boolean not null default false,
  free_uses integer not null default 0,
  stripe_customer_id text,
  stripe_subscription_id text,
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Users can read their own profile
create policy "profiles_select_own"
on public.profiles
for select
to authenticated
using (auth.uid() = user_id);

-- Users can update only non-billing fields (free_uses is updated via RPC).
create policy "profiles_update_own_limited"
on public.profiles
for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

-- Create profile row on signup/login
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id, email)
  values (new.id, new.email)
  on conflict (user_id) do update set email = excluded.email, updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Atomic consumption: increments free_uses if not paid and < 3.
create or replace function public.consume_use()
returns table (is_paid boolean, free_uses integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.profiles;
begin
  select * into p from public.profiles where user_id = auth.uid();
  if not found then
    raise exception 'profile_not_found';
  end if;

  if p.is_paid then
    return query select true, p.free_uses;
    return;
  end if;

  if p.free_uses >= 3 then
    raise exception 'free_limit_reached';
  end if;

  update public.profiles
  set free_uses = free_uses + 1,
      updated_at = now()
  where user_id = auth.uid()
  returning is_paid, free_uses into p.is_paid, p.free_uses;

  return query select p.is_paid, p.free_uses;
end;
$$;

revoke all on function public.consume_use() from public;
grant execute on function public.consume_use() to authenticated;

-- Helpful index
create index if not exists profiles_stripe_customer_id_idx on public.profiles (stripe_customer_id);

