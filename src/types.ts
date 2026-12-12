export type Format = 'post' | 'square' | 'story' | 'reel'

export const FORMATS: Record<Format, { label: string; w: number; h: number; video: boolean; hint: string }> = {
  post: { label: 'Post 4:5', w: 1080, h: 1350, video: false, hint: 'Post singolo o carosello (consigliato)' },
  square: { label: 'Post 1:1', w: 1080, h: 1080, video: false, hint: 'Post quadrato o carosello' },
  story: { label: 'Storia 9:16', w: 1080, h: 1920, video: true, hint: 'Storia (immagine o video)' },
  reel: { label: 'Reel 9:16', w: 1080, h: 1920, video: true, hint: 'Video animato delle mosse' },
}

export type PostStatus = 'idea' | 'bozza' | 'pronto' | 'pubblicato'

export const STATUSES: Record<PostStatus, { label: string; color: string }> = {
  idea: { label: 'Idea', color: '#8b8fa3' },
  bozza: { label: 'Bozza', color: '#d9a441' },
  pronto: { label: 'Pronto', color: '#4caf7a' },
  pubblicato: { label: 'Pubblicato', color: '#5b8def' },
}

export type Layout = 'cover' | 'versus' | 'facts' | 'board' | 'boardFull' | 'quiz' | 'themes' | 'spoiler' | 'text' | 'cta' | 'news'

export const LAYOUTS: Record<Layout, { label: string; hint: string }> = {
  versus: { label: 'Sfidanti', hint: 'Copertina con i due giocatori' },
  facts: { label: 'Curiosità', hint: 'Lo sapevi? Curiosità con fonte (CURIOSITY)' },
  cover: { label: 'Copertina', hint: 'Titolo grande, scacchiera piccola' },
  board: { label: 'Scacchiera + testo', hint: 'Titolo, scacchiera, spiegazione' },
  boardFull: { label: 'Solo scacchiera', hint: 'Scacchiera grande, testo minimo' },
  quiz: { label: 'Quiz / Tattica', hint: '“Il bianco muove e vince”' },
  themes: { label: 'Temi tattici', hint: 'Elenco di indizi (rimozione del difensore…)' },
  spoiler: { label: 'Spoiler', hint: 'Avviso: pensaci prima di scorrere' },
  text: { label: 'Solo testo', hint: 'Storia, spiegazione, curiosità' },
  cta: { label: 'Chiusura / CTA', hint: 'Segui, salva, condividi' },
  news: { label: 'Notizia', hint: 'AItalia News: slide verde (sinistra), bianca (centro) o rossa (destra)' },
}

export type ArrowColor = 'green' | 'red' | 'blue' | 'yellow'

export interface Arrow { from: string; to: string; color: ArrowColor }
export interface Highlight { square: string; color: ArrowColor }

export type GlyphId = 'brilliant' | 'great' | 'best' | 'forced' | 'mate' | 'interesting' | 'inaccuracy' | 'mistake' | 'blunder' | 'winner' | 'loser'

export interface PlyNote {
  arrows: Arrow[]
  highlights: Highlight[]
  comment: string
  /** symbol for the move that led to this position; '' = none (also disables the automatic #) */
  resigned?: 'w' | 'b' // side resigning at this position
  winner?: 'w' | 'b' | '' // winning side at this position; undefined = automatic checkmate
  glyph?: GlyphId | ''
}

/** A line of moves. Variations hang off a ply: `variations[k]` are alternatives to `moves[k]`, played from the position after k moves. */
export interface LineData {
  moves: string[] // SAN
  notes: Record<number, PlyNote> // keyed by ply within this line (n = after n moves)
  variations?: Record<number, LineData[]>
}

export interface BoardState extends LineData {
  startFen: string
  moves: string[] // SAN from startFen (main line)
  ply: number // position shown = after `ply` moves
  notes: Record<number, PlyNote> // per ply annotations
  flipped: boolean
  showLastMove: boolean
}

export interface Slide {
  id: string
  layout: Layout
  title: string
  subtitle: string
  body: string
  showBoard: boolean
  showTurn?: boolean // quiz: show "Muove il bianco/nero" chip (default true)
  items?: string[] // themes list / CTA buttons
  players?: Players // versus cover
  facts?: Fact[] // curiosities slide (CURIOSITY agent, with verified sources)
  news?: NewsInfo // AItalia News slide: area (colour) and sources; title = headline, subtitle = topic, body = text
  board: BoardState
  tacticReel?: boolean // spoken challenge, countdown, then animated solution
  // video only
  playFrom: number | null // animate moves from this ply…
  playTo?: number | null // …up to this ply (null/undefined = end of the main line)
  duration: number // seconds for static scene
  coverArt?: string // artwork URL; empty string uses the board cover
  bgImage?: string // dataURL
  bgOverlay: number // 0..1 darkening
}

export interface Post {
  id: string
  rubricaId: string
  name: string
  format: Format
  status: PostStatus
  date: string // planned date yyyy-mm-dd
  slides: Slide[]
  caption: string
  hashtags: string
  secondsPerMove: number
  audio?: PostAudio | null // soundtrack mixed into exported MP4s (looped)
  showMoveLabel: boolean
  game?: { headers: Record<string, string> } // PGN headers of the imported game
  source?: PostSource // where the content was imported from (used to avoid duplicates)
  match?: number // chessMatch: number shown in the header ("Match 3")
  createdAt: number
  updatedAt: number
}

export interface Rubrica {
  id: string
  name: string
  emoji: string
  color: string
  description: string
  hashtags: string
  defaultFormat: Format
  template?: TemplateId
}

export type TemplateId = 'standard' | 'chessolve' | 'chesstrategy' | 'chessmatch'
/** Templates built from a whole game (sfidanti, partita video, curiosità, chiusura). */
export const isGameTemplate = (t?: string) => t === 'chesstrategy' || t === 'chessmatch'

export interface Players {
  white: string
  black: string
  whiteInfo?: string // e.g. Elo, title, country
  blackInfo?: string
  whiteArt?: string // portrait (dataURL); without it the circle shows the king
  blackArt?: string
}

export interface BoardTheme { light: string; dark: string; texture?: 'cosmic' }

export interface Brand {
  handle: string
  name: string
  bg: string
  bg2: string
  fg: string
  muted: string
  fontTitle: string
  fontBody: string
  boardTheme: BoardTheme
  pieceSet: string
  coords: boolean
  boardBorder: boolean
  logo?: string
  footer: boolean
  notation: Notation
}

export type Notation = 'it' | 'en'

export interface PostAudio {
  src: string // URL in /audio or uploaded dataURL
  name: string
  volume: number // 0..1
}

export interface PostSource {
  kind: 'lichess-puzzle'
  id: string
  rating?: number
  themes?: string[]
}

export interface Fact {
  testo: string
  fonte?: string // URL
  fonteLabel?: string // site name
}

export type NewsArea = 'sinistra' | 'centro' | 'destra'

export const NEWS_AREAS: Record<NewsArea, { label: string; bg: string; bg2: string; fg: string; muted: string; accent: string; emoji: string }> = {
  sinistra: { label: 'Sinistra', bg: '#17603d', bg2: '#1f7a4d', fg: '#ffffff', muted: '#cfe9da', accent: '#ffe27a', emoji: '🟢' },
  centro: { label: 'Centro', bg: '#f6f3ec', bg2: '#ffffff', fg: '#16181d', muted: '#5d6270', accent: '#b3261e', emoji: '⚪' },
  destra: { label: 'Destra', bg: '#a3201a', bg2: '#c62d24', fg: '#ffffff', muted: '#f6d3cf', accent: '#ffe27a', emoji: '🔴' },
}

export interface NewsSource { testata: string; url: string; verificata?: boolean }
export interface NewsInfo { area: NewsArea; fonti: NewsSource[]; data?: string }
