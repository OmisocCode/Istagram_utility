import { create } from 'zustand'
import type { Fact, Post } from './types'
import { useStore } from './store'
import { computeLine, moveNumberLabel } from './chess/game'

/** CURIOSITY curiosities for the "Lo sapevi?" slide (the local server runs the Claude Code agent). */

interface GenState {
  busy: Record<string, boolean>
  info: Record<string, string> // postId → last outcome message
}
export const useCuriosities = create<GenState>(() => ({ busy: {}, info: {} }))

/** Only metadata + first ~10 moves are sent (enough to identify the game, fewer tokens). */
export function gameInfo(post: Post) {
  const h = post.game?.headers ?? {}
  const cover = post.slides.find((s) => s.layout === 'versus')
  const vs = cover?.players
  const video = post.slides.find((s) => s.layout === 'boardFull' || s.playFrom != null)
  const b = video?.board
  const line = b ? computeLine(b.startFen, b.moves) : null
  const firstMoves = line ? line.moves.slice(0, 20).map((m, i) => (i % 2 === 0 || i === 0 ? moveNumberLabel(b!.startFen, i + 1, m.san) : m.san)).join(' ') : ''
  return {
    white: h.White || vs?.white,
    black: h.Black || vs?.black,
    event: h.Event || cover?.subtitle.replace(/\*/g, '') || undefined, // e.g. "Paris Opera · 1858 · 1-0" for posts without saved headers
    site: h.Site,
    date: h.Date,
    round: h.Round,
    result: h.Result,
    eco: h.ECO,
    opening: h.Opening,
    firstMoves,
    totalMoves: b?.moves.length,
  }
}

const setBusy = (id: string, v: boolean, info?: string) =>
  useCuriosities.setState((s) => ({ busy: { ...s.busy, [id]: v }, info: info != null ? { ...s.info, [id]: info } : s.info }))

export async function generateFacts(postId: string, force = false) {
  const post = useStore.getState().posts.find((p) => p.id === postId)
  const slide = post?.slides.find((s) => s.layout === 'facts')
  if (!post || !slide) return
  setBusy(postId, true, 'CURIOSITY sta cercando curiosità verificate (circa un minuto)…')
  try {
    const res = await fetch('/api/curiosities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ game: gameInfo(post), force }),
    })
    if (!res.ok) throw new Error(res.status >= 500 ? 'server non raggiungibile: avvialo con npm run studio' : `errore ${res.status}`)
    const r = (await res.json()) as { contesto: string; curiosita: Fact[]; model: string | null; cached: boolean; fallback: boolean; reason?: string }
    // re-read: the user may have edited the post meanwhile
    const fresh = useStore.getState().posts.find((p) => p.id === postId)
    if (!fresh) return
    const slides = fresh.slides.map((s) => (s.id === slide.id ? { ...s, facts: r.curiosita, subtitle: r.contesto } : s))
    const sites = [...new Set(r.curiosita.map((f) => f.fonteLabel).filter(Boolean))]
    let caption = fresh.caption.replace(/\n*Fonti curiosità: .*$/m, '')
    if (sites.length) caption = `${caption.trim()}\n\nFonti curiosità: ${sites.join(', ')}`.trim()
    useStore.getState().updatePost(postId, { slides, caption })
    const msg = r.fallback
      ? `CURIOSITY non disponibile${r.reason ? ` (${r.reason})` : ''}: la slide mostra i dati della partita.`
      : r.curiosita.length
        ? `${r.curiosita.length} curiosità verificate${r.cached ? ' (dalla cache)' : ''} · ${r.model}`
        : 'Nessuna curiosità con fonte verificabile: la slide mostra i dati della partita.'
    setBusy(postId, false, msg)
  } catch (e) {
    setBusy(postId, false, `Errore: ${(e as Error).message}`)
  }
}
