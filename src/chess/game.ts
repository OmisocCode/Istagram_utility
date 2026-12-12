import { Chess, validateFen, type Move } from 'chess.js'

/** grid[row][col]: row 0 = rank 8, col 0 = file a. Cell = 'wK', 'bP', ... or null */
export type Grid = (string | null)[][]

export const FILES = 'abcdefgh'

export const squareOf = (col: number, row: number) => FILES[col] + (8 - row)
export const coordsOf = (sq: string) => ({ col: FILES.indexOf(sq[0]), row: 8 - Number(sq[1]) })

export function parsePlacement(fen: string): Grid {
  const rows = fen.split(' ')[0].split('/')
  const grid: Grid = []
  for (let r = 0; r < 8; r++) {
    const line: (string | null)[] = []
    for (const ch of rows[r] ?? '8') {
      if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) line.push(null)
      else line.push((ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase())
    }
    while (line.length < 8) line.push(null)
    grid.push(line.slice(0, 8))
  }
  return grid
}

export function gridToFen(grid: Grid, turn: 'w' | 'b'): string {
  const placement = grid
    .map((row) => {
      let s = ''
      let empty = 0
      for (const c of row) {
        if (!c) empty++
        else {
          if (empty) s += empty
          empty = 0
          s += c[0] === 'w' ? c[1] : c[1].toLowerCase()
        }
      }
      return s + (empty ? empty : '')
    })
    .join('/')
  const at = (sq: string) => {
    const { col, row } = coordsOf(sq)
    return grid[row][col]
  }
  let castling = ''
  if (at('e1') === 'wK') {
    if (at('h1') === 'wR') castling += 'K'
    if (at('a1') === 'wR') castling += 'Q'
  }
  if (at('e8') === 'bK') {
    if (at('h8') === 'bR') castling += 'k'
    if (at('a8') === 'bR') castling += 'q'
  }
  return `${placement} ${turn} ${castling || '-'} - 0 1`
}

export const isPlayableFen = (fen: string) => validateFen(fen).ok

export interface Line {
  fens: string[] // fens[i] = position after i moves
  moves: Move[] // moves[i] leads from fens[i] to fens[i+1]
  playable: boolean
}

const cache = new Map<string, Line>()

export function computeLine(startFen: string, sans: string[]): Line {
  const key = startFen + '|' + sans.join(' ')
  const hit = cache.get(key)
  if (hit) return hit
  let line: Line
  if (!isPlayableFen(startFen)) {
    line = { fens: [startFen], moves: [], playable: false }
  } else {
    const chess = new Chess(startFen)
    const fens = [chess.fen()]
    const moves: Move[] = []
    for (const san of sans) {
      try {
        const m = chess.move(san)
        moves.push(m)
        fens.push(chess.fen())
      } catch {
        break
      }
    }
    line = { fens, moves, playable: true }
  }
  if (cache.size > 300) cache.clear()
  cache.set(key, line)
  return line
}

export function moveNumberLabel(startFen: string, ply: number, san: string): string {
  // ply is 1-based index of the move just played
  const parts = startFen.split(' ')
  const whiteStarts = parts[1] !== 'b'
  const fullStart = Number(parts[5] ?? 1) || 1
  const idx = ply - 1 + (whiteStarts ? 0 : 1)
  const num = fullStart + Math.floor(idx / 2)
  const white = idx % 2 === 0
  return white ? `${num}. ${san}` : `${num}… ${san}`
}

export interface ParsedPgn {
  startFen: string
  moves: string[]
  comments: Record<number, string>
  headers: Record<string, string>
}

export function parsePgn(pgn: string): ParsedPgn {
  const chess = new Chess()
  chess.loadPgn(pgn.trim())
  const headers = chess.getHeaders() as Record<string, string>
  const verbose = chess.history({ verbose: true })
  const startFen = verbose.length ? verbose[0].before : headers.FEN || chess.fen()
  const moves = verbose.map((m) => m.san)
  const comments: Record<number, string> = {}
  const byFen = new Map<string, string>()
  for (const c of chess.getComments()) if (c.comment) byFen.set(c.fen, c.comment)
  verbose.forEach((m, i) => {
    const c = byFen.get(m.after)
    if (c) comments[i + 1] = c
  })
  const c0 = byFen.get(startFen)
  if (c0) comments[0] = c0
  return { startFen, moves, comments, headers }
}

export function linePgn(startFen: string, sans: string[]): string {
  const chess = new Chess(startFen)
  for (const s of sans) chess.move(s)
  return chess.pgn()
}
