import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { config, log, ROOT } from './config.ts'

/**
 * AItalia News: the daily edition (three distinct stories: the one most covered by the left-wing press
 * with the right's comment, a neutral one, the one most covered by the right-wing press with the left's comment) written by the
 * "giornalisti" newsroom, a separate Claude Code project in giornalisti/ (CLAUDE.md = editor-in-chief
 * instructions, .claude/agents/desk-*.md = one journalist per area, testate.json = allowed outlets).
 *
 * Flow:  POST /api/edizione → claude -p (editor-in-chief, Sonnet 5.5, effort medium) in giornalisti/
 *          → round 1 [desk-sinistra ‖ desk-centro ‖ desk-destra]: stories of the day (WebSearch + WebFetch on the allowed outlets only)
 *          → editor picks 3 distinct stories → round 2 [desk-destra ‖ desk-sinistra]: reactions of the other side
 *          → editor writes the slides → JSON (schema) → sources checked (allowed domain + page exists)
 *          → giornalisti/edizioni/YYYY-MM-DD.json
 * WebFetch is allowed only on the domains in testate.json (permission rules, dontAsk mode).
 * Runs in the background: the site polls GET /api/edizione. Expected 3–6 min, timeout NEWS_TIMEOUT_S.
 * Robustness: --fallback-model if the primary is overloaded; 1 retry on failure; result never invented.
 */

export type Area = 'sinistra' | 'centro' | 'destra'
const AREAS: Area[] = ['sinistra', 'centro', 'destra']

export interface Fonte { testata: string; url: string; verificata: boolean }
/** testo = the three paragraphs as shown on the slide (notizia, *Sinistra:* …, *Destra:* …), composed by the server. */
export interface NewsSlide { area: Area; tema: string; titolo: string; testo: string; notizia: string; lettura_sinistra: string; lettura_destra: string; fonti: Fonte[] }
export interface Edition { data: string; slides: NewsSlide[]; nota: string; model: string; costUsd?: number; ms: number; scartate: string[] }

export interface Job {
  status: 'idle' | 'running' | 'done' | 'error'
  startedAt?: number
  endedAt?: number
  progress: string[]
  error?: string
  edition?: Edition
}

const DIR = join(ROOT, 'giornalisti')
const EDITIONS = join(DIR, 'edizioni')
mkdirSync(EDITIONS, { recursive: true })

let job: Job = { status: 'idle', progress: [] }

/** Called once when a run ends (done or error): the Telegram bot uses it for /day_news. */
const listeners = new Set<(j: Job) => void>()
export const onEditionEnd = (fn: (j: Job) => void) => listeners.add(fn)
const ended = () => listeners.forEach((fn) => { try { fn(job) } catch (e) { log('news.listener_error', { error: String(e) }) } })

/** Today in Italy, YYYY-MM-DD. */
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' })

interface Testata { nome: string; dominio: string }
function testate(): Record<Area, Testata[]> {
  const t = JSON.parse(readFileSync(join(DIR, 'testate.json'), 'utf8'))
  return { sinistra: t.sinistra ?? [], centro: t.centro ?? [], destra: t.destra ?? [] }
}

const SCHEMA = JSON.stringify({
  type: 'object',
  properties: {
    data: { type: 'string' },
    slides: {
      type: 'array',
      minItems: 3,
      maxItems: 3,
      items: {
        type: 'object',
        properties: {
          area: { type: 'string', enum: AREAS },
          tema: { type: 'string' },
          titolo: { type: 'string' },
          notizia: { type: 'string' },
          lettura_sinistra: { type: 'string' },
          lettura_destra: { type: 'string' },
          fonti: { type: 'array', items: { type: 'object', properties: { testata: { type: 'string' }, url: { type: 'string' } }, required: ['testata', 'url'] } },
        },
        required: ['area', 'tema', 'titolo', 'notizia', 'lettura_sinistra', 'lettura_destra', 'fonti'],
      },
    },
    nota: { type: 'string' },
  },
  required: ['data', 'slides'],
})

class NewsError extends Error {}

type Raw = { data?: string; slides?: { area?: string; tema?: string; titolo?: string; notizia?: string; lettura_sinistra?: string; lettura_destra?: string; testo?: string; fonti?: { testata?: string; url?: string }[] }[]; nota?: string }

const DESK_LABEL: Record<string, string> = { 'desk-sinistra': 'Desk sinistra', 'desk-centro': 'Desk centro', 'desk-destra': 'Desk destra' }

/** Runs the editor-in-chief headless in giornalisti/ and streams progress into job.progress. */
function runNewsroom(): Promise<{ raw: Raw; model: string; costUsd?: number }> {
  const t = testate()
  const domains = [...new Set(AREAS.flatMap((a) => t[a].map((x) => x.dominio)))]
  const prompt = `Prepara l'edizione di AItalia News di oggi, ${today()}, seguendo la procedura del caporedattore in CLAUDE.md.`
  const args = [
    '-p', prompt,
    '--model', config.news.model,
    '--effort', config.news.effort,
    '--fallback-model', config.news.fallbackModel,
    '--output-format', 'stream-json',
    '--verbose',
    '--json-schema', SCHEMA,
    '--tools', 'Agent,Read,WebSearch,WebFetch',
    '--permission-mode', 'dontAsk',
    '--no-session-persistence',
    '--setting-sources', 'project',
    '--allowedTools', 'Agent', 'Read', 'WebSearch', ...domains.map((d) => `WebFetch(domain:${d})`), ...domains.map((d) => `WebFetch(domain:www.${d})`),
  ]
  const { CLAUDECODE: _c, ...env } = process.env
  return new Promise((resolve, reject) => {
    const child = spawn(config.news.bin, args, { cwd: DIR, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let buf = ''
    let err = ''
    let result: Record<string, unknown> | null = null
    let searches = 0
    let pages = 0
    const note = (s: string) => job.progress.push(s)
    child.stdout.on('data', (c) => {
      buf += c
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line) continue
        let ev: { type?: string; message?: { content?: { type?: string; name?: string; input?: Record<string, unknown> }[] } } & Record<string, unknown>
        try {
          ev = JSON.parse(line)
        } catch {
          continue
        }
        if (ev.type === 'result') result = ev
        if (ev.type !== 'assistant') continue
        for (const part of ev.message?.content ?? []) {
          if (part.type !== 'tool_use') continue
          if (part.name === 'Agent' || part.name === 'Task') {
            const who = String(part.input?.subagent_type ?? '')
            note(`${DESK_LABEL[who] ?? who} al lavoro`)
          } else if (part.name === 'WebSearch') searches++
          else if (part.name === 'WebFetch') pages++
        }
        job.progress = job.progress.filter((p) => !p.startsWith('Letture:'))
        if (searches + pages) note(`Letture: ${pages} pagine aperte, ${searches} ricerche`)
      }
    })
    child.stderr.on('data', (c) => (err += c))
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      reject(new NewsError(`timeout dopo ${config.news.timeoutMs / 60000} minuti`))
    }, config.news.timeoutMs)
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(new NewsError((e as NodeJS.ErrnoException).code === 'ENOENT' ? 'Claude Code non trovato (installa la CLI "claude" o imposta CLAUDE_BIN)' : String(e)))
    })
    child.on('close', () => {
      clearTimeout(timer)
      if (!result) return reject(new NewsError(err.trim().split('\n').pop() || 'nessuna risposta dalla redazione'))
      if (result.is_error) {
        const msg = String(result.result ?? 'errore di Claude Code')
        return reject(new NewsError(/authenticat|login|oauth/i.test(msg) ? 'login di Claude Code scaduto: apri un terminale, lancia "claude" e fai /login' : msg.slice(0, 300)))
      }
      let raw = result.structured_output as Raw | undefined
      if (!raw) {
        const text = String(result.result ?? '').replace(/```(?:json)?/gi, '')
        const a = text.indexOf('{')
        const b = text.lastIndexOf('}')
        try {
          raw = JSON.parse(text.slice(a, b + 1))
        } catch {
          return reject(new NewsError('la redazione non ha restituito un JSON valido'))
        }
      }
      const model = Object.keys((result.modelUsage as Record<string, unknown>) ?? {}).join(', ') || config.news.model
      resolve({ raw: raw!, model, costUsd: result.total_cost_usd as number | undefined })
    })
  })
}

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** A source must be on an allowed outlet (green/red slides: any area, the comment of the other side is usually on its press; white: centre only). The page must not be missing (404/410); bot blocks (403…) are kept as unverified. */
async function checkSource(url: string, allowed: Testata[]): Promise<boolean | null> {
  const h = host(url)
  if (!/^https?:\/\//.test(url) || !allowed.some((t) => h === t.dominio || h.endsWith('.' + t.dominio))) return null
  if (new URL(url).pathname.replace(/\/+$/, '') === '') return null // a home page is not a source
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) AItaliaNewsStudio' } })
    if (res.status === 404 || res.status === 410) return null
    return res.ok
  } catch {
    return false
  }
}

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)

/** strict = first attempt: a green/red slide without both readings is rejected (the whole edition is redone once). */
async function clean(raw: Raw, model: string, costUsd: number | undefined, ms: number, strict: boolean): Promise<Edition> {
  const t = testate()
  const scartate: string[] = []
  const slides: NewsSlide[] = []
  const mancanti: string[] = [] // green/red slide without one of the two readings: kept, flagged in the note
  for (const area of AREAS) {
    const s = raw.slides?.find((x) => x.area === area)
    if (!s) throw new NewsError(`manca la slide ${area}`)
    const fonti: Fonte[] = []
    for (const f of (s.fonti ?? []).slice(0, 3)) {
      const url = (f.url ?? '').trim()
      const ok = await checkSource(url, area === 'centro' ? t.centro : [...t.sinistra, ...t.centro, ...t.destra])
      if (ok === null) {
        scartate.push(url)
        log('news.source_dropped', { area, url })
        continue
      }
      fonti.push({ testata: (f.testata ?? host(url)).trim(), url, verificata: ok })
    }
    // three paragraphs: the fact, then the reading of each side (the neutral slide may have none)
    const notizia = cut((s.notizia ?? s.testo ?? '').trim(), area === 'centro' ? 480 : 260) // the white slide has no readings: about twice the text
    const ls = cut((s.lettura_sinistra ?? '').trim(), 220)
    const ld = cut((s.lettura_destra ?? '').trim(), 220)
    const testo = [notizia, ls && `*Sinistra:* ${ls}`, ld && `*Destra:* ${ld}`].filter(Boolean).join('\n\n')
    if (area !== 'centro' && !(ls && ld)) {
      const msg = `slide ${area}: manca la lettura ${ls ? 'della destra' : 'della sinistra'}`
      if (strict) throw new NewsError(msg)
      mancanti.push(msg)
    }
    slides.push({ area, tema: cut((s.tema ?? '').trim(), 40), titolo: cut((s.titolo ?? '').trim(), 100), testo, notizia, lettura_sinistra: ls, lettura_destra: ld, fonti })
  }
  // the three stories must be distinct: the same theme twice means the editor broke the rules (→ retry)
  const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ' ').trim()
  const temi = slides.map((x) => norm(x.tema))
  if (new Set(temi).size < 3) throw new NewsError(`le tre notizie non sono distinte (temi: ${slides.map((x) => x.tema).join(' / ')})`)
  return { data: today(), slides, nota: [...mancanti, (raw.nota ?? '').trim()].filter(Boolean).join(' · '), model, costUsd, ms, scartate }
}

async function produce() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const t0 = Date.now()
    try {
      const { raw, model, costUsd } = await runNewsroom()
      job.progress.push('Controllo delle fonti…')
      const edition = await clean(raw, model, costUsd, Date.now() - t0, attempt === 1)
      writeFileSync(join(EDITIONS, `${edition.data}.json`), JSON.stringify(edition, null, 2))
      log('news.edition', { data: edition.data, model, ms: edition.ms, costUsd, temi: edition.slides.map((s) => s.tema), fonti: edition.slides.map((s) => s.fonti.length), scartate: edition.scartate.length })
      job = { ...job, status: 'done', endedAt: Date.now(), edition }
      ended()
      return
    } catch (e) {
      const msg = (e as Error).message
      log('news.attempt_failed', { attempt, ms: Date.now() - t0, error: msg.slice(0, 200) })
      if (attempt === 2 || /non trovato|login|timeout/.test(msg)) {
        job = { ...job, status: 'error', endedAt: Date.now(), error: msg }
        ended()
        return
      }
      job.progress.push(`Primo tentativo fallito (${msg.slice(0, 80)}): riprovo…`)
    }
  }
}

/** Today's edition from disk (no new run) unless force; otherwise starts the newsroom in the background. */
export function startEdition(force = false): Job {
  if (job.status === 'running') return job
  const file = join(EDITIONS, `${today()}.json`)
  if (!force && existsSync(file)) {
    job = { status: 'done', progress: ['Edizione di oggi già pronta (salvata)'], edition: JSON.parse(readFileSync(file, 'utf8')), startedAt: Date.now(), endedAt: Date.now() }
    return job
  }
  job = { status: 'running', startedAt: Date.now(), progress: ['Il caporedattore apre la riunione di redazione…'] }
  produce().catch((e) => {
    job = { ...job, status: 'error', error: String(e) }
    ended()
  })
  return job
}

export const editionStatus = () => job

/** Saved editions, newest first (the studio imports the ones made from Telegram). */
export function listEditions(limit = 30): Edition[] {
  return readdirSync(EDITIONS)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort()
    .reverse()
    .slice(0, limit)
    .map((f) => JSON.parse(readFileSync(join(EDITIONS, f), 'utf8')))
}

export const todayEdition = (): Edition | null => {
  const file = join(EDITIONS, `${today()}.json`)
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}
export { today }
