import { WS } from './workspace'
import type { PostAudio, BoardState, BoardTheme, Brand, Format, Layout, Post, Rubrica, Slide } from './types'
import { isGameTemplate } from './types'

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export const PIECE_SETS = ['chesspace', 'cburnett', 'merida', 'alpha', 'california', 'cardinal', 'maestro', 'staunty', 'companion']

export const BOARD_THEMES: Record<string, BoardTheme> = {
  'ChesSpace · Luna': { light: '#eee9dc', dark: '#08152d', texture: 'cosmic' },
  'ChesSpace · Avorio': { light: '#f3eddf', dark: '#101b35' },
  'ChesSpace · Lilla': { light: '#eee8fa', dark: '#554680' },
  Classico: { light: '#f0d9b5', dark: '#b58863' },
  Torneo: { light: '#eeeed2', dark: '#769656' },
  Ghiaccio: { light: '#dee3e6', dark: '#8ca2ad' },
  Notte: { light: '#9aa3b5', dark: '#4a5468' },
  Corallo: { light: '#f3e2d3', dark: '#d0806a' },
  Viola: { light: '#e8e0f0', dark: '#8a6fb0' },
  Marmo: { light: '#ebe6dc', dark: '#a39a8b' },
}

export const FONTS = ['Inter', 'Montserrat', 'Playfair Display', 'DM Serif Display', 'Bebas Neue', 'Space Grotesk']

export const ARROW_COLORS: Record<string, string> = {
  green: '#15781b',
  red: '#c0262d',
  blue: '#1f5fc4',
  yellow: '#e0a800',
}

/** AItalia News (formerly NewsWord): editorial identity. */
const newsWordBrand = (): Brand => ({
  handle: '@aitalianews',
  name: 'AItalia News',
  bg: '#101318',
  bg2: '#1f2530',
  fg: '#f4f4f2',
  muted: '#a3a9b6',
  fontTitle: 'Space Grotesk',
  fontBody: 'Inter',
  boardTheme: { ...BOARD_THEMES.Classico },
  pieceSet: 'cburnett',
  logo: '/graphics/aitalia-news-logo.png',
  coords: true,
  boardBorder: true,
  footer: true,
  notation: 'it',
})

export const defaultBrand = (): Brand => (WS.chess ? chessSpaceBrand() : newsWordBrand())

const chessSpaceBrand = (): Brand => ({
  handle: '@_chesspace_',
  name: 'ChesSpace',
  bg: '#070e20',
  bg2: '#192846',
  fg: '#f5f1e8',
  muted: '#b4b2cb',
  fontTitle: 'Playfair Display',
  fontBody: 'Inter',
  boardTheme: { ...BOARD_THEMES['ChesSpace · Luna'] },
  pieceSet: 'chesspace',
  logo: '/graphics/emblem.webp',
  coords: true,
  boardBorder: true,
  footer: true,
  notation: 'it',
})

export const AUDIO_TRACKS: PostAudio[] = [{ src: '/audio/ChesSpace_Enigma_30s.mp3', name: 'ChesSpace Enigma (30 s)', volume: 0.8 }]

/** Soundtrack for a post: explicit choice, otherwise the default track for chesSolve posts. */
export const postAudio = (post: Post, rubrica?: Rubrica): PostAudio | null =>
  post.audio !== undefined ? post.audio : rubrica?.template === 'chessolve' || isGameTemplate(rubrica?.template) ? AUDIO_TRACKS[0] : null

export const chesSolveRubrica = (): Rubrica => ({
  id: 'chessolve',
  name: 'chesSolve',
  emoji: '🧩',
  color: '#a99bff',
  description: 'Reel tattici: posizione, ELO, voce, countdown e soluzione animata',
  hashtags: '#scacchi #chesspuzzle #tattica #chess #chesSolve',
  defaultFormat: 'reel',
  template: 'chessolve',
})

export const TACTICAL_THEMES = [
  'Rimozione del difensore',
  'Matto delle spalline',
  'Matto del corridoio',
  'Matto affogato',
  'Matto di Anastasia',
  'Matto di Boden',
  'Matto arabo',
  'Deviazione',
  'Adescamento',
  'Attrazione',
  'Inchiodatura',
  'Infilata',
  'Forchetta',
  'Attacco doppio',
  'Scacco di scoperta',
  'Scacco doppio',
  'Sovraccarico',
  'Interferenza',
  'Sgombero',
  'Raggi X',
  'Mossa intermedia',
  'Zugzwang',
  'Sacrificio di donna',
  'Promozione',
  'Pezzo indifeso',
]

export const chesStrategyRubrica = (): Rubrica => ({
  id: 'chesstrategy',
  name: 'chesStrategy',
  emoji: '♞',
  color: '#8f86ff',
  description: 'Grandi partite: gli sfidanti, la partita animata, le curiosità',
  hashtags: '#scacchi #partitedischacchi #chess #chessgame #chesStrategy',
  defaultFormat: 'post',
  template: 'chesstrategy',
})

/** World championship games: like chesStrategy, with "Match N" in the header and the players around the board in the video. */
export const chessMatchRubrica = (): Rubrica => ({
  id: 'chessmatch',
  name: 'chessMatch',
  emoji: '🏆',
  color: '#8f86ff',
  description: 'Il mondiale partita per partita: sfidanti, match animato con i giocatori, curiosità',
  hashtags: '#scacchi #mondialediscacchi #chess #worldchampionship #chessMatch',
  defaultFormat: 'post',
  template: 'chessmatch',
})

export const chesStrategySlides = (): Slide[] => [
  { ...newSlide('versus'), title: '', subtitle: 'Torneo · Anno', players: { white: 'Giocatore Bianco', black: 'Giocatore Nero', whiteInfo: '', blackInfo: '' } },
  { ...newSlide('boardFull'), title: '*La partita*', playFrom: 0, playTo: null },
  { ...newSlide('facts'), title: 'Lo *sapevi*?', body: '', facts: [] },
  {
    ...newSlide('cta'),
    title: 'Ti è piaciuta la partita?',
    body: 'Salva il post e seguici per rivivere altre grandi sfide',
    items: ['❤️ Like', 'Condividi', 'Segui'],
  },
]

/** NewsWord starts with no rubriche: they are created from the sidebar. */
export const defaultRubriche = (): Rubrica[] => (WS.chess ? [chesSolveRubrica(), chesStrategyRubrica(), chessMatchRubrica()] : [])

export const emptyBoard = (fen = START_FEN): BoardState => ({
  startFen: fen,
  moves: [],
  ply: 0,
  notes: {},
  flipped: false,
  showLastMove: true,
})

export const BOARDLESS: Layout[] = ['text', 'cta', 'themes', 'spoiler', 'versus', 'facts', 'news']
const SLIDE_TITLES: Partial<Record<Layout, string>> = {
  cta: 'Ti è piaciuto?',
  quiz: 'Il bianco muove e vince',
  themes: 'Temi tattici',
  spoiler: 'Attenzione *spoiler*!',
  facts: 'Lo *sapevi*?',
}

export const newSlide = (layout: Layout = 'board', board?: BoardState): Slide => ({
  id: uid(),
  layout,
  title: SLIDE_TITLES[layout] ?? 'Titolo',
  subtitle: '',
  body: layout === 'cta' ? 'Salva il post e seguici per nuove idee ogni settimana' : layout === 'spoiler' ? 'Prima di scorrere, prenditi un minuto per pensarci.\nScrivi la tua soluzione nei commenti 👇' : '',
  showBoard: WS.chess && !BOARDLESS.includes(layout),
  items: layout === 'themes' ? ['Rimozione del difensore'] : layout === 'cta' ? ['Salva', 'Condividi', 'Segui'] : undefined,
  board: board ? structuredClone(board) : emptyBoard(),
  playFrom: null,
  duration: 3,
  bgOverlay: 0.55,
})

export const chesSolveSlides = (): Slide[] => {
  return [{ ...newSlide('quiz'), title: 'Trova la mossa vincente', tacticReel: true, playFrom: 0, duration: 7 }]
}

export const newPost = (rubrica: Rubrica, format?: Format): Post => {
  const f = rubrica.template === 'chessolve' ? 'reel' : format ?? rubrica.defaultFormat
  const slides: Slide[] = !WS.chess
    ? // pages without chess: text slides only
      f === 'story'
      ? [{ ...newSlide('text'), title: rubrica.name }]
      : [{ ...newSlide('cover'), title: rubrica.name }, newSlide('text'), newSlide('cta')]
    : rubrica.template === 'chessolve'
      ? chesSolveSlides()
      : isGameTemplate(rubrica.template)
      ? chesStrategySlides()
      : f === 'reel'
      ? [{ ...newSlide('cover'), title: rubrica.name }, { ...newSlide('boardFull'), playFrom: 0 }, newSlide('cta')]
      : f === 'story'
        ? [newSlide('board')]
        : [{ ...newSlide('cover'), title: rubrica.name }, newSlide('board'), newSlide('cta')]
  return {
    id: uid(),
    rubricaId: rubrica.id,
    name: rubrica.template === 'chessolve' ? 'Nuovo quiz' : isGameTemplate(rubrica.template) ? 'Nuova partita' : 'Nuovo post',
    format: f,
    status: 'idea',
    date: '',
    slides,
    caption: '',
    hashtags: rubrica.hashtags,
    secondsPerMove: 1.6,
    showMoveLabel: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
}
