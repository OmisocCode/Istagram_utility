import { create } from 'zustand'
import type { Players, Slide } from './types'
import { useStore } from './store'

/**
 * Players registry ("censimento", saved by the local server in giocatori/) and the portraits of the "Sfidanti" cover.
 * Choosing a player copies name, info and medallion into the slide (small WebP dataURL),
 * so the post does not depend on the server afterwards.
 */

export type Side = 'white' | 'black'
export type Variant = 'bianco' | 'nero'
export interface Player { id: string; nome: string; info: string; bianco: string | null; nero: string | null; updatedAt: number }

export const artKey = (side: Side) => (side === 'white' ? 'whiteArt' : 'blackArt')
export const versusArt = (slide?: Slide | null) => (slide?.layout === 'versus' ? [slide.players?.whiteArt, slide.players?.blackArt] : [])

interface State { players: Player[] | null; error: string } // null = not loaded
export const usePlayers = create<State>(() => ({ players: null, error: '' }))

export const imageUrl = (p: Player, v: Variant) => (p[v] ? `/api/giocatori/img/${p[v]}?t=${p.updatedAt}` : null)
/** Medallion for a side: white frame when the player has White, black frame for Black; the other one if missing. */
export const sideImage = (p: Player, side: Side) => imageUrl(p, side === 'white' ? 'bianco' : 'nero') ?? imageUrl(p, side === 'white' ? 'nero' : 'bianco')

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  if (!res.ok) throw new Error(res.status >= 500 ? 'server non raggiungibile: avvialo con npm run studio' : ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `errore ${res.status}`)
  return res.json() as Promise<T>
}

export async function loadPlayers() {
  try {
    usePlayers.setState({ players: await api<Player[]>('/api/giocatori'), error: '' })
  } catch (e) {
    usePlayers.setState({ players: usePlayers.getState().players ?? [], error: (e as Error).message })
  }
}

export async function savePlayer(id: string | null, data: { nome: string; info: string; bianco?: string | null; nero?: string | null }) {
  await api<Player>(id ? `/api/giocatori/${id}` : '/api/giocatori', { method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  await loadPlayers()
}

export async function deletePlayer(id: string) {
  await api(`/api/giocatori/${id}`, { method: 'DELETE' })
  await loadPlayers()
}

export const fileToDataUrl = (f: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(f)
  })

const SIZE = 640 // drawn at ~300 px on a 1080 slide

/** Any image → square WebP dataURL (centre crop, transparency kept). */
async function toPortrait(blob: Blob): Promise<string> {
  const bmp = await createImageBitmap(blob)
  const side = Math.min(bmp.width, bmp.height)
  const c = document.createElement('canvas')
  c.width = c.height = Math.min(SIZE, side)
  c.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, c.width, c.height)
  return c.toDataURL('image/webp', 0.9)
}

function patchPlayers(postId: string, slideId: string, patch: Partial<Players>) {
  const slide = useStore.getState().posts.find((p) => p.id === postId)?.slides.find((s) => s.id === slideId) // re-read: the user may have edited meanwhile
  if (!slide) return
  useStore.getState().updateSlide(postId, slideId, { players: { white: '', black: '', ...slide.players, ...patch } })
}

export const clearPortrait = (postId: string, slideId: string, side: Side) => patchPlayers(postId, slideId, { [artKey(side)]: undefined })

/** Puts a registered player on a side of the cover: name, title/Elo and medallion. */
export async function applyPlayer(postId: string, slideId: string, side: Side, p: Player) {
  const url = sideImage(p, side)
  const art = url ? await toPortrait(await (await fetch(url)).blob()) : undefined
  patchPlayers(postId, slideId, { [side]: p.nome, [side === 'white' ? 'whiteInfo' : 'blackInfo']: p.info, [artKey(side)]: art })
}

/** Registered player whose surname matches a name from the PGN ("Kasparov, Garry" ↔ "Garry Kasparov"). */
export function matchPlayer(name: string | undefined, players: Player[]): Player | undefined {
  const words = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2)
  const target = new Set(words(name ?? ''))
  if (!target.size) return undefined
  return players.find((p) => words(p.nome).some((w) => target.has(w)))
}
