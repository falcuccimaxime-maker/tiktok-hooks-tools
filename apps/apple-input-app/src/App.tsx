import type { FormEvent } from 'react'
import { useMemo, useState } from 'react'

type Result = {
  normalized: string
  chars: number
  words: number
}

function toTitleCase(s: string): string {
  return s.replace(/\S+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
}

function computeResult(raw: string): Result {
  const normalized = toTitleCase(raw.trim().replace(/\s+/g, ' '))
  const chars = raw.length
  const words = raw.trim() ? raw.trim().split(/\s+/).length : 0
  return { normalized, chars, words }
}

export default function App() {
  const [value, setValue] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  const trimmed = value.trim()
  const canSubmit = trimmed.length > 0 && !isLoading

  const subtitle = useMemo(() => {
    if (!result) return 'Type something, then press Enter.'
    return 'Done. Edit your text to try again.'
  }, [result])

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return

    setIsLoading(true)
    window.setTimeout(() => {
      setResult(computeResult(value))
      setIsLoading(false)
    }, 200)
  }

  return (
    <main className="page">
      <section className="card">
        <header className="header">
          <h1 className="title">Minimal input app</h1>
          <p className="subtitle">{subtitle}</p>
        </header>

        <form className="form" onSubmit={onSubmit}>
          <label className="label" htmlFor="input">
            Input
          </label>
          <div className="row">
            <input
              id="input"
              className="input"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="e.g. hello world"
              autoComplete="off"
              inputMode="text"
              aria-describedby="hint"
            />
            <button className="button" type="submit" disabled={!canSubmit}>
              {isLoading ? 'Working…' : 'Run'}
            </button>
          </div>
          <p id="hint" className="hint">
            Your input stays local in the browser.
          </p>
        </form>

        <section className="output">
          <div className="outputHeader">
            <h2 className="outputTitle">Result</h2>
            {result ? <span className="pill">OK</span> : <span className="pill">—</span>}
          </div>

          {result ? (
            <dl className="kv">
              <div className="kvRow">
                <dt>Normalized</dt>
                <dd className="mono">{result.normalized}</dd>
              </div>
              <div className="kvRow">
                <dt>Characters</dt>
                <dd>{result.chars}</dd>
              </div>
              <div className="kvRow">
                <dt>Words</dt>
                <dd>{result.words}</dd>
              </div>
            </dl>
          ) : (
            <p className="empty">No result yet.</p>
          )}
        </section>
      </section>
    </main>
  )
}
