import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import type { IncomingMessage, ServerResponse } from 'http'

function json(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(data))
}

function getBearerToken(req: IncomingMessage): string | null {
  const h = req.headers.authorization
  if (!h || typeof h !== 'string') return null
  const m = h.match(/^Bearer\s+(.+)$/i)
  return m?.[1] ?? null
}

export default async function handler(req: IncomingMessage & { method?: string }, res: ServerResponse) {
  if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' })

  const stripeSecretKey = process.env.STRIPE_SECRET_KEY
  const stripePriceId = process.env.STRIPE_PRICE_ID
  const supabaseUrl = process.env.SUPABASE_URL
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const appUrl = process.env.APP_URL

  if (!stripeSecretKey || !stripePriceId || !supabaseUrl || !supabaseServiceRoleKey || !appUrl) {
    return json(res, 500, { error: 'missing_server_env' })
  }

  const token = getBearerToken(req)
  if (!token) return json(res, 401, { error: 'missing_auth' })

  const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey)
  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token)
  if (userErr || !userData.user) return json(res, 401, { error: 'invalid_auth' })
  const user = userData.user

  const stripe = new Stripe(stripeSecretKey, { apiVersion: '2025-02-24.acacia' })

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('stripe_customer_id, is_paid')
    .eq('user_id', user.id)
    .maybeSingle()

  if (profile?.is_paid) return json(res, 200, { alreadyPaid: true })

  let customerId = profile?.stripe_customer_id ?? null
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: user.email ?? undefined,
      metadata: { user_id: user.id },
    })
    customerId = customer.id
    await supabaseAdmin
      .from('profiles')
      .update({ stripe_customer_id: customerId })
      .eq('user_id', user.id)
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: customerId,
    client_reference_id: user.id,
    line_items: [{ price: stripePriceId, quantity: 1 }],
    allow_promotion_codes: true,
    success_url: `${appUrl}/?checkout=success`,
    cancel_url: `${appUrl}/?checkout=cancel`,
    subscription_data: {
      metadata: { user_id: user.id },
    },
    metadata: { user_id: user.id },
  })

  return json(res, 200, { url: session.url })
}

