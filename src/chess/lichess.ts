import { Chess } from 'chess.js'
import type { Post, Rubrica, Slide } from '../types'
import { chesSolveSlides, newPost, uid } from '../defaults'

/** Lichess puzzles (database CC0, https://database.lichess.org/#puzzles) → chesSolve posts. */

export interface Puzzle {
  id: string
  startFen: string // position BEFORE the opponent's last move
  moves: string[] // SAN: [opponent's last move, ...solution]
  rating?: number
  plays?: number
  popularity?: number
  themes: string[] // lichess keys
}

export const THEMES_IT: Record<string, string> = {
  mateIn1: 'Matto in 1',
  mateIn2: 'Matto in 2',
  mateIn3: 'Matto in 3',
  mateIn4: 'Matto in 4',
  mateIn5: 'Matto lungo',
  fork: 'Forchetta',
  pin: 'Inchiodatura',
  skewer: 'Infilata',
  discoveredAttack: 'Attacco di scoperta',
  doubleCheck: 'Scacco doppio',
  sacrifice: 'Sacrificio',
  deflection: 'Deviazione',
  attraction: 'Adescamento',
  interference: 'Interferenza',
  clearance: 'Sgombero',
  xRayAttack: 'Raggi X',
  zugzwang: 'Zugzwang',
  intermezzo: 'Mossa intermedia',
  capturingDefender: 'Rimozione del difensore',
  hangingPiece: 'Pezzo indifeso',
  trappedPiece: 'Pezzo intrappolato',
  backRankMate: 'Matto del corridoio',
  smotheredMate: 'Matto affogato',
  anastasiaMate: 'Matto di Anastasia',
  bodenMate: 'Matto di Boden',
  arabianMate: 'Matto arabo',
  hookMate: 'Matto ad uncino',
  dovetailMate: 'Matto a coda di rondine',
  doubleBishopMate: 'Matto dei due alfieri',
  killBoxMate: 'Matto a scatola',
  vukovicMate: 'Matto di Vuković',
  epauletteMate: 'Matto delle spalline',
  promotion: 'Promozione',
  underPromotion: 'Sottopromozione',
  advancedPawn: 'Pedone avanzato',
  attackingF2F7: 'Attacco su f2/f7',
  quietMove: 'Mossa silenziosa',
  defensiveMove: 'Mossa difensiva',
  kingsideAttack: 'Attacco sul lato di re',
  queensideAttack: 'Attacco sul lato di donna',
  exposedKing: 'Re esposto',
  enPassant: 'En passant',
  castling: 'Arrocco',
}

/** Themes offered in the search (the "photogenic" ones). '' = mix. */
export const SEARCH_THEMES = ['', 'mateIn2', 'mateIn3', 'fork', 'sacrifice', 'discoveredAttack', 'pin', 'skewer', 'deflection', 'attraction', 'capturingDefender', 'backRankMate', 'smotheredMate', 'doubleCheck', 'hangingPiece', 'quietMove', 'endgame']

export const DIFFICULTIES: Record<string, string> = { easiest: 'Molto facile', easier: 'Facile', normal: 'Media', harder: 'Difficile', hardest: 'Molto difficile' }

const uciToSan = (chess: Chess, uci: string) =>
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] } as never).san

interface ApiPuzzle {
  game: { pgn: string }
  puzzle: { id: string; rating: number; plays: number; solution: string[]; themes: string[]; initialPly: number }
}

function fromApi(d: ApiPuzzle): Puzzle {
  const sans = d.game.pgn.trim().split(/\s+/)
  const chess = new Chess()
  for (const s of sans.slice(0, -1)) chess.move(s)
  const startFen = chess.fen()
  const last = chess.move(sans[sans.length - 1]).san
  const moves = [last, ...d.puzzle.solution.map((u) => uciToSan(chess, u))]
  return { id: d.puzzle.id, startFen, moves, rating: d.puzzle.rating, plays: d.puzzle.plays, themes: d.puzzle.themes }
}

export async function fetchNextPuzzle(theme: string, difficulty: string): Promise<Puzzle> {
  const q = new URLSearchParams({ difficulty })
  if (theme) q.set('angle', theme)
  const res = await fetch(`https://lichess.org/api/puzzle/next?${q}`, { headers: { Accept: 'application/json' } })
  if (res.status === 429) throw new Error('Lichess chiede di rallentare: riprova tra un minuto.')
  if (!res.ok) throw new Error(`Lichess non risponde (${res.status}).`)
  return fromApi(await res.json())
}

export async function fetchPuzzle(id: string): Promise<Puzzle> {
  const res = await fetch(`https://lichess.org/api/puzzle/${encodeURIComponent(id)}`, { headers: { Accept: 'application/json' } })
  if (res.status === 404) throw new Error(`Puzzle ${id} non trovato su Lichess.`)
  if (!res.ok) throw new Error(`Lichess non risponde (${res.status}).`)
  return fromApi(await res.json())
}

/** Row of the Lichess puzzle CSV: PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags */
export function fromCsvRow(row: string): Puzzle | null {
  const c = row.split(',')
  if (c.length < 8 || !/\//.test(c[1])) return null
  const chess = new Chess(c[1])
  const moves = c[2].trim().split(/\s+/).map((u) => uciToSan(chess, u))
  return { id: c[0], startFen: c[1], moves, rating: Number(c[3]) || undefined, popularity: Number(c[5]), plays: Number(c[6]) || undefined, themes: c[7].trim().split(/\s+/) }
}

/** Pasted text → puzzle IDs (from training links or bare IDs) and CSV rows. */
export function parsePasted(text: string): { ids: string[]; rows: string[] } {
  const ids: string[] = []
  const rows: string[] = []
  for (const raw of text.split(/\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('PuzzleId')) continue
    if (line.includes(',')) rows.push(line)
    else {
      const m = line.match(/training\/([A-Za-z0-9]{5,6})/) ?? line.match(/^([A-Za-z0-9]{5,6})$/)
      if (m) ids.push(m[1])
    }
  }
  return { ids, rows }
}

export const puzzleUrl = (id: string) => `https://lichess.org/training/${id}`

export function puzzleTitle(p: Puzzle) {
  const solverWhite = p.startFen.split(' ')[1] === 'b' // the opponent moves first
  const side = solverWhite ? '*bianco*' : '*nero*'
  const mate = p.themes.map((t) => t.match(/^mateIn(\d)$/)?.[1]).find(Boolean)
  return mate ? `Mossa al ${side} e matto in ${mate}` : p.themes.includes('mate') ? `Mossa al ${side} e matto` : `Mossa al ${side} e vince`
}

export const themesIt = (p: Puzzle) => p.themes.map((t) => THEMES_IT[t]).filter((t): t is string => !!t && !t.startsWith('Matto in'))

/** One vertical reel: spoken challenge, countdown and animated solution. */
export function puzzleToPost(rubrica: Rubrica, p: Puzzle): Post {
  const post = newPost({ ...rubrica, template: 'chessolve' }, 'reel')
  const flipped = p.startFen.split(' ')[1] === 'w' // solver plays black → black at the bottom
  // yellow arrow on the opponent's last move (the move that sets up the puzzle)
  const first = new Chess(p.startFen).move(p.moves[0])
  const notes = { 2: { arrows: [], highlights: [], comment: '', glyph: 'brilliant' as const }, 1: { arrows: [{ from: first.from, to: first.to, color: 'yellow' as const }], highlights: [], comment: '' } }
  const base = { startFen: p.startFen, moves: p.moves, notes, flipped, showLastMove: true }
  const slides: Slide[] = chesSolveSlides().map((s) => ({
    ...s, id: uid(), title: puzzleTitle(p), board: { ...base, ply: 1 }, playFrom: 1, playTo: null,
  }))
  return {
    ...post,
    name: `Lichess #${p.id}`,
    slides,
    caption: `${puzzleTitle(p).replace(/\*/g, '')}. Riesci a trovare la soluzione? Scrivila nei commenti 👇\n\nPuzzle Lichess #${p.id}${p.rating ? ` (rating ${p.rating})` : ''} · ${puzzleUrl(p.id)}\nFonte: Lichess puzzle database (CC0)`,
    source: { kind: 'lichess-puzzle', id: p.id, rating: p.rating, themes: p.themes },
  }
}
