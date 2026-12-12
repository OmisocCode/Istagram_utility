import { useEffect } from 'react'
import type { Post } from '../types'
import { botState, publishToBot, refreshBot, useBotSync } from '../botSync'
import { WS } from '../workspace'

let started = false
/** Polls the local server once at start and every 30 s. */
export function useBotRefresh() {
  useEffect(() => {
    if (started) return
    started = true
    refreshBot()
    setInterval(refreshBot, 30_000)
  }, [])
}

/** Telegram bot status for a post (ChesSpace: posts marked "Pronto"; AItalia News: every post). */
export function BotBadge({ post, compact }: { post: Post; compact?: boolean }) {
  useBotRefresh()
  const s = useBotSync()
  if (!WS.news && post.status !== 'pronto' && !s.remote[post.id] && !s.busy[post.id]) return null
  const st = botState(post, s)
  const label: Record<typeof st, string> = {
    busy: s.busy[post.id] ?? 'Invio…',
    synced: compact ? '🤖' : '🤖 Sul bot',
    stale: compact ? '🤖⟳' : '⟳ Aggiorna bot',
    missing: compact ? '🤖✕' : '🤖 Invia al bot',
    offline: compact ? '🤖⚠' : '⚠ Server spento',
    error: compact ? '🤖⚠' : `⚠ ${s.errors[post.id]}`,
  }
  const title: Record<typeof st, string> = {
    busy: 'Preparazione dello ZIP per il bot Telegram',
    synced: 'I soci possono scaricarlo dal bot Telegram',
    stale: 'Hai modificato il post dopo l’invio: clic per rimandarlo al bot',
    missing: 'Non è ancora sul bot: clic per inviarlo',
    offline: 'Il server del bot non è attivo: avvia "npm run studio" (o "npm run server")',
    error: 'Invio non riuscito: clic per riprovare',
  }
  const clickable = st === 'stale' || st === 'missing' || st === 'error'
  return (
    <button
      className={`bot-badge ${st}`}
      title={title[st]}
      disabled={!clickable}
      onClick={(e) => {
        e.stopPropagation()
        if (clickable) publishToBot(post.id)
      }}
    >
      {label[st]}
    </button>
  )
}
