import { Chess, type Move } from 'chess.js'
import type { Arrow, GlyphId, LineData, PlyNote } from '../types'
import { computeLine } from './game'

/**
 * "Analizza con Stockfish": the local server evaluates every position of the main line, then the moves are
 * classified here (only notable ones get a symbol) and arrows are added:
 *   green  = best move, shown on the position before an inaccuracy/mistake/blunder
 *   red    = tactical threat of the side that just moved (what it would capture/check with a free extra move)
 * Moves flagged as errors or brilliant are re-checked with 4× the time before keeping the symbol.
 * Symbols and arrows already in the PGN are kept.
 */

interface EngineLine { cp?: number; mate?: number; pv: string[] }
interface PositionEval { lines: EngineLine[] }

// thresholds in winning chances (0–100) lost by the move
const INACCURACY = 7
const MISTAKE = 12
const BLUNDER = 20
const BRILLIANT_TOLERANCE = 3 // a sacrifice may be slightly below the engine's top choice
const ONLY_MOVE_GAP = 25 // best vs 2nd best for "Ottima"
const MAX_GREAT = 4 // "Ottima" only on the clearest only-moves of the game
const THREAT_GAIN = 30 // what a free move would gain for a "minaccia"
const RECHECK = 4 // time multiplier for the second look
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

/** Winning chances 0–100 for the side to move (lichess formula). */
export function winChance(l: EngineLine | undefined) {
  if (!l) return 50
  if (l.mate != null) return l.mate > 0 ? 100 : 0
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * (l.cp ?? 0))) - 1)
}

/** Material of `color` minus the opponent's. */
function material(fen: string, color: 'w' | 'b') {
  let d = 0
  for (const ch of fen.split(' ')[0]) {
    const v = VALUE[ch.toLowerCase()]
    if (v == null) continue
    d += (ch === ch.toUpperCase()) === (color === 'w') ? v : -v
  }
  return d
}

const uciOf = (m: Move) => m.from + m.to + (m.promotion ?? '')
const arrowOf = (uci: string, color: Arrow['color']): Arrow => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), color })

/**
 * Sacrifice: the moved piece is left where the opponent can take it and, even after the mover's best
 * recapture on that square, the mover is down at least 2 points (works also when the sacrifice is declined).
 */
function isSacrifice(fenAfter: string, m: Move) {
  const m0 = material(m.before, m.color)
  const c = new Chess(fenAfter)
  const takes = c.moves({ verbose: true }).filter((x) => x.to === m.to && x.captured)
  if (!takes.length) return false
  return takes.some((x) => {
    const t = new Chess(fenAfter)
    t.move(x)
    const recaptures = t.moves({ verbose: true }).filter((y) => y.to === m.to && y.captured)
    const results = [material(t.fen(), m.color), ...recaptures.map((y) => material(new Chess(t.fen()).move(y).after, m.color))]
    return Math.max(...results) <= m0 - 2
  })
}

/** Details of a UCI move in `fen` (capture? check?). */
function moveInfo(fen: string, uci?: string) {
  if (!uci) return null
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
  } catch {
    return null
  }
}

/** Position with the other side to move (null move), or null when that is not legal (side to move in check). */
function nullMoveFen(fen: string) {
  const c = new Chess(fen)
  if (c.inCheck() || c.isGameOver()) return null
  const p = fen.split(' ')
  p[1] = p[1] === 'w' ? 'b' : 'w'
  p[3] = '-'
  return p.join(' ')
}

/** Asks the local server (Stockfish) to evaluate `fens`; streams progress. */
async function evaluate(fens: string[], scale: number, onProgress: (done: number, total: number) => void): Promise<PositionEval[]> {
  const res = await fetch('/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fens, scale }) })
  if (!res.ok || !res.body) throw new Error(res.status >= 500 ? 'server non raggiungibile: avvialo con npm run studio' : `errore ${res.status}`)
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buf = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += value
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buf.slice(0, i)) as { done?: number; total?: number; result?: PositionEval[]; error?: string }
      buf = buf.slice(i + 1)
      if (msg.error) throw new Error(msg.error)
      if (msg.result) return msg.result
      if (msg.done != null) onProgress(msg.done, msg.total ?? fens.length)
    }
  }
  throw new Error('analisi interrotta')
}

/** Symbol for move `k` (from fens[k] to fens[k+1]) given the evaluations of both positions. */
function classify(fens: string[], moves: Move[], k: number, here: PositionEval, next: PositionEval): GlyphId | null {
  const m = moves[k]
  const best = here.lines[0]
  const before = winChance(best)
  const after = 100 - winChance(next.lines[0])
  const loss = Math.max(0, before - after)
  const board = new Chess(fens[k])

  if (m.san.includes('#')) return null // automatic "matto"
  if (board.moves().length === 1) return 'forced'
  if (loss >= INACCURACY && !(before >= 97 && after >= 90) && before > 3) return loss >= BLUNDER ? 'blunder' : loss >= MISTAKE ? 'mistake' : 'inaccuracy'

  // a good sacrifice in a position that was not already won
  if (loss <= BRILLIANT_TOLERANCE && after >= 40 && before < 90 && isSacrifice(fens[k + 1], m)) return 'brilliant'

  // only good move: best by a wide margin, not an escape from check, not a plain recapture, game not already decided
  const second = here.lines[1]
  const recapture = k > 0 && !!moves[k - 1].captured && moves[k - 1].to === m.to
  if (best?.pv[0] === uciOf(m) && second && before - winChance(second) >= ONLY_MOVE_GAP && !board.inCheck() && !recapture && before < 90 && after >= 45)
    return 'great'
  return null
}

export interface AnalysisSummary { counts: Partial<Record<GlyphId, number>>; threats: number; bestArrows: number }

/** Returns the main line's notes with engine symbols and arrows merged in. */
export async function analyzeLine(
  startFen: string,
  line: LineData,
  onProgress: (done: number, total: number) => void,
): Promise<{ notes: Record<number, PlyNote>; summary: AnalysisSummary }> {
  const { fens, moves } = computeLine(startFen, line.moves)
  const nulls = fens.map((f, i) => (i > 0 && i < fens.length - 1 ? nullMoveFen(f) : null))
  const extra = nulls.filter((f): f is string => !!f)
  const evals = await evaluate([...fens, ...extra], 1, onProgress)
  const pos = evals.slice(0, fens.length)
  let j = fens.length
  const threatEval = nulls.map((f) => (f ? evals[j++] : undefined))

  // first pass, then a deeper second look at the moves that would get a strong symbol
  let glyphs = moves.map((_, k) => classify(fens, moves, k, pos[k], pos[k + 1]))
  // errors and sacrifices (a sacrifice may look slightly worse at low depth)
  const doubtful = glyphs.flatMap((g, k) => ((g && g !== 'forced' && g !== 'great') || (!g && isSacrifice(fens[k + 1], moves[k])) ? [k] : []))
  if (doubtful.length) {
    const idx = [...new Set(doubtful.flatMap((k) => [k, k + 1]))]
    const total = evals.length
    const deep = await evaluate(idx.map((i) => fens[i]), RECHECK, (d, t) => onProgress(total + d, total + t))
    idx.forEach((i, n) => (pos[i] = deep[n]))
    glyphs = glyphs.map((g, k) => (doubtful.includes(k) ? classify(fens, moves, k, pos[k], pos[k + 1]) : g))
  }
  // keep "Ottima" only on the clearest only-moves (largest gap to the 2nd best)
  const gap = (k: number) => winChance(pos[k].lines[0]) - winChance(pos[k].lines[1])
  const greats = glyphs.flatMap((g, k) => (g === 'great' ? [k] : [])).sort((a, b) => gap(b) - gap(a))
  for (const k of greats.slice(MAX_GREAT)) glyphs[k] = null

  const notes: Record<number, PlyNote> = structuredClone(line.notes)
  const noteAt = (n: number) => (notes[n] ??= { arrows: [], highlights: [], comment: '' })
  const engineArrows = new Map<number, Arrow[]>()
  const addArrow = (n: number, a: Arrow) => engineArrows.set(n, [...(engineArrows.get(n) ?? []), a])
  const summary: AnalysisSummary = { counts: {}, threats: 0, bestArrows: 0 }

  moves.forEach((_, k) => {
    const n = k + 1 // the note after this move carries its symbol
    const glyph = glyphs[k]
    if (glyph) {
      const note = noteAt(n)
      if (note.glyph === undefined) {
        note.glyph = glyph
        summary.counts[glyph] = (summary.counts[glyph] ?? 0) + 1
      }
      const bestMove = pos[k].lines[0]?.pv[0]
      if ((glyph === 'inaccuracy' || glyph === 'mistake' || glyph === 'blunder') && bestMove) {
        addArrow(k, arrowOf(bestMove, 'green')) // what should have been played, shown before the move
        summary.bestArrows++
      }
    }

    // tactical threat created by this move: a capture of a piece or a check the mover could play with a free move.
    // Skipped mid-exchange (the side to move is about to capture anyway).
    const t = threatEval[n]?.lines[0]
    if (!t?.pv[0] || n >= fens.length - 1) return
    const reply = moveInfo(fens[n], pos[n].lines[0]?.pv[0])
    const threat = moveInfo(nulls[n]!, t.pv[0])
    const after = 100 - winChance(pos[n].lines[0])
    const tactical = !!threat && ((threat.captured && threat.captured !== 'p') || threat.san.includes('+') || threat.san.includes('#'))
    const mateThreat = t.mate != null && t.mate > 0 && t.mate <= 3
    if (!reply?.captured && tactical && (winChance(t) - after >= THREAT_GAIN || mateThreat)) {
      addArrow(n, arrowOf(t.pv[0], 'red'))
      summary.threats++
    }
  })

  // engine arrows only where the PGN has none (its own annotations win)
  for (const [n, arrows] of engineArrows) {
    const note = noteAt(n)
    if (!note.arrows.length) note.arrows = arrows.filter((a, i) => arrows.findIndex((b) => b.from === a.from && b.to === a.to) === i)
  }
  return { notes, summary }
}
