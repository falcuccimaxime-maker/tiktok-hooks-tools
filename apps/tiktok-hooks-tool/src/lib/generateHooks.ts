export type HookTone = 'bold' | 'curious' | 'educational'

export type HookOptions = {
  tone: HookTone
  includeCta: boolean
}

export type HookOutput = {
  hooks: string[]
  signals: {
    product: string
    audience: string | null
    mainBenefit: string | null
    without: string | null
    time: string | null
    keywords: string[]
  }
}

const STOPWORDS = new Set(
  [
    'a',
    'an',
    'the',
    'and',
    'or',
    'but',
    'to',
    'of',
    'in',
    'on',
    'for',
    'with',
    'without',
    'from',
    'by',
    'at',
    'as',
    'is',
    'are',
    'was',
    'were',
    'be',
    'been',
    'being',
    'this',
    'that',
    'these',
    'those',
    'it',
    'its',
    'you',
    'your',
    'we',
    'our',
    'they',
    'their',
    'i',
    'my',
    'me',
    'so',
    'if',
    'then',
    'than',
    'just',
    'only',
    'really',
    'very',
    'get',
    'got',
    'make',
    'made',
    'helps',
    'help',
    'using',
    'use',
    'app',
    'tool',
    'product',
    'service',
  ].map((s) => s.toLowerCase()),
)

function clampLen(s: string, max = 88): string {
  const t = s.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  return `${t.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}

function hashString(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(seed: number): () => number {
  return function rng() {
    let t = (seed += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function uniqByLower(items: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const it of items) {
    const key = it.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(it)
  }
  return out
}

function extractAudience(desc: string): string | null {
  const m =
    desc.match(/\bfor\s+([^.!\n]+)/i) ||
    desc.match(/\bdesigned\s+for\s+([^.!\n]+)/i) ||
    desc.match(/\bmade\s+for\s+([^.!\n]+)/i)
  if (!m) return null
  const raw = m[1].trim()
  return raw ? clampLen(raw, 42) : null
}

function extractWithout(desc: string): string | null {
  const m = desc.match(/\bwithout\s+([^.!\n]+)/i)
  if (!m) return null
  const raw = m[1].trim()
  return raw ? clampLen(raw, 42) : null
}

function extractTime(desc: string): string | null {
  const m = desc.match(/\b(in|within)\s+(\d+\s*(seconds?|mins?|minutes?|hours?|days?|weeks?))\b/i)
  if (m) return m[2].replace(/\s+/g, ' ').trim()
  const m2 = desc.match(/\b(\d+\s*(seconds?|mins?|minutes?|hours?|days?|weeks?))\b/i)
  return m2 ? m2[1].replace(/\s+/g, ' ').trim() : null
}

function extractKeywords(desc: string, limit = 8): string[] {
  const words = desc
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w))

  const counts = new Map<string, number>()
  for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1)

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([w]) => w)
}

function extractMainBenefit(desc: string): string | null {
  const patterns = [
    /\b(save|cuts?|reduce|reduces|reduce)\s+([^.!\n]+)/i,
    /\b(increase|boost|grow|improve|improves)\s+([^.!\n]+)/i,
    /\b(helps?|lets\s+you)\s+([^.!\n]+)/i,
    /\b(get|achieve)\s+([^.!\n]+)/i,
  ]
  for (const p of patterns) {
    const m = desc.match(p)
    if (!m) continue
    const tail = m[2].trim()
    if (!tail) continue
    return clampLen(`${m[1]} ${tail}`, 52)
  }
  return null
}

function guessProductName(desc: string): string {
  const firstLine = desc.split('\n').map((l) => l.trim()).find(Boolean) ?? 'this product'
  const firstSentence = firstLine.split(/[.!?]/).map((s) => s.trim()).find(Boolean) ?? firstLine
  return clampLen(firstSentence, 40)
}

function templateSet(tone: HookTone): string[] {
  if (tone === 'educational') {
    return [
      "3 mistakes people make with {keyword} (and how {product} fixes it)",
      'Here’s the simple way to {benefit}',
      'If you’re {audience}, watch this before you buy anything for {keyword}',
      'The fastest way I’ve found to {benefit}',
      'Stop doing {keyword} like this… do this instead',
      'The “boring” tweak that makes {keyword} work',
      'I tested {product} so you don’t have to—here’s what happened',
      'This is why {keyword} feels hard (and how to make it easy)',
      'You can {benefit} in {time}—here’s the system',
      'The checklist I wish I had for {keyword}',
    ]
  }
  if (tone === 'bold') {
    return [
      'I’m done doing {keyword} the hard way.',
      'This is the {keyword} hack nobody talks about.',
      'If you’re still doing {keyword} manually, you’re wasting time.',
      'Hot take: {keyword} is broken—unless you do this.',
      'I replaced my old setup with {product}. Zero regrets.',
      'This should be illegal… it makes {keyword} too easy.',
      'The only {keyword} thing I’d keep in 2026.',
      'I wish someone told me this sooner about {keyword}.',
      'I tried {product} for 7 days. Here’s the truth.',
      'POV: you finally {benefit}.',
    ]
  }

  return [
    'Wait… you can {benefit} like this?',
    'I wish I found this earlier for {keyword}.',
    'This is how I {benefit} without {without}.',
    'If you’re {audience}, you need this.',
    'I didn’t believe this worked until I tried {product}.',
    'Nobody warned me {keyword} could be this simple.',
    'The “one tiny change” that makes {keyword} easier.',
    'Here’s what I’d do if I had to start over with {keyword}.',
    'I’m not gatekeeping this {keyword} trick anymore.',
    'This took me 5 minutes and saved me hours.',
  ]
}

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '')
}

export function generateHooks(description: string, options: HookOptions): HookOutput {
  const desc = description.trim()
  const product = guessProductName(desc)
  const audience = extractAudience(desc)
  const without = extractWithout(desc)
  const time = extractTime(desc)
  const keywords = extractKeywords(desc, 8)
  const mainBenefit = extractMainBenefit(desc)

  const keyword = keywords[0] ?? 'this'
  const benefit = mainBenefit ?? `make ${keyword} easier`

  const vars: Record<string, string> = {
    product,
    audience: audience ?? 'trying to level up',
    without: without ?? 'extra effort',
    time: time ?? '5 minutes',
    keyword,
    benefit,
  }

  const templates = templateSet(options.tone)
  const seed = hashString(`${options.tone}|${options.includeCta ? 'cta' : 'nocta'}|${desc}`)
  const rnd = mulberry32(seed)

  const shuffled = [...templates].sort(() => rnd() - 0.5)
  const hooks: string[] = []

  for (const t of shuffled) {
    let h = fill(t, vars)
    h = h.replace(/\s+/g, ' ').trim()
    if (!h) continue
    if (options.includeCta) h = `${h} (save this)`
    hooks.push(clampLen(h, 92))
    if (hooks.length >= 10) break
  }

  return {
    hooks: uniqByLower(hooks).slice(0, 10),
    signals: { product, audience, mainBenefit, without, time, keywords },
  }
}

