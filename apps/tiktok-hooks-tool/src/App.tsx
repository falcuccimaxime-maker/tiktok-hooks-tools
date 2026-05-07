import type { FormEvent } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { generateHooks, type HookTone } from './lib/generateHooks'
import { supabase } from './lib/supabaseClient'

function copyToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
  const el = document.createElement('textarea')
  el.value = text
  el.style.position = 'fixed'
  el.style.left = '-9999px'
  document.body.appendChild(el)
  el.focus()
  el.select()
  document.execCommand('copy')
  document.body.removeChild(el)
  return Promise.resolve()
}

function toCsvRow(values: string[]): string {
  return values
    .map((v) => {
      const s = `${v ?? ''}`
      const escaped = s.replace(/"/g, '""')
      return `"${escaped}"`
    })
    .join(',')
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === 'string') return e
  return 'Something went wrong'
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

export default function App() {
  const [email, setEmail] = useState('')
  const [authEmailSent, setAuthEmailSent] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [isAuthBusy, setIsAuthBusy] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [profile, setProfile] = useState<{ is_paid: boolean; free_uses: number; email?: string | null } | null>(
    null,
  )
  const [isBillingBusy, setIsBillingBusy] = useState(false)

  const [description, setDescription] = useState('')
  const [tone, setTone] = useState<HookTone>('curious')
  const [includeCta, setIncludeCta] = useState(true)
  const [hooks, setHooks] = useState<string[]>([])
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null)
  const [bulkCopied, setBulkCopied] = useState(false)

  const canGenerate = description.trim().length > 10

  const remainingFree = profile?.is_paid ? Infinity : Math.max(0, 3 - (profile?.free_uses ?? 0))
  const isPaywalled = !profile?.is_paid && (profile?.free_uses ?? 0) >= 3

  useEffect(() => {
    let mounted = true

    const sync = async () => {
      const { data } = await supabase.auth.getSession()
      const uid = data.session?.user.id ?? null
      if (!mounted) return
      setUserId(uid)
    }

    void sync()

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null)
      setProfile(null)
      setAuthEmailSent(false)
      setAuthError(null)
    })

    return () => {
      mounted = false
      sub.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!userId) return
    let cancelled = false

    const loadProfile = async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('is_paid, free_uses, email')
        .eq('user_id', userId)
        .maybeSingle()

      if (cancelled) return
      if (error) {
        setProfile({ is_paid: false, free_uses: 0 })
        return
      }
      setProfile(data ? { is_paid: data.is_paid, free_uses: data.free_uses, email: data.email } : { is_paid: false, free_uses: 0 })
    }

    void loadProfile()
    return () => {
      cancelled = true
    }
  }, [userId])

  const meta = useMemo(() => {
    if (!description.trim()) return null
    try {
      return generateHooks(description, { tone, includeCta }).signals
    } catch {
      return null
    }
  }, [description, includeCta, tone])

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!canGenerate) return
    if (!profile) return
    if (isPaywalled) return

    const out = generateHooks(description, { tone, includeCta })
    setHooks(out.hooks)
    setCopiedIndex(null)
    setBulkCopied(false)

    if (!profile.is_paid) {
      const consume = async () => {
        try {
          const { data } = await supabase.rpc('consume_use')
          if (!data || !Array.isArray(data) || !data[0]) return
          setProfile((p) =>
            p ? { ...p, free_uses: data[0].free_uses, is_paid: data[0].is_paid } : p,
          )
        } catch {
          // ignore
        }
      }
      void consume()
    }
  }

  const sendMagicLink = async () => {
    setIsAuthBusy(true)
    setAuthError(null)
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: window.location.origin },
      })
      if (error) throw error
      setAuthEmailSent(true)
    } catch (e: unknown) {
      setAuthError(errorMessage(e) || 'Failed to send magic link')
    } finally {
      setIsAuthBusy(false)
    }
  }

  const startCheckout = async () => {
    setIsBillingBusy(true)
    try {
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      if (!token) throw new Error('Missing session')

      const res = await fetch('/api/create-checkout-session', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      const payload: unknown = await res.json()
      const payloadObj = isRecord(payload) ? payload : {}
      const err = typeof payloadObj.error === 'string' ? payloadObj.error : null
      if (!res.ok) throw new Error(err ?? 'Checkout failed')
      if (payloadObj.alreadyPaid === true) return
      const url = typeof payloadObj.url === 'string' ? payloadObj.url : null
      if (url) window.location.href = url
    } catch {
      // ignore
    } finally {
      setIsBillingBusy(false)
    }
  }

  const signOut = async () => {
    await supabase.auth.signOut()
    setHooks([])
    setDescription('')
  }

  return (
    <main className="page">
      <section className="card">
        <header className="header">
          <h1 className="title">TikTok Hook Generator</h1>
          <p className="subtitle">Paste your product description and get 10 hooks you can use today.</p>
        </header>

        {!userId ? (
          <section className="auth">
            <div className="authRow">
              <div>
                <h2 className="sectionTitle">Sign in to continue</h2>
                <p className="sectionSubtitle">Free includes 3 generations. Paid is unlimited.</p>
              </div>
              <span className="pill">Free: 3 uses</span>
            </div>

            <label className="label" htmlFor="email">
              Email
            </label>
            <div className="authActions">
              <input
                id="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                inputMode="email"
                autoComplete="email"
              />
              <button
                type="button"
                className="button"
                onClick={() => void sendMagicLink()}
                disabled={isAuthBusy || email.trim().length < 5}
              >
                {isAuthBusy ? 'Sending…' : 'Send magic link'}
              </button>
            </div>
            {authEmailSent ? <p className="hint">Check your inbox. Click the link to sign in.</p> : null}
            {authError ? <p className="error">{authError}</p> : null}
          </section>
        ) : (
          <div className="topbar">
            <div className="topbarLeft">
              <span className="pill">{profile?.is_paid ? 'Paid: unlimited' : `Free: ${remainingFree}/3 left`}</span>
              <span className="hint">{profile?.email ?? ''}</span>
            </div>
            <div className="topbarRight">
              {!profile?.is_paid ? (
                <button type="button" className="smallButton smallButtonSecondary" onClick={() => void startCheckout()} disabled={isBillingBusy}>
                  {isBillingBusy ? 'Opening…' : 'Upgrade'}
                </button>
              ) : null}
              <button type="button" className="smallButton smallButtonSecondary" onClick={() => void signOut()}>
                Sign out
              </button>
            </div>
          </div>
        )}

        <form className="form" onSubmit={onSubmit}>
          <label className="label" htmlFor="desc">
            Product description
          </label>
          <textarea
            id="desc"
            className="textarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Example: A chrome extension for busy founders that turns meeting notes into actionable tasks in 30 seconds, without templates."
            rows={6}
          />

          <div className="controls">
            <div className="control">
              <span className="controlLabel">Tone</span>
              <div className="segmented" role="group" aria-label="Tone">
                {(['curious', 'bold', 'educational'] as HookTone[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={t === tone ? 'segBtn segBtnActive' : 'segBtn'}
                    onClick={() => setTone(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <label className="checkbox">
              <input
                type="checkbox"
                checked={includeCta}
                onChange={(e) => setIncludeCta(e.target.checked)}
              />
              <span>Add “save this” CTA</span>
            </label>
          </div>

          <div className="actions">
            <button className="button" type="submit" disabled={!canGenerate}>
              Generate 10 hooks
            </button>
            <span className="hint">
              Tip: mention who it’s for + the main outcome + a time claim.
            </span>
          </div>
        </form>

        {userId && profile && isPaywalled ? (
          <section className="paywall">
            <h2 className="sectionTitle">You’ve used your 3 free generations</h2>
            <p className="sectionSubtitle">Upgrade for unlimited hooks.</p>
            <button type="button" className="button" onClick={() => void startCheckout()} disabled={isBillingBusy}>
              {isBillingBusy ? 'Opening…' : 'Upgrade to unlimited'}
            </button>
          </section>
        ) : null}

        <section className="output" aria-live="polite">
          <div className="outputHeader">
            <h2 className="outputTitle">Hooks</h2>
            <div className="outputActions">
              {hooks.length ? (
                <>
                  <button
                    type="button"
                    className="smallButton smallButtonSecondary"
                    onClick={async () => {
                      const all = hooks.map((h) => `- ${h}`).join('\n')
                      await copyToClipboard(all)
                      setBulkCopied(true)
                      window.setTimeout(() => setBulkCopied(false), 900)
                    }}
                  >
                    {bulkCopied ? 'Copied all' : 'Copy all'}
                  </button>
                  <button
                    type="button"
                    className="smallButton smallButtonSecondary"
                    onClick={() => {
                      const header = toCsvRow(['index', 'hook', 'tone', 'includeCta'])
                      const rows = hooks.map((h, i) => toCsvRow([String(i + 1), h, tone, String(includeCta)]))
                      const csv = [header, ...rows].join('\n')
                      const name = slugify(description.split('\n')[0] ?? '') || 'hooks'
                      downloadTextFile(`tiktok-hooks-${name}.csv`, csv, 'text/csv;charset=utf-8')
                    }}
                  >
                    Export CSV
                  </button>
                </>
              ) : null}
              <span className="pill">{hooks.length ? `${hooks.length}/10` : '—'}</span>
            </div>
          </div>

          {hooks.length ? (
            <ol className="list">
              {hooks.map((h, i) => (
                <li key={`${i}-${h}`} className="listItem">
                  <p className="hook">{h}</p>
                  <button
                    type="button"
                    className="smallButton"
                    onClick={async () => {
                      await copyToClipboard(h)
                      setCopiedIndex(i)
                      window.setTimeout(() => setCopiedIndex((x) => (x === i ? null : x)), 900)
                    }}
                  >
                    {copiedIndex === i ? 'Copied' : 'Copy'}
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="empty">Generate hooks to see them here.</p>
          )}

          {meta ? (
            <div className="meta">
              <div className="metaRow">
                <span className="metaLabel">Detected keywords</span>
                <span className="metaValue">{meta.keywords.slice(0, 5).join(', ') || '—'}</span>
              </div>
            </div>
          ) : null}
        </section>
      </section>
    </main>
  )
}
