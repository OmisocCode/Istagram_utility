import { existsSync, readFileSync, watchFile, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { parseEnv } from 'node:util'

/**
 * Single source of settings: the project's .env file (see .env.example).
 * The file is re-read when it changes (or with /ricarica on Telegram): no restart needed for users and options.
 */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const envFile = join(ROOT, '.env')
let lastText = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '' // last content applied (see watchFile below)

const env = (k: string, d = '') => (process.env[k] ?? d).trim()
const ids = (v: string) => v.split(',').map((s) => s.trim()).filter(Boolean)

const fromShell = new Set(Object.keys(process.env)) // variables set when starting the server always win (tests)
function readEnvFile() {
  if (!existsSync(envFile)) return
  for (const [k, v] of Object.entries(parseEnv(readFileSync(envFile, 'utf8')))) if (!fromShell.has(k)) process.env[k] = v
}
readEnvFile()

function build() {
  const allowed = ids(env('TELEGRAM_ALLOWED_USERS'))
  const admins = ids(env('TELEGRAM_ADMINS'))
  return {
    port: Number(env('API_PORT', '5190')) || 5190,
    dataDir: join(ROOT, 'server', 'data'),
    telegram: {
      token: env('TELEGRAM_BOT_TOKEN'),
      allowed,
      admins: admins.length ? admins : allowed.slice(0, 1), // default: the first allowed user
      notify: env('TELEGRAM_NOTIFY', 'true') !== 'false',
      apiBase: env('TELEGRAM_API_BASE', 'https://api.telegram.org'), // override only for tests
    },
    stockfish: {
      path: env('STOCKFISH_PATH') || (existsSync('/opt/homebrew/bin/stockfish') ? '/opt/homebrew/bin/stockfish' : 'stockfish'),
      msPerPosition: Number(env('STOCKFISH_MS')) || 400,
    },
    curiosity: {
      bin: env('CLAUDE_BIN') || 'claude', // Claude Code CLI (must be logged in on this Mac)
      model: env('CURIOSITY_MODEL') || 'haiku',
      timeoutMs: (Number(env('CURIOSITY_TIMEOUT_S', '120')) || 120) * 1000,
    },
    news: {
      bin: env('CLAUDE_BIN') || 'claude', // AItalia News newsroom (giornalisti/), same Claude Code login
      model: env('NEWS_MODEL') || 'claude-sonnet-5-5',
      effort: env('NEWS_EFFORT') || 'medium',
      fallbackModel: env('NEWS_FALLBACK_MODEL') || 'claude-haiku-5-5',
      timeoutMs: (Number(env('NEWS_TIMEOUT_S', '900')) || 900) * 1000,
    },
  }
}

/** Mutated in place on reload, so every module keeps seeing the current values. */
export const config = build()

/** One-line structured log. Never logs secrets. */
export const log = (event: string, data: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ t: new Date().toISOString(), event, ...data }))

/** Re-reads .env. The port needs a restart; everything else applies at once. */
export function reloadConfig() {
  readEnvFile()
  const next = build()
  const tokenChanged = next.telegram.token !== config.telegram.token
  Object.assign(config.telegram, next.telegram)
  Object.assign(config.stockfish, next.stockfish)
  Object.assign(config.curiosity, next.curiosity)
  Object.assign(config.news, next.news)
  const summary = { allowedUsers: config.telegram.allowed.length, admins: config.telegram.admins.length, tokenChanged }
  log('config.reloaded', summary)
  return summary
}

/** Text of an env file with the TELEGRAM_ALLOWED_USERS line replaced (every other line and comment kept). */
function withAllowedUsers(file: string, list: string[]) {
  const value = `TELEGRAM_ALLOWED_USERS=${[...new Set(list)].join(',')}`
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  return /^TELEGRAM_ALLOWED_USERS=.*$/m.test(text) ? text.replace(/^TELEGRAM_ALLOWED_USERS=.*$/m, value) : `${text.trimEnd()}\n${value}\n`
}

/** Rewrites the TELEGRAM_ALLOWED_USERS line of .env and reloads. */
export function setAllowedUsers(list: string[]) {
  const next = withAllowedUsers(envFile, list)
  writeFileSync(envFile, next)
  lastText = next
  return reloadConfig()
}

/**
 * AItalia News bot: its own file telegram.env (same keys as the ChesSpace bot: TELEGRAM_BOT_TOKEN,
 * TELEGRAM_ALLOWED_USERS, TELEGRAM_ADMINS, TELEGRAM_NOTIFY), read separately so the two bots never mix.
 */
const newsEnvFile = join(ROOT, 'telegram.env')
let newsText = existsSync(newsEnvFile) ? readFileSync(newsEnvFile, 'utf8') : ''
function buildNewsTelegram() {
  const e = parseEnv(newsText) as Record<string, string | undefined>
  // NEWS_<KEY> in the shell wins over telegram.env (only for tests with a fake Telegram API)
  const get = (k: string, d = '') => (process.env[`NEWS_${k}`] ?? e[k] ?? d).trim()
  const allowed = ids(get('TELEGRAM_ALLOWED_USERS'))
  const admins = ids(get('TELEGRAM_ADMINS'))
  return {
    token: get('TELEGRAM_BOT_TOKEN'),
    allowed,
    admins: admins.length ? admins : allowed.slice(0, 1),
    notify: get('TELEGRAM_NOTIFY', 'true') !== 'false',
    apiBase: get('TELEGRAM_API_BASE', 'https://api.telegram.org'), // override only for tests
  }
}
export const newsTelegram = buildNewsTelegram()

export function reloadNewsTelegram() {
  newsText = existsSync(newsEnvFile) ? readFileSync(newsEnvFile, 'utf8') : ''
  const next = buildNewsTelegram()
  const tokenChanged = next.token !== newsTelegram.token
  Object.assign(newsTelegram, next)
  const summary = { allowedUsers: newsTelegram.allowed.length, admins: newsTelegram.admins.length, tokenChanged }
  log('newsbot.config_reloaded', summary)
  return summary
}

export function setNewsAllowedUsers(list: string[]) {
  writeFileSync(newsEnvFile, withAllowedUsers(newsEnvFile, list))
  return reloadNewsTelegram()
}

watchFile(newsEnvFile, { interval: 1500 }, () => {
  const text = existsSync(newsEnvFile) ? readFileSync(newsEnvFile, 'utf8') : ''
  if (text !== newsText) reloadNewsTelegram()
})

// edits made by hand are picked up automatically (polling: works with editors that replace the file)
watchFile(envFile, { interval: 1500 }, () => {
  const text = existsSync(envFile) ? readFileSync(envFile, 'utf8') : ''
  if (text === lastText) return
  lastText = text
  reloadConfig()
})
