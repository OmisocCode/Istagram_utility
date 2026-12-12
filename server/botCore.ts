import { log } from './config.ts'

/**
 * Shared core of the studio's Telegram bots (ChesSpace: telegram.ts, AItalia News: newsbot.ts).
 * Long polling (no public URL needed). Only allowed users can use a bot; admins manage access from Telegram:
 * an unknown user writing to the bot sends them an "Autorizza" button; /utenti lists and removes; /ricarica re-reads the env file.
 * Each bot brings its own settings, help text, commands and handlers (BotProfile).
 */

export interface BotSettings { token: string; allowed: string[]; admins: string[]; notify: boolean; apiBase: string }
export interface TgUser { id: number; first_name?: string; username?: string }
export interface TgMessage { message_id: number; chat: { id: number }; from?: TgUser; text?: string }
export interface TgCallback { id: string; from: TgUser; data?: string; message?: TgMessage }
interface TgUpdate { update_id: number; message?: TgMessage; callback_query?: TgCallback }

export interface BotProfile {
  logName: string // prefix of log events
  envFile: string // shown in messages (".env", "telegram.env")
  settings: () => BotSettings
  setAllowed: (list: string[]) => void
  reload: () => { allowedUsers: number; admins: number; tokenChanged: boolean }
  help: string
  commands: { command: string; description: string }[]
  /** Page commands (e.g. /pronti, /day_news); return true when handled. */
  onCommand: (chatId: number, cmd: string, arg: string, from: TgUser) => Promise<boolean>
  /** Page buttons (callback_data); return true when handled. */
  onCallback: (chatId: number, data: string, from: TgUser) => Promise<boolean>
  /** Sent after the help text (e.g. the list of posts). */
  welcome?: (chatId: number) => Promise<unknown>
}

export const MAX_UPLOAD = 50 * 1024 * 1024 // Bot API limit for sendDocument
export const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`
export const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!)
export const zipName = (name: string, fallback: string) =>
  `${name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || fallback}.zip`

export type Bot = ReturnType<typeof createBot>

export function createBot(p: BotProfile) {
  const api = () => `${p.settings().apiBase}/bot${p.settings().token}` // token may change on reload

  async function call<T = unknown>(method: string, body: Record<string, unknown> | FormData): Promise<T> {
    const res = await fetch(`${api()}/${method}`, {
      method: 'POST',
      ...(body instanceof FormData ? { body } : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
      signal: AbortSignal.timeout(method === 'getUpdates' ? 70_000 : 120_000),
    })
    const json = (await res.json()) as { ok: boolean; result: T; description?: string }
    if (!json.ok) throw new Error(`${method}: ${json.description}`)
    return json.result
  }

  const send = (chatId: number | string, text: string, extra: Record<string, unknown> = {}) => call('sendMessage', { chat_id: chatId, text, ...extra })

  async function sendZip(chatId: number, zip: Buffer, name: string, caption: string) {
    await call('sendChatAction', { chat_id: chatId, action: 'upload_document' })
    const form = new FormData()
    form.set('chat_id', String(chatId))
    form.set('caption', caption.slice(0, 1000))
    form.set('document', new Blob([new Uint8Array(zip)], { type: 'application/zip' }), name)
    await call('sendDocument', form)
  }

  const allowed = (u?: TgUser) => !!u && p.settings().allowed.includes(String(u.id))
  const isAdmin = (u?: TgUser) => !!u && p.settings().admins.includes(String(u.id))
  const names = new Map<string, string>() // id → "Nome (@username)", seen in this session
  const nameOf = (u: TgUser) => [u.first_name, u.username && `@${u.username}`].filter(Boolean).join(' ') || String(u.id)
  const label = (id: string) => (names.has(id) ? `${names.get(id)} · ${id}` : id)
  const requested = new Set<string>() // access requests already sent to the admins

  const ADMIN_HELP = `\n\nComandi amministratore:\n/utenti — soci autorizzati (con pulsante per rimuoverli)\n/aggiungi ID — autorizza un ID\n/rimuovi ID — toglie un ID\n/ricarica — rilegge il file ${p.envFile} senza riavviare\nQuando uno sconosciuto scrive al bot ricevi un pulsante «Autorizza».`

  async function sendUsers(chatId: number) {
    const { allowed: list, admins } = p.settings()
    const rows = list.filter((id) => !admins.includes(id)).map((id) => [{ text: `🗑 Rimuovi ${label(id)}`, callback_data: `rm:${id}` }])
    return send(chatId, list.length ? `Soci autorizzati (${list.length}):\n${list.map((id) => `• ${label(id)}${admins.includes(id) ? ' (admin)' : ''}`).join('\n')}` : 'Nessun socio autorizzato.', rows.length ? { reply_markup: { inline_keyboard: rows } } : {})
  }

  async function authorize(id: string, by: TgUser) {
    if (p.settings().allowed.includes(id)) return false
    p.setAllowed([...p.settings().allowed, id])
    log(`${p.logName}.user_added`, { user: id, by: by.id })
    await send(Number(id), `✅ Sei stato autorizzato!\n\n${p.help}`).catch(() => {})
    return true
  }

  function remove(id: string, by: TgUser) {
    const s = p.settings()
    if (!s.allowed.includes(id) || s.admins.includes(id)) return false
    p.setAllowed(s.allowed.filter((x) => x !== id))
    log(`${p.logName}.user_removed`, { user: id, by: by.id })
    return true
  }

  /** Unknown user: tell them their ID and ask the admins (once per session). */
  async function requestAccess(chatId: number, from: TgUser) {
    await send(chatId, `Non sei ancora autorizzato a usare questo bot.\nIl tuo ID Telegram è ${from.id}: ho avvisato l'amministratore, riceverai un messaggio quando ti avrà abilitato.`)
    const id = String(from.id)
    if (requested.has(id)) return
    requested.add(id)
    for (const admin of p.settings().admins)
      await send(Number(admin), `🔔 ${nameOf(from)} (ID ${id}) chiede di usare il bot.`, {
        reply_markup: { inline_keyboard: [[{ text: '✅ Autorizza', callback_data: `allow:${id}` }, { text: '✕ Ignora', callback_data: `deny:${id}` }]] },
      }).catch((e) => log(`${p.logName}.notify_failed`, { user: admin, error: String(e) }))
  }

  async function handle(u: TgUpdate) {
    const msg = u.message
    const cb = u.callback_query
    const from = msg?.from ?? cb?.from
    const chatId = msg?.chat.id ?? cb?.message?.chat.id
    if (!chatId || !from) return
    names.set(String(from.id), nameOf(from))
    if (!allowed(from) && !isAdmin(from)) {
      log(`${p.logName}.denied`, { user: from.id, username: from.username })
      if (cb) await call('answerCallbackQuery', { callback_query_id: cb.id, text: 'Non autorizzato' })
      return requestAccess(chatId, from)
    }
    if (cb) {
      // admin buttons: access requests and removals
      const [action, id] = (cb.data ?? '').split(':')
      if (['allow', 'deny', 'rm'].includes(action)) {
        if (!isAdmin(from)) return call('answerCallbackQuery', { callback_query_id: cb.id, text: 'Solo l’amministratore' })
        const text =
          action === 'allow'
            ? (await authorize(id, from)) ? `✅ ${label(id)} autorizzato` : `${label(id)} era già autorizzato`
            : action === 'rm'
              ? remove(id, from) ? `🗑 ${label(id)} rimosso` : `${label(id)} non era in elenco`
              : `✕ Richiesta di ${label(id)} ignorata`
        await call('answerCallbackQuery', { callback_query_id: cb.id, text })
        if (cb.message) await call('editMessageText', { chat_id: chatId, message_id: cb.message.message_id, text }).catch(() => {})
        return
      }
      await call('answerCallbackQuery', { callback_query_id: cb.id })
      await p.onCallback(chatId, cb.data ?? '', from)
      return
    }
    const [first, arg = ''] = (msg?.text ?? '').trim().split(/\s+/)
    const cmd = first.split('@')[0].toLowerCase()
    if (isAdmin(from)) {
      if (cmd === '/utenti') return sendUsers(chatId)
      if (cmd === '/ricarica') {
        const r = p.reload()
        return send(chatId, `🔄 File ${p.envFile} riletto: ${r.allowedUsers} soci autorizzati, ${r.admins} admin.${r.tokenChanged ? '\nToken del bot cambiato: attivo dal prossimo messaggio.' : ''}`)
      }
      if (cmd === '/aggiungi' || cmd === '/rimuovi') {
        if (!/^\d+$/.test(arg)) return send(chatId, `Uso: ${cmd} ID (numero)`)
        const ok = cmd === '/aggiungi' ? await authorize(arg, from) : remove(arg, from)
        return send(chatId, ok ? `Fatto: ${label(arg)} ${cmd === '/aggiungi' ? 'autorizzato' : 'rimosso'}.` : 'Niente da cambiare.')
      }
    }
    if (await p.onCommand(chatId, cmd, arg, from)) return
    await send(chatId, p.help + (isAdmin(from) ? ADMIN_HELP : ''))
    if (p.welcome) await p.welcome(chatId)
  }

  /** Sends a message to every allowed user (skips users who never started the bot). */
  async function broadcast(text: string, extra: Record<string, unknown> = {}) {
    const s = p.settings()
    if (!s.token || !s.notify) return
    for (const id of s.allowed)
      await send(id, text, extra).catch((e) => log(`${p.logName}.notify_failed`, { user: id, error: String(e) }))
  }

  async function start() {
    if (!p.settings().token) {
      // the env file is watched: the bot starts by itself as soon as the token is written there
      log(`${p.logName}.disabled`, { reason: `TELEGRAM_BOT_TOKEN vuoto in ${p.envFile}: il bot parte appena lo inserisci` })
      while (!p.settings().token) await new Promise((r) => setTimeout(r, 3000))
    }
    const me = await call<{ username: string }>('getMe', {})
    await call('setMyCommands', { commands: p.commands })
    log(`${p.logName}.started`, { bot: me.username, allowedUsers: p.settings().allowed.length })
    if (!p.settings().allowed.length) log(`${p.logName}.warning`, { message: `TELEGRAM_ALLOWED_USERS vuoto in ${p.envFile}: nessuno può usare il bot. Scrivi /start al bot per scoprire il tuo ID.` })
    let offset = 0
    let backoff = 1000
    for (;;) {
      try {
        const updates = await call<TgUpdate[]>('getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'callback_query'] })
        backoff = 1000
        for (const u of updates) {
          offset = u.update_id + 1
          handle(u).catch((e) => log(`${p.logName}.error`, { error: String(e) }))
        }
      } catch (e) {
        log(`${p.logName}.poll_error`, { error: String(e), retryMs: backoff })
        await new Promise((r) => setTimeout(r, backoff))
        backoff = Math.min(backoff * 2, 60_000)
      }
    }
  }

  return { call, send, sendZip, broadcast, start }
}
