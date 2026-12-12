import { readFile } from 'node:fs/promises'
import { config, log, reloadConfig, setAllowedUsers } from './config.ts'
import { createBot, esc, MAX_UPLOAD, mb, zipName } from './botCore.ts'
import { getReady, listReady, type ReadyPost } from './ready.ts'

/**
 * ChesSpace bot for the partners (settings in .env): lists the posts marked "Pronto" and sends their ZIP.
 * Access control, admin commands and polling live in botCore.ts.
 */

const HELP =
  'Ciao! Da qui scarichi i post ChesSpace pronti per la pubblicazione.\n\n/pronti — elenco dei post pronti\n/tutti — ricevi tutti gli ZIP\n\nOgni ZIP contiene le slide (PNG) e i video (MP4) già in ordine.'

function listKeyboard(posts: ReadyPost[]) {
  const rows = posts.map((p) => [{ text: `📦 ${p.name} · ${p.rubrica}`, callback_data: `zip:${p.id}` }])
  if (posts.length > 1) rows.push([{ text: `⬇️ Scarica tutti (${posts.length})`, callback_data: 'all' }])
  return { inline_keyboard: rows }
}

async function sendList(chatId: number) {
  const posts = listReady()
  if (!posts.length) return bot.send(chatId, 'Al momento non ci sono post con stato «Pronto».')
  const lines = posts.map((p) => `• <b>${esc(p.name)}</b> — ${esc(p.rubrica)} (${mb(p.size)})`)
  return bot.send(chatId, `<b>Post pronti (${posts.length})</b>\n${lines.join('\n')}\n\nTocca un post per ricevere lo ZIP.`, { parse_mode: 'HTML', reply_markup: listKeyboard(posts) })
}

async function sendZip(chatId: number, id: string) {
  const p = getReady(id)
  if (!p) return bot.send(chatId, 'Questo post non è più tra i pronti. Scrivi /pronti per la lista aggiornata.')
  if (p.size > MAX_UPLOAD) return bot.send(chatId, `«${p.name}» pesa ${mb(p.size)}: Telegram accetta al massimo 50 MB.`)
  await bot.sendZip(chatId, await readFile(p.path), zipName(p.name, p.id), `${p.name} · ${p.rubrica}`)
  log('telegram.sent', { chat: chatId, post: p.id, size: p.size })
}

const bot = createBot({
  logName: 'telegram',
  envFile: '.env',
  settings: () => config.telegram,
  setAllowed: setAllowedUsers,
  reload: reloadConfig,
  help: HELP,
  commands: [
    { command: 'pronti', description: 'Elenco dei post pronti' },
    { command: 'tutti', description: 'Ricevi tutti gli ZIP pronti' },
  ],
  async onCommand(chatId, cmd) {
    if (cmd === '/pronti' || cmd === '/lista') return (await sendList(chatId), true)
    if (cmd === '/tutti') {
      const posts = listReady()
      if (!posts.length) await sendList(chatId)
      for (const p of posts) await sendZip(chatId, p.id)
      return true
    }
    return false
  },
  async onCallback(chatId, data) {
    if (data === 'all') for (const p of listReady()) await sendZip(chatId, p.id)
    else if (data.startsWith('zip:')) await sendZip(chatId, data.slice(4))
    else return false
    return true
  },
  welcome: sendList,
})

/** Tells the partners that a new post is ready. */
export const notifyReady = (p: ReadyPost) =>
  bot.broadcast(`🆕 Nuovo post pronto: <b>${esc(p.name)}</b> (${esc(p.rubrica)})`, {
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '📦 Scarica ZIP', callback_data: `zip:${p.id}` }]] },
  })

export const startBot = () => bot.start()
