import { create } from 'zustand'
import type { Post } from './types'
import { useStore } from './store'
import { buildPostZip } from './export/exporters'
import { WS } from './workspace'

/**
 * Keeps the page's Telegram bot in sync with the studio.
 * ChesSpace (bot in .env, /api/ready): only posts marked "Pronto"
 *   status → Pronto  : the post is rendered to a ZIP and sent to the local server (npm run server)
 *   status ≠ Pronto  : the post is removed from the bot
 * AItalia News (bot in telegram.env, /api/news/posts): every post, any status (the bot lists them all);
 *   a status change just re-sends it, deleting the post removes it.
 */

const BASE = WS.news ? '/api/news/posts' : '/api/ready'
/** Posts that belong on this page's bot. */
const onBot = (p: Post) => WS.news || p.status === 'pronto'

interface Health { ok: boolean; telegram: boolean; partners: number; curiosity: boolean; newsTelegram?: boolean }
interface Remote { updatedAt: number; uploadedAt: number; size: number }

interface BotSync {
  health: Health | null // null = server not reachable
  remote: Record<string, Remote>
  busy: Record<string, string> // postId → progress message
  errors: Record<string, string>
}

export const useBotSync = create<BotSync>(() => ({ health: null, remote: {}, busy: {}, errors: {} }))

const set = (fn: (s: BotSync) => Partial<BotSync>) => useBotSync.setState(fn)

export async function refreshBot() {
  try {
    const [h, list] = await Promise.all([fetch('/api/health').then((r) => (r.ok ? r.json() : null)), fetch(BASE).then((r) => (r.ok ? r.json() : []))])
    const remote: Record<string, Remote> = {}
    for (const p of list as (Remote & { id: string })[]) remote[p.id] = p
    useBotSync.setState({ health: h, remote })
    if (h && WS.news) void pushBrand()
    if (h) void catchUp()
  } catch {
    useBotSync.setState({ health: null })
  }
}

/** AItalia News: the server renders editions asked from Telegram with the studio's brand. */
let lastBrand = ''
async function pushBrand() {
  const { name, handle, fontTitle, fontBody, logo } = useStore.getState().brand
  const body = JSON.stringify({ name, handle, fontTitle, fontBody, logo })
  if (body === lastBrand) return
  const res = await fetch('/api/news/brand', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body }).catch(() => null)
  if (res?.ok) lastBrand = body
}

let catchingUp = false
/** Posts marked "Pronto" while the server was off (or edited since) are sent one at a time. */
async function catchUp() {
  if (catchingUp) return
  catchingUp = true
  try {
    for (;;) {
      const s = useBotSync.getState()
      const next = useStore.getState().posts.find((p) => onBot(p) && ['missing', 'stale'].includes(botState(p, s)))
      if (!next) break
      await publishToBot(next.id) // a failed post moves to 'error' and is skipped
    }
  } finally {
    catchingUp = false
  }
}

export type BotState = 'offline' | 'missing' | 'stale' | 'synced' | 'busy' | 'error'

export function botState(post: Post, s: BotSync): BotState {
  if (s.busy[post.id]) return 'busy'
  if (s.errors[post.id]) return 'error'
  if (!s.health) return 'offline'
  const r = s.remote[post.id]
  if (!r) return 'missing'
  return post.updatedAt > r.updatedAt + 1000 ? 'stale' : 'synced'
}

export async function publishToBot(postId: string) {
  const { posts, brand, rubriche } = useStore.getState()
  const post = posts.find((p) => p.id === postId)
  if (!post) return
  const rubrica = rubriche.find((r) => r.id === post.rubricaId) ?? rubriche[0]
  set((s) => ({ busy: { ...s.busy, [postId]: 'Preparo lo ZIP per il bot…' }, errors: { ...s.errors, [postId]: '' } }))
  try {
    const zip = await buildPostZip(brand, rubrica, post, (msg) => set((s) => ({ busy: { ...s.busy, [postId]: msg } })))
    set((s) => ({ busy: { ...s.busy, [postId]: 'Invio al bot…' } }))
    const res = await fetch(`${BASE}/${postId}`, {
      method: 'PUT',
      body: zip,
      headers: {
        'Content-Type': 'application/zip',
        'x-post-name': encodeURIComponent(post.name),
        'x-rubrica': encodeURIComponent(WS.chess ? rubrica.name : `${WS.name} · ${rubrica.name}`), // the bot lists both pages
        'x-updated-at': String(post.updatedAt),
        'x-date': post.date ?? '',
        'x-status': post.status,
      },
    })
    if (!res.ok) throw new Error(res.status >= 500 ? 'server non raggiungibile: avvialo con npm run studio' : `errore ${res.status}`)
  } catch (e) {
    set((s) => ({ errors: { ...s.errors, [postId]: (e as Error).message } }))
  } finally {
    set((s) => {
      const busy = { ...s.busy }
      delete busy[postId]
      return { busy }
    })
    await refreshBot()
  }
}

export async function removeFromBot(postId: string) {
  try {
    await fetch(`${BASE}/${postId}`, { method: 'DELETE' })
  } finally {
    await refreshBot()
  }
}

/** Status change with bot sync: entering "Pronto" publishes, leaving it removes. */
export function setStatusWithBot(post: Post, status: Post['status']) {
  useStore.getState().updatePost(post.id, { status })
  if (WS.news) publishToBot(post.id) // the AItalia bot lists every post with its status
  else if (status === 'pronto') publishToBot(post.id)
  else if (post.status === 'pronto' || useBotSync.getState().remote[post.id]) removeFromBot(post.id)
}
