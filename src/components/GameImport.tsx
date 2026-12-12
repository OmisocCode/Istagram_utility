import { useEffect, useState } from 'react'
import type { BoardState, Format, Players, Post, Rubrica, Slide } from '../types'
import { FORMATS, isGameTemplate } from '../types'
import { countVariations, gameTitle, parseGame, type ParsedGame } from '../chess/pgn'
import { computeLine } from '../chess/game'
import { analyzeLine, type AnalysisSummary } from '../chess/analysis'
import { GLYPHS } from '../chess/glyphs'
import { AUDIO_TRACKS, newPost, newSlide } from '../defaults'

/** Ply index of "move N" (white's move) in a line starting from `fen`. */
export function plyOfMove(fen: string, moveNumber: number) {
  const parts = fen.split(' ')
  const full = Number(parts[5] ?? 1) || 1
  return Math.max(0, (moveNumber - full) * 2 - (parts[1] === 'b' ? 1 : 0))
}

export function boardFromGame(g: ParsedGame, base: BoardState): BoardState {
  return {
    ...base,
    startFen: g.startFen,
    moves: g.line.moves,
    notes: g.line.notes,
    variations: g.line.variations,
    ply: g.line.moves.length,
  }
}

const known = (v?: string) => (v && v !== '?' && v !== '-' && !v.startsWith('?') ? v : '')

/** Players and event line for the "Sfidanti" cover, from PGN headers. */
export function versusFromHeaders(h: Record<string, string>): { players: Players; event: string } {
  const info = (title?: string, elo?: string) => [known(title), known(elo)].filter(Boolean).join(' · ')
  const year = known(h.Date)?.slice(0, 4)
  const result = known(h.Result) && h.Result !== '*' ? h.Result.replace('1/2-1/2', '½-½') : ''
  return {
    players: {
      white: known(h.White) || 'Bianco',
      black: known(h.Black) || 'Nero',
      whiteInfo: info(h.WhiteTitle, h.WhiteElo),
      blackInfo: info(h.BlackTitle, h.BlackElo),
    },
    event: [known(h.Event) || known(h.Site), year && /^\d{4}$/.test(year) ? year : '', result].filter(Boolean).join(' · '),
  }
}

/** Puts a parsed game into a slide: animated from `from` to the end. In chesSolve posts the quiz slides get the starting position. */
export function applyGameToPost(post: Post, slideId: string, g: ParsedGame, from: number, syncQuiz: boolean): Slide[] {
  const target = post.slides.find((s) => s.id === slideId)!
  const board = boardFromGame(g, target.board)
  const start = Math.min(from, board.moves.length)
  return post.slides.map((s) => {
    if (s.id === slideId) return { ...s, showBoard: true, board, playFrom: start, playTo: null }
    if (s.layout === 'versus') {
      const v = versusFromHeaders(g.headers)
      const old = s.players // a re-import keeps the portraits of the same players
      const players = { ...v.players, whiteArt: old?.white === v.players.white ? old.whiteArt : undefined, blackArt: old?.black === v.players.black ? old.blackArt : undefined }
      return { ...s, players, subtitle: v.event || s.subtitle }
    }
    if (syncQuiz && s.layout === 'quiz')
      return { ...s, board: { ...s.board, startFen: g.startFen, moves: g.line.moves.slice(0, start), notes: {}, variations: undefined, ply: start } }
    return s
  })
}

export function postFromGame(rubrica: Rubrica, format: Format, g: ParsedGame, from: number): Post {
  if (isGameTemplate(rubrica.template)) {
    // chesStrategy / chessMatch: sfidanti, partita animata, curiosità, chiusura
    const p = newPost(rubrica, format)
    const video = p.slides.find((s) => s.layout === 'boardFull')!
    const { players } = versusFromHeaders(g.headers)
    return { ...p, name: `${players.white} – ${players.black}`, slides: applyGameToPost(p, video.id, g, from, false), audio: AUDIO_TRACKS[0], game: { headers: g.headers } }
  }
  const p = newPost({ ...rubrica, template: 'standard' }, format)
  const { players, where } = gameTitle(g.headers)
  const board = boardFromGame(g, newSlide('boardFull').board)
  const play = { ...newSlide('boardFull', board), title: players || 'La partita', playFrom: Math.min(from, board.moves.length) }
  p.slides = [
    { ...newSlide('cover'), title: players || 'Partita commentata', subtitle: where },
    play,
    newSlide('cta'),
  ]
  p.name = players || 'Video da partita'
  p.audio = AUDIO_TRACKS[0]
  p.game = { headers: g.headers }
  return p
}

/** "3 geniali · 2 errori gravi · 4 minacce" */
export function summaryText(s: AnalysisSummary) {
  const parts = Object.entries(s.counts).map(([g, n]) => `${n}× ${GLYPHS[g as keyof typeof GLYPHS].label}`)
  if (s.bestArrows) parts.push(`${s.bestArrows} frecce mossa migliore`)
  if (s.threats) parts.push(`${s.threats} minacce`)
  return parts.length ? parts.join(' · ') : 'nessuna mossa notevole'
}

interface Props {
  onImport: (g: ParsedGame, from: number, syncQuiz: boolean) => void
  showSync?: boolean
  compact?: boolean
}

/** Paste or load a PGN (with variations, comments and !!/?? symbols) and choose where the video starts. */
export function GameImport({ onImport, showSync }: Props) {
  const [text, setText] = useState('')
  const [moveNo, setMoveNo] = useState('')
  const [sync, setSync] = useState(true)
  const [error, setError] = useState('')
  const [engine, setEngine] = useState<boolean | null>(null) // Stockfish available on the local server
  const [analyze, setAnalyze] = useState(true)
  const [progress, setProgress] = useState<string | null>(null)
  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((h) => setEngine(!!h?.stockfish))
      .catch(() => setEngine(false))
  }, [])
  let parsed: ParsedGame | null = null
  try {
    parsed = text.trim() ? parseGame(text) : null
  } catch {
    parsed = null
  }
  const moves = parsed?.line.moves.length ?? 0
  const from = parsed && moveNo ? plyOfMove(parsed.startFen, Number(moveNo)) : 0

  const loadFile = async (f?: File) => {
    if (f) setText(await f.text())
  }

  return (
    <div className="stack game-import">
      <textarea
        rows={5}
        value={text}
        onChange={(e) => (setText(e.target.value), setError(''))}
        placeholder={'Incolla il PGN (da lichess, chess.com, ChessBase…)\nVarianti tra ( ), commenti tra { }, simboli !! ?? $3…'}
      />
      <div className="row gap wrap">
        <input type="file" accept=".pgn,text/plain" onChange={(e) => loadFile(e.target.files?.[0])} style={{ flex: 1 }} />
        <label className="field" style={{ width: 150 }}>
          <span>Inizia dalla mossa n°</span>
          <input type="number" min={1} value={moveNo} onChange={(e) => setMoveNo(e.target.value)} placeholder="dall'inizio" />
        </label>
      </div>
      {parsed && (
        <p className="hint">
          {moves} semimosse ({Math.ceil(moves / 2)} mosse)
          {countVariations(parsed.line) > 0 && ` · ${countVariations(parsed.line)} varianti (mostrate prima della mossa principale)`}
          {gameTitle(parsed.headers).players && ` · ${gameTitle(parsed.headers).players}`}
          {from > 0 && ` · il video parte dalla posizione dopo ${from} semimosse`}
        </p>
      )}
      {parsed && parsed.skipped > 0 && (
        <p className="warn">
          Attenzione: il video conterrà solo {moves} mosse. Dalla mossa {parsed.firstError ?? 'successiva'} in poi il PGN non è leggibile o la mossa non è legale ({parsed.skipped}{' '}
          mosse ignorate): controlla il testo.
        </p>
      )}
      {showSync && (
        <label className="check">
          <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} /> Usa la posizione di partenza anche nella slide quiz
        </label>
      )}
      <label className="check" title={engine === false ? 'Server o Stockfish non disponibili: avvia npm run studio (brew install stockfish)' : ''}>
        <input type="checkbox" checked={analyze && engine !== false} disabled={engine === false || progress != null} onChange={(e) => setAnalyze(e.target.checked)} /> 🧠 Analizza con
        Stockfish: simboli sulle mosse notevoli, freccia verde sulla mossa migliore prima degli errori, frecce rosse sulle minacce
        {engine === false && ' (non disponibile)'}
      </label>
      {progress && <p className="hint">{progress}</p>}
      {error && <p className="warn">{error}</p>}
      <button
        className="primary"
        disabled={!parsed || !moves || progress != null}
        onClick={async () => {
          if (!parsed || !moves) return setError('Nessuna mossa trovata nel PGN.')
          if (computeLine(parsed.startFen, parsed.line.moves).moves.length === 0) return setError('Le mosse non sono valide.')
          let game = parsed
          if (analyze && engine) {
            setError('')
            setProgress('Stockfish sta analizzando la partita…')
            try {
              const { notes, summary } = await analyzeLine(parsed.startFen, parsed.line, (done, total) =>
                setProgress(`Stockfish: ${done}/${total} posizioni analizzate…`),
              )
              game = { ...parsed, line: { ...parsed.line, notes } }
              setProgress(`Analisi completata: ${summaryText(summary)}`)
            } catch (e) {
              setProgress(null)
              return setError(`Analisi non riuscita (${(e as Error).message}). Togli la spunta per importare senza analisi.`)
            }
          }
          onImport(game, Math.min(from, moves - 1), sync)
          setText('')
          setProgress(null)
        }}
      >
        {progress ? '⏳ Analisi in corso…' : analyze && engine ? '⚡ Analizza e crea animazione' : '⚡ Crea animazione'}
      </button>
    </div>
  )
}

export function GameImportDialog({ rubrica, onCreate, onClose }: { rubrica: Rubrica; onCreate: (p: Post) => void; onClose: () => void }) {
  const [format, setFormat] = useState<Format>(isGameTemplate(rubrica.template) ? rubrica.defaultFormat : 'reel')
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>⚡ Video da partita</h2>
        <p className="muted small" style={{ margin: 0 }}>
          {isGameTemplate(rubrica.template)
            ? `Crea un post ${rubrica.name}: sfidanti (presi dal PGN), partita animata con varianti e simboli, curiosità e pagina conclusiva, con musica in loop.`
            : "Crea un post con copertina, partita animata (con varianti, commenti e simboli dal PGN), chiusura e musica in loop. Poi puoi rifinire tutto nell'editor."}
        </p>
        <label className="field">
          <span>Formato</span>
          <select value={format} onChange={(e) => setFormat(e.target.value as Format)}>
            {(['reel', 'story', 'post', 'square'] as Format[]).map((f) => (
              <option key={f} value={f}>
                {FORMATS[f].label}
                {FORMATS[f].video ? '' : ' (carosello con slide video)'}
              </option>
            ))}
          </select>
        </label>
        <GameImport onImport={(g, from) => onCreate(postFromGame(rubrica, format, g, from))} />
        <button className="ghost" onClick={onClose}>
          Annulla
        </button>
      </div>
    </div>
  )
}
