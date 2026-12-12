import type { Move } from 'chess.js'
import type { LineData, PlyNote, Post, Slide } from '../types'
import { computeLine, moveNumberLabel } from '../chess/game'

/** Everything the renderer needs for one video frame. */
export interface SceneState {
  challengeTime?: number // seconds within the spoken challenge and countdown
  ply: number // main-line ply (static fallback)
  fen: string
  lastMove: Move | null
  note?: PlyNote
  anim: { move: Move; t: number } | null
  noteAlpha: number
  moveLabel: string | null // e.g. "12… Nf3" (English SAN, the renderer localises it)
  depth: number // 0 = main line, 1+ = inside a variation
  banner?: string // e.g. "↩ Linea principale"
}

export interface Scene {
  slideIndex: number
  start: number
  duration: number
  from: number | null // play range
  to: number
}

export const TACTIC_VOICE_SECONDS = 4
export const TACTIC_INTRO = TACTIC_VOICE_SECONDS + 3
const INTRO = 0.9
const OUTRO = 2.2
const VAR_END_HOLD = 0.7 // extra pause on the last position of a variation
const RETURN_HOLD = 1.2 // "back to the main line" card

export const animDuration = (spm: number) => Math.min(0.45, spm * 0.4)

export function playRange(slide: Slide): { from: number; to: number } | null {
  if (slide.playFrom == null || !slide.showBoard) return null
  const line = computeLine(slide.board.startFen, slide.board.moves)
  const to = Math.min(slide.playTo ?? line.moves.length, line.moves.length)
  const from = Math.max(0, Math.min(slide.playFrom, to))
  if (to <= from) return null
  return { from, to }
}

// ---------- step script ----------

type Step =
  | { kind: 'move'; dur: number; move: Move; note?: PlyNote; label: string; depth: number }
  | { kind: 'hold'; dur: number; fen: string; lastMove: Move | null; note?: PlyNote; label: string | null; depth: number; banner?: string }

/**
 * Plays `line` from ply `from` to `to`. Before each move that has variations, every variation
 * is played first (recursively), then the board returns to the branch point and the move is played.
 */
function script(startFen: string, line: LineData, from: number, to: number, depth: number, spm: number, out: Step[]) {
  const computed = computeLine(startFen, line.moves)
  const label = (k: number) => moveNumberLabel(startFen, k + 1, computed.moves[k].san)
  for (let k = from; k < Math.min(to, computed.moves.length); k++) {
    for (const v of line.variations?.[k] ?? []) {
      const n = script(computed.fens[k], v, 0, v.moves.length, depth + 1, spm, out)
      if (!n) continue
      const last = out[out.length - 1]
      last.dur += VAR_END_HOLD
      out.push({
        kind: 'hold',
        dur: RETURN_HOLD,
        fen: computed.fens[k],
        lastMove: k > 0 ? computed.moves[k - 1] : null,
        label: k > 0 ? label(k - 1) : null,
        depth,
        banner: depth === 0 ? '↩  Torniamo alla linea principale' : '↩  Torniamo alla variante',
      })
    }
    out.push({ kind: 'move', dur: spm, move: computed.moves[k], note: line.notes[k + 1], label: label(k), depth })
  }
  return Math.max(0, Math.min(to, computed.moves.length) - from)
}

const cache = new WeakMap<Slide, { spm: number; steps: Step[]; total: number }>()
function stepsFor(post: Post, slide: Slide, from: number, to: number) {
  const hit = cache.get(slide)
  if (hit && hit.spm === post.secondsPerMove) return hit
  const steps: Step[] = []
  script(slide.board.startFen, slide.board, from, to, 0, post.secondsPerMove, steps)
  if (slide.tacticReel) {
    const first = steps.find((s) => s.kind === 'move')
    if (first) first.note = { arrows: [], highlights: [], comment: '', ...first.note, glyph: 'brilliant' }
  }
  const v = { spm: post.secondsPerMove, steps, total: steps.reduce((a, s) => a + s.dur, 0) }
  cache.set(slide, v)
  return v
}

export function sceneDuration(post: Post, slide: Slide) {
  const r = playRange(slide)
  if (!r) return Math.max(0.5, slide.duration)
  return (slide.tacticReel ? TACTIC_INTRO : INTRO) + stepsFor(post, slide, r.from, r.to).total + OUTRO
}

export function buildTimeline(post: Post) {
  let t = 0
  const scenes: Scene[] = post.slides.map((s, i) => {
    const r = playRange(s)
    const d = sceneDuration(post, s)
    const sc: Scene = { slideIndex: i, start: t, duration: d, from: r?.from ?? null, to: r?.to ?? s.board.ply }
    t += d
    return sc
  })
  return { scenes, total: t }
}

/** Timeline of a single slide (a video slide inside a carousel). */
export function slideTimeline(post: Post, index: number) {
  const s = post.slides[index]
  const r = playRange(s)
  const d = sceneDuration(post, s)
  const scenes: Scene[] = [{ slideIndex: index, start: 0, duration: d, from: r?.from ?? null, to: r?.to ?? s.board.ply }]
  return { scenes, total: d }
}

export function sceneAt(post: Post, scenes: Scene[], time: number) {
  const sc = scenes.find((s) => time < s.start + s.duration) ?? scenes[scenes.length - 1]
  return { scene: sc, state: sceneState(post, sc, time - sc.start) }
}

function staticState(slide: Slide, ply: number): SceneState {
  const b = slide.board
  const line = computeLine(b.startFen, b.moves)
  const p = Math.min(ply, line.fens.length - 1)
  const last = p > 0 ? line.moves[p - 1] : null
  return {
    ply: p,
    fen: line.fens[p],
    lastMove: last,
    note: b.notes[p],
    anim: null,
    noteAlpha: 1,
    moveLabel: last ? moveNumberLabel(b.startFen, p, last.san) : null,
    depth: 0,
  }
}

export function sceneState(post: Post, sc: Scene, local: number): SceneState {
  const slide = post.slides[sc.slideIndex]
  const intro = slide.tacticReel ? TACTIC_INTRO : INTRO
  if (slide.tacticReel && (local < intro || sc.from == null)) return { ...staticState(slide, sc.from ?? slide.board.ply), challengeTime: local }
  if (sc.from == null) return staticState(slide, slide.board.ply)
  if (local < intro) return staticState(slide, sc.from)
  const { steps } = stepsFor(post, slide, sc.from, sc.to)
  let t = local - intro
  for (const st of steps) {
    if (t < st.dur) {
      if (st.kind === 'hold')
        return { ply: sc.from, fen: st.fen, lastMove: st.lastMove, note: st.note, anim: null, noteAlpha: 1, moveLabel: st.label, depth: st.depth, banner: st.banner }
      const A = animDuration(post.secondsPerMove)
      const base = { ply: sc.from, lastMove: st.move, note: st.note, moveLabel: st.label, depth: st.depth }
      if (t < A) return { ...base, fen: st.move.before, anim: { move: st.move, t: t / A }, noteAlpha: 0 }
      return { ...base, fen: st.move.after, anim: null, noteAlpha: Math.min(1, (t - A) / 0.25) }
    }
    t -= st.dur
  }
  const end = staticState(slide, sc.to)
  if (slide.tacticReel && sc.to === sc.from + 1) end.note = { arrows: [], highlights: [], comment: '', ...end.note, glyph: 'brilliant' }
  return end
}
