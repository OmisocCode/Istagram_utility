import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { config, log, ROOT } from './config.ts'

/**
 * Curiosities for slide 3 of chesStrategy posts, written by CURIOSITY:
 * a Claude Code agent (.claude/agents/curiosity.md, Haiku + WebSearch/WebFetch) run headless with `claude -p`.
 *
 * Flow:  game metadata + first ~10 moves → [claude -p --agent curiosity, JSON schema] → JSON
 *        → every source URL is downloaded and must mention one of the players (otherwise dropped) → disk cache.
 * Robustness: 1 retry, then a fallback result with only the game data (no error for the user).
 * Uses the Claude Code login of this Mac (no API key). Expected latency ~20–60 s; cached results are instant.
 */

export interface GameInfo {
  white?: string
  black?: string
  event?: string
  site?: string
  date?: string
  round?: string
  result?: string
  eco?: string
  opening?: string
  firstMoves?: string // e.g. "1. e4 e5 2. Nf3 Nc6 ..."
  totalMoves?: number
}

export interface Curiosity {
  testo: string
  fonte: string // URL of the page the fact comes from
  fonteLabel: string // site name, e.g. "chessgames.com"
}

export interface CuriosityResult {
  contesto: string
  curiosita: Curiosity[]
  model: string | null
  cached: boolean
  fallback: boolean // true = CURIOSITY unavailable, only game data
  reason?: string // why CURIOSITY was unavailable (shown in the app)
}

const cacheDir = join(config.dataDir, 'cache', 'curiosita')
mkdirSync(cacheDir, { recursive: true })

const SCHEMA = JSON.stringify({
  type: 'object',
  properties: {
    contesto: { type: 'string' },
    curiosita: {
      type: 'array',
      maxItems: 3,
      items: { type: 'object', properties: { testo: { type: 'string' }, fonte: { type: 'string' } }, required: ['testo', 'fonte'] },
    },
  },
  required: ['contesto', 'curiosita'],
})

const clean = (v?: string) => (v && v !== '?' && !/^\?+/.test(v) ? v.trim() : '')

function userPrompt(g: GameInfo) {
  return [
    'Partita:',
    `- Bianco: ${clean(g.white) || 'sconosciuto'} | Nero: ${clean(g.black) || 'sconosciuto'}`,
    `- Evento: ${clean(g.event) || '?'} (${clean(g.site) || '?'}, ${clean(g.date) || '?'}, turno ${clean(g.round) || '?'})`,
    `- Risultato: ${clean(g.result) || '?'} | Apertura: ${clean(g.opening) || '?'} (${clean(g.eco) || '?'})`,
    `- Prime mosse: ${g.firstMoves || '?'}${g.totalMoves ? ` (in tutto ${g.totalMoves} semimosse)` : ''}`,
  ].join('\n')
}

function contextFallback(g: GameInfo) {
  return [[clean(g.white), clean(g.black)].filter(Boolean).join(' – '), clean(g.event), clean(g.date)?.slice(0, 4)].filter(Boolean).join(', ')
}

class AgentError extends Error {}

interface ClaudeResult {
  is_error?: boolean
  result?: string
  structured_output?: { contesto?: string; curiosita?: { testo?: string; fonte?: string }[] }
  num_turns?: number
  total_cost_usd?: number
  modelUsage?: Record<string, unknown>
}

/** Runs `claude -p --agent curiosity` and returns its parsed JSON output. */
function runAgent(g: GameInfo): Promise<ClaudeResult> {
  const args = [
    '-p', userPrompt(g),
    '--agent', 'curiosity',
    '--model', config.curiosity.model,
    '--output-format', 'json',
    '--json-schema', SCHEMA,
    '--tools', 'WebSearch,WebFetch',
    '--allowedTools', 'WebSearch,WebFetch',
    '--permission-mode', 'dontAsk',
    '--no-session-persistence',
    '--setting-sources', 'project',
  ]
  // CLAUDECODE is set when the studio is started from a terminal inside Claude: drop it so the CLI runs normally
  const { CLAUDECODE: _c, ...env } = process.env
  return new Promise((resolve, reject) => {
    const child = spawn(config.curiosity.bin, args, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (c) => (out += c))
    child.stderr.on('data', (c) => (err += c))
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      reject(new AgentError(`timeout dopo ${config.curiosity.timeoutMs / 1000} s`))
    }, config.curiosity.timeoutMs)
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(new AgentError((e as NodeJS.ErrnoException).code === 'ENOENT' ? 'Claude Code non trovato (installa la CLI "claude" o imposta CLAUDE_BIN)' : String(e)))
    })
    child.on('close', () => {
      clearTimeout(timer)
      let r: ClaudeResult
      try {
        r = JSON.parse(out)
      } catch {
        return reject(new AgentError(err.trim().split('\n').pop() || 'risposta non valida da Claude Code'))
      }
      if (r.is_error) {
        const msg = r.result ?? 'errore di Claude Code'
        return reject(new AgentError(/authenticat|login|oauth/i.test(msg) ? 'login di Claude Code scaduto: apri un terminale, lancia "claude" e fai /login' : msg))
      }
      resolve(r)
    })
  })
}

function parseOutput(r: ClaudeResult) {
  if (r.structured_output) return r.structured_output
  const text = (r.result ?? '').replace(/```(?:json)?/gi, '').trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end < start) throw new AgentError('risposta senza JSON')
  try {
    return JSON.parse(text.slice(start, end + 1)) as NonNullable<ClaudeResult['structured_output']>
  } catch {
    throw new AgentError('JSON non valido')
  }
}

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** Surnames to look for in a source page ("Kasparov, Garry" → "kasparov", "Paul Morphy" → "morphy"). */
function surnames(g: GameInfo) {
  return [g.white, g.black]
    .map((n) => clean(n))
    .filter(Boolean)
    .flatMap((n) => n.split(/\s*\/\s*/))
    .map((n) => (n.includes(',') ? n.split(',')[0] : n.split(/\s+/).pop() ?? '').trim().toLowerCase())
    .filter((s) => s.length > 2)
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/** The page must exist and mention at least one player (a source the agent made up fails here). */
async function verifySource(url: string, names: string[]) {
  if (!/^https?:\/\//.test(url)) return false
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0 ChesSpaceStudio' } })
    if (!res.ok) return false
    const page = norm(await res.text())
    return !names.length || names.some((n) => page.includes(norm(n)))
  } catch {
    return false
  }
}

export async function getCuriosities(g: GameInfo, force = false): Promise<CuriosityResult> {
  const key = createHash('sha256').update(userPrompt(g)).digest('hex').slice(0, 24)
  const file = join(cacheDir, `${key}.json`)
  if (!force && existsSync(file)) return { ...JSON.parse(readFileSync(file, 'utf8')), cached: true }

  const fallback: CuriosityResult = { contesto: contextFallback(g), curiosita: [], model: null, cached: false, fallback: true }
  let reason = ''
  for (let attempt = 1; attempt <= 2; attempt++) {
    const t0 = Date.now()
    try {
      const r = await runAgent(g)
      const data = parseOutput(r)
      const model = Object.keys(r.modelUsage ?? {})[0] ?? config.curiosity.model
      const names = surnames(g)
      const out: Curiosity[] = []
      for (const c of (data.curiosita ?? []).slice(0, 3)) {
        const testo = (c.testo ?? '').trim()
        const fonte = (c.fonte ?? '').trim()
        if (!testo) continue
        if (!(await verifySource(fonte, names))) {
          log('curiosity.source_dropped', { fonte })
          continue
        }
        out.push({ testo: testo.length > 160 ? testo.slice(0, 157) + '…' : testo, fonte, fonteLabel: host(fonte) })
      }
      log('curiosity.result', { model, ms: Date.now() - t0, turns: r.num_turns, costUsd: r.total_cost_usd, proposed: data.curiosita?.length ?? 0, verified: out.length })
      // the subtitle must be a short "who, where, when": anything else falls back to the game data
      const contesto = (data.contesto ?? '').trim()
      const okContesto = contesto && contesto.length <= 90 && !/fonti?|eco\b|\(non /i.test(contesto)
      const result: CuriosityResult = { contesto: okContesto ? contesto : contextFallback(g), curiosita: out, model, cached: false, fallback: false }
      writeFileSync(file, JSON.stringify(result, null, 1))
      return result
    } catch (e) {
      reason = (e as Error).message.slice(0, 200)
      log('curiosity.attempt_failed', { attempt, ms: Date.now() - t0, error: reason })
      if (/non trovato|login/.test(reason)) break // retrying won't help
    }
  }
  return { ...fallback, reason }
}
