import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { config, log, newsTelegram, reloadNewsTelegram, setNewsAllowedUsers } from './config.ts'
import { createBot, esc, MAX_UPLOAD, mb, zipName } from './botCore.ts'
import { createZipStore, type ReadyPost } from './ready.ts'
import { editionStatus, onEditionEnd, startEdition, today, type Edition } from './newsroom.ts'
import { DEFAULT_BRAND, editionCaption, longDate, renderEdition, type NewsBrand } from './newsRender.ts'

/**
 * AItalia News bot (settings in telegram.env, separate from the ChesSpace bot):
 *   /post       every post of the page, newest first, with a button to download its ZIP
 *   /day_news   today's edition: sent at once if it exists, otherwise the giornalisti newsroom prepares it
 *               (1–3 min) and the server renders the slides itself, so the studio can be closed.
 * The studio keeps the list in sync (every AItalia post, any status) through /api/news/posts.
 */

export const newsPosts = createZipStore('news-posts')
const PAGE = 8
const STATUS: Record<string, string> = { idea: '💡 Idea', bozza: '📝 Bozza', pronto: '✅ Pronto', pubblicato: '📣 Pubblicato' }
const editionId = (date: string) => `ed-${date}`

// brand used for slides rendered on the server (the studio sends its own when it syncs)
const brandFile = join(config.dataDir, 'news-posts', 'brand.json')
export function setNewsBrand(b: Partial<NewsBrand>) {
  const brand: NewsBrand = { ...DEFAULT_BRAND, ...Object.fromEntries(Object.entries(b).filter(([k, v]) => k in DEFAULT_BRAND && typeof v === 'string')) }
  writeFileSync(brandFile, JSON.stringify(brand))
}
const newsBrand = (): NewsBrand => (existsSync(brandFile) ? { ...DEFAULT_BRAND, ...JSON.parse(readFileSync(brandFile, 'utf8')) } : DEFAULT_BRAND)

/** Newest first: planned date, then last upload. */
const sorted = () => newsPosts.list().sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.uploadedAt - a.uploadedAt)

const HELP =
  'Ciao! Questo è il bot di AItalia News.\n\n/day_news — l\'edizione di oggi (se non c\'è ancora, la redazione la prepara in 1–3 minuti)\n/post — tutti i post, dal più recente, con lo ZIP da scaricare\n\nOgni ZIP contiene le slide (PNG) in ordine e la didascalia.'

async function sendList(chatId: number, page = 0) {
  const posts = sorted()
  if (!posts.length) return bot.send(chatId, 'Non ci sono ancora post. Scrivi /day_news per l\'edizione di oggi.')
  const pages = Math.ceil(posts.length / PAGE)
  const p = Math.min(Math.max(0, page), pages - 1)
  const slice = posts.slice(p * PAGE, p * PAGE + PAGE)
  const rows: { text: string; callback_data: string }[][] = slice.map((x) => [{ text: `📦 ${x.name} · ${STATUS[x.status ?? ''] ?? x.status ?? ''}`, callback_data: `zip:${x.id}` }])
  const nav = []
  if (p > 0) nav.push({ text: '◀ Più recenti', callback_data: `page:${p - 1}` })
  if (p < pages - 1) nav.push({ text: 'Più vecchi ▶', callback_data: `page:${p + 1}` })
  if (nav.length) rows.push(nav)
  const lines = slice.map((x) => `• <b>${esc(x.name)}</b>${x.date ? ` — ${esc(longDate(x.date))}` : ''} · ${STATUS[x.status ?? ''] ?? ''} (${mb(x.size)})`)
  return bot.send(chatId, `<b>Post AItalia News (${posts.length})</b>${pages > 1 ? ` · pagina ${p + 1}/${pages}` : ''}\n${lines.join('\n')}\n\nTocca un post per ricevere lo ZIP.`, {
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: rows },
  })
}

async function sendPost(chatId: number, id: string, note = '') {
  const p = newsPosts.get(id)
  if (!p) return bot.send(chatId, 'Questo post non c\'è più. Scrivi /post per la lista aggiornata.')
  if (p.size > MAX_UPLOAD) return bot.send(chatId, `«${p.name}» pesa ${mb(p.size)}: Telegram accetta al massimo 50 MB.`)
  await bot.sendZip(chatId, await readFile(p.path), zipName(p.name, p.id), `${p.name} · ${STATUS[p.status ?? ''] ?? ''}${note ? `\n${note}` : ''}`)
  log('newsbot.sent', { chat: chatId, post: p.id, size: p.size })
}

// /day_news: chats waiting for the edition being prepared
const waiting = new Set<number>()

/** Renders an edition on the server and adds it to the list (a version synced by the studio is never overwritten). */
async function storeEdition(e: Edition): Promise<ReadyPost> {
  const id = editionId(e.data)
  const existing = newsPosts.get(id)
  if (existing) return existing
  const zip = await renderEdition(e, newsBrand())
  const { post } = newsPosts.put({ id, name: `Edizione ${longDate(e.data)}`, rubrica: 'Edizione del giorno', updatedAt: Date.now(), date: e.data, status: 'bozza', source: 'bot' }, zip)
  log('newsbot.edition_rendered', { id, size: zip.length })
  return post
}

async function deliver(e: Edition, chats: number[]) {
  const post = await storeEdition(e)
  const note = post.source === 'bot' ? '⚠️ Bozza della redazione automatica: rileggi testi e fonti prima di pubblicare.' : ''
  for (const chat of chats) {
    await bot.send(chat, editionCaption(e)).catch(() => {})
    await sendPost(chat, post.id, note).catch((err) => log('newsbot.error', { error: String(err) }))
  }
}

async function dayNews(chatId: number) {
  const existing = newsPosts.get(editionId(today()))
  if (existing) return sendPost(chatId, existing.id, existing.source === 'bot' ? '⚠️ Bozza della redazione automatica: rileggi testi e fonti prima di pubblicare.' : '')
  waiting.add(chatId)
  if (editionStatus().status === 'running') return bot.send(chatId, '🗞️ La redazione sta già preparando l\'edizione di oggi: te la mando appena è pronta (1–3 minuti).')
  const job = startEdition(false)
  if (job.status === 'done' && job.edition) {
    waiting.clear()
    return deliver(job.edition, [chatId])
  }
  return bot.send(chatId, '🗞️ Avvio la redazione: i giornalisti leggono le testate di sinistra, centro e destra. Ti mando l\'edizione appena è pronta (di solito 1–3 minuti).')
}

onEditionEnd((job) => {
  const chats = [...waiting]
  waiting.clear()
  if (!chats.length) return
  if (job.status === 'done' && job.edition) deliver(job.edition, chats).catch((e) => log('newsbot.error', { error: String(e) }))
  else for (const c of chats) bot.send(c, `⚠️ La redazione non è riuscita a preparare l'edizione: ${job.error ?? 'errore sconosciuto'}. Riprova più tardi con /day_news.`).catch(() => {})
})

const bot = createBot({
  logName: 'newsbot',
  envFile: 'telegram.env',
  settings: () => newsTelegram,
  setAllowed: setNewsAllowedUsers,
  reload: reloadNewsTelegram,
  help: HELP,
  commands: [
    { command: 'day_news', description: 'Edizione di oggi (sinistra, centro, destra)' },
    { command: 'post', description: 'Tutti i post, dal più recente' },
  ],
  async onCommand(chatId, cmd) {
    if (cmd === '/day_news') return (await dayNews(chatId), true)
    if (cmd === '/post' || cmd === '/lista') return (await sendList(chatId), true)
    return false
  },
  async onCallback(chatId, data) {
    if (data.startsWith('zip:')) await sendPost(chatId, data.slice(4))
    else if (data.startsWith('page:')) await sendList(chatId, Number(data.slice(5)) || 0)
    else return false
    return true
  },
  welcome: (chatId) => sendList(chatId),
})

/** A post synced from the studio: tell the users when it becomes "Pronto". */
export function newsPostSynced(post: ReadyPost, previous?: ReadyPost) {
  if (post.status === 'pronto' && previous?.status !== 'pronto')
    bot.broadcast(`✅ Post pronto: <b>${esc(post.name)}</b>`, { parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '📦 Scarica ZIP', callback_data: `zip:${post.id}` }]] } }).catch(() => {})
}

export const startNewsBot = () => bot.start()
