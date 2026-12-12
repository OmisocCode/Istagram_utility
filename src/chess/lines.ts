import type { BoardState, LineData } from '../types'
import { computeLine } from './game'

/** Path to a variation: each step = (ply of the parent line where it branches, index among the alternatives). [] = main line. */
export type LinePath = { ply: number; vi: number }[]

export function resolveLine(board: BoardState, path: LinePath): { startFen: string; line: LineData } | null {
  let fen = board.startFen
  let line: LineData = board
  for (const step of path) {
    const next = line.variations?.[step.ply]?.[step.vi]
    if (!next) return null
    fen = computeLine(fen, line.moves).fens[step.ply]
    line = next
  }
  return { startFen: fen, line }
}

export function updateLine(board: BoardState, path: LinePath, fn: (l: LineData) => LineData): BoardState {
  const rec = (l: LineData, rest: LinePath): LineData => {
    if (!rest.length) return fn(l)
    const [p, ...more] = rest
    const vars = l.variations?.[p.ply] ?? []
    return { ...l, variations: { ...l.variations, [p.ply]: vars.map((v, i) => (i === p.vi ? rec(v, more) : v)) } }
  }
  return { ...board, ...rec(board, path) }
}

/** Keeps only notes/variations that still refer to existing moves after the line is cut at `ply`. */
export function truncateLine(l: LineData, ply: number, san: string): LineData {
  const notes = Object.fromEntries(Object.entries(l.notes).filter(([k]) => Number(k) <= ply))
  const variations = Object.fromEntries(Object.entries(l.variations ?? {}).filter(([k]) => Number(k) <= ply))
  return { ...l, moves: [...l.moves.slice(0, ply), san], notes, variations }
}

export function removeVariation(board: BoardState, path: LinePath): BoardState {
  const parent = path.slice(0, -1)
  const last = path[path.length - 1]
  return updateLine(board, parent, (l) => {
    const vars = (l.variations?.[last.ply] ?? []).filter((_, i) => i !== last.vi)
    const variations = { ...l.variations }
    if (vars.length) variations[last.ply] = vars
    else delete variations[last.ply]
    return { ...l, variations }
  })
}

export const samePath = (a: LinePath, b: LinePath) => a.length === b.length && a.every((s, i) => s.ply === b[i].ply && s.vi === b[i].vi)
