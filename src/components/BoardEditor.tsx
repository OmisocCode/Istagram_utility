import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { ArrowColor, BoardState, GlyphId, LineData, PlyNote } from '../types'
import { removeVariation, resolveLine, samePath, truncateLine, updateLine, type LinePath } from '../chess/lines'
import { countVariations, parseGame } from '../chess/pgn'
import { GLYPHS, GLYPH_IDS, glyphFor } from '../chess/glyphs'
import { useStore } from '../store'
import { usePieces, useFontsReady } from '../assets'
import { drawBoard } from '../render/board'
import { computeLine, gridToFen, isPlayableFen, linePgn, parsePlacement, squareOf, coordsOf } from '../chess/game'
import { pieceUrl } from '../chess/pieces'
import { sanLabel } from '../render/slide'
import { ARROW_COLORS, START_FEN, emptyBoard } from '../defaults'

type Mode = 'move' | 'setup' | 'annotate'

interface Props {
  board: BoardState
  onChange: (b: BoardState) => void
  onResign?: (board: BoardState, ply: number) => void
  sources?: { index: number; board: BoardState; title: string }[]
}

const SIZE = 368
const emptyNote = (): PlyNote => ({ arrows: [], highlights: [], comment: '' })

export function BoardEditor({ board, onChange, onResign, sources = [] }: Props) {
  const brand = useStore((s) => s.brand)
  const pieces = usePieces(brand.pieceSet)
  const fonts = useFontsReady()
  const ref = useRef<HTMLCanvasElement>(null)
  const [mode, setMode] = useState<Mode>('move')
  const [color, setColor] = useState<ArrowColor>('green')
  const [selected, setSelected] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ from: string; x: number; y: number; moved: boolean; button: number } | null>(null)
  const [palette, setPalette] = useState<string>('wQ')
  const [promo, setPromo] = useState<'q' | 'r' | 'b' | 'n'>('q')
  const [pgnText, setPgnText] = useState('')
  const [fenText, setFenText] = useState('')
  const [error, setError] = useState('')
  // which line is being edited: [] = main line (its ply is board.ply, saved), otherwise a variation (local ply)
  const [path, setPath] = useState<LinePath>([])
  const [vply, setVply] = useState(0)
  const [pending, setPending] = useState<string | null>(null) // SAN that differs from the line: variation or replace?

  const cur = (path.length ? resolveLine(board, path) : null) ?? { startFen: board.startFen, line: board as LineData }
  const inVar = path.length > 0 && cur.line !== board
  const line = computeLine(cur.startFen, cur.line.moves)
  const ply = Math.min(inVar ? vply : board.ply, line.fens.length - 1)
  const fen = line.fens[ply]
  const note = cur.line.notes[ply] ?? emptyNote()
  const lastMv = ply > 0 ? line.moves[ply - 1] : null
  const chess = useMemo(() => (line.playable ? new Chess(fen) : null), [fen, line.playable])
  const targets = useMemo(
    () => (chess && selected && mode === 'move' ? chess.moves({ square: selected as never, verbose: true }).map((m) => m.to as string) : ([] as string[])),
    [chess, selected, mode],
  )

  const setNote = (fn: (n: PlyNote) => PlyNote) => onChange(updateLine(board, inVar ? path : [], (l) => ({ ...l, notes: { ...l.notes, [ply]: fn(structuredClone(note)) } })))
  const goto = (p: number) => {
    setSelected(null)
    setPending(null)
    const c = Math.max(0, Math.min(line.moves.length, p))
    if (inVar) setVply(c)
    else onChange({ ...board, ply: c })
  }
  const gotoLine = (to: LinePath, p: number) => {
    setSelected(null)
    setPending(null)
    if (to.length) {
      setPath(to)
      setVply(p)
    } else {
      setPath([])
      onChange({ ...board, ply: p })
    }
  }
  const resetLines = () => {
    setPath([])
    setVply(0)
    setPending(null)
  }

  // draw
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    c.width = SIZE * dpr
    c.height = SIZE * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, SIZE, SIZE)
    const dragging = drag && drag.button === 0 && drag.moved && mode === 'move'
    const code = dragging ? parsePlacement(fen)[coordsOf(drag.from).row][coordsOf(drag.from).col] : null
    const preview = drag && (drag.button === 2 || mode === 'annotate') && drag.moved ? squareAt(drag.x, drag.y) : null
    drawBoard(ctx, {
      x: 0,
      y: 0,
      size: SIZE,
      fen,
      theme: brand.boardTheme,
      pieces,
      flipped: board.flipped,
      coords: brand.coords,
      font: brand.fontBody,
      lastMove: board.showLastMove && lastMv ? { from: lastMv.from, to: lastMv.to } : null,
      winner: note.winner,
      glyph: lastMv && glyphFor(note, lastMv.san) ? { square: lastMv.to, id: glyphFor(note, lastMv.san)! } : null,
      arrows: [...note.arrows, ...(preview && drag && preview !== drag.from ? [{ from: drag.from, to: preview, color }] : [])],
      highlights: note.highlights,
      selected,
      targets,
      hidden: dragging ? drag.from : null,
      ghost: dragging && code ? { code, x: drag.x, y: drag.y } : null,
    })
  })

  const squareAt = (x: number, y: number) => {
    let col = Math.floor((x / SIZE) * 8)
    let row = Math.floor((y / SIZE) * 8)
    col = Math.max(0, Math.min(7, col))
    row = Math.max(0, Math.min(7, row))
    if (board.flipped) {
      col = 7 - col
      row = 7 - row
    }
    return squareOf(col, row)
  }
  const pt = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * SIZE, y: ((e.clientY - r.top) / r.height) * SIZE }
  }

  const tryMove = (from: string, to: string) => {
    if (!chess) return false
    let m
    try {
      m = new Chess(fen).move({ from, to, promotion: promo } as never)
    } catch {
      return false
    }
    const san = m.san
    setSelected(null)
    const here = inVar ? path : []
    const moves = cur.line.moves
    if (moves[ply] === san) {
      goto(ply + 1)
      return true
    }
    const existing = (cur.line.variations?.[ply] ?? []).findIndex((v) => v.moves[0] === san)
    if (existing >= 0) {
      gotoLine([...here, { ply, vi: existing }], 1)
      return true
    }
    if (ply >= moves.length) {
      onChange(updateLine(inVar ? board : { ...board, ply: ply + 1 }, here, (l) => ({ ...l, moves: [...l.moves.slice(0, ply), san] })))
      if (inVar) setVply(ply + 1)
      return true
    }
    setPending(san)
    return true
  }

  const commitPending = (kind: 'variation' | 'replace') => {
    if (!pending) return
    const here = inVar ? path : []
    if (kind === 'variation') {
      const vi = cur.line.variations?.[ply]?.length ?? 0
      onChange(updateLine(board, here, (l) => ({ ...l, variations: { ...l.variations, [ply]: [...(l.variations?.[ply] ?? []), { moves: [pending], notes: {} }] } })))
      setPath([...here, { ply, vi }])
      setVply(1)
    } else {
      const next = updateLine(board, here, (l) => truncateLine(l, ply, pending))
      onChange(inVar ? next : { ...next, ply: ply + 1 })
      if (inVar) setVply(ply + 1)
    }
    setPending(null)
  }

  const placePiece = (sq: string) => {
    if (board.moves.length && !confirm('Modificare la posizione cancella le mosse registrate. Continuare?')) return
    const grid = parsePlacement(fen)
    const { col, row } = coordsOf(sq)
    grid[row][col] = palette === 'x' || grid[row][col] === palette ? null : palette
    const turn = (fen.split(' ')[1] as 'w' | 'b') ?? 'w'
    onChange({ ...board, startFen: gridToFen(grid, turn), moves: [], ply: 0, notes: {}, variations: undefined })
    resetLines()
  }

  const onDown = (e: React.PointerEvent) => {
    e.preventDefault()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    const p = pt(e)
    const sq = squareAt(p.x, p.y)
    if (e.button === 2 || mode === 'annotate') {
      setDrag({ from: sq, ...p, moved: false, button: 2 })
      return
    }
    if (mode === 'setup') return placePiece(sq)
    if (selected && targets.includes(sq)) {
      tryMove(selected, sq)
      return
    }
    const code = parsePlacement(fen)[coordsOf(sq).row][coordsOf(sq).col]
    if (code && chess && code[0] === chess.turn()) {
      setSelected(sq)
      setDrag({ from: sq, ...p, moved: false, button: 0 })
    } else setSelected(null)
  }
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return
    const p = pt(e)
    setDrag({ ...drag, ...p, moved: drag.moved || Math.hypot(p.x - drag.x, p.y - drag.y) > 4 || squareAt(p.x, p.y) !== drag.from })
  }
  const onUp = (e: React.PointerEvent) => {
    if (!drag) return
    const sq = squareAt(...(Object.values(pt(e)) as [number, number]))
    if (drag.button === 2) {
      if (sq === drag.from) {
        setNote((n) => {
          const i = n.highlights.findIndex((h) => h.square === sq)
          if (i >= 0 && n.highlights[i].color === color) n.highlights.splice(i, 1)
          else if (i >= 0) n.highlights[i].color = color
          else n.highlights.push({ square: sq, color })
          return n
        })
      } else {
        setNote((n) => {
          const i = n.arrows.findIndex((a) => a.from === drag.from && a.to === sq)
          if (i >= 0 && n.arrows[i].color === color) n.arrows.splice(i, 1)
          else if (i >= 0) n.arrows[i].color = color
          else n.arrows.push({ from: drag.from, to: sq, color })
          return n
        })
      }
    } else if (drag.moved && sq !== drag.from) {
      if (!tryMove(drag.from, sq)) setSelected(null)
    }
    setDrag(null)
  }

  // keyboard navigation
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return
      if (e.key === 'ArrowLeft') goto(ply - 1)
      if (e.key === 'ArrowRight') goto(ply + 1)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  const loadPgn = () => {
    try {
      const g = parseGame(pgnText)
      if (!g.line.moves.length) throw new Error('nessuna mossa trovata')
      onChange({ ...board, startFen: g.startFen, moves: g.line.moves, ply: 0, notes: g.line.notes, variations: g.line.variations })
      resetLines()
      setError(g.skipped ? `Lette ${g.line.moves.length} mosse: da ${g.firstError ?? 'una mossa'} in poi il PGN non è leggibile (${g.skipped} mosse ignorate).` : '')
      setPgnText('')
    } catch (e) {
      setError('PGN non valido: ' + (e as Error).message)
    }
  }
  const loadFen = () => {
    const f = fenText.trim()
    const full = f.split(' ').length === 1 ? `${f} w - - 0 1` : f
    try {
      parsePlacement(full)
      onChange({ ...board, startFen: full, moves: [], ply: 0, notes: {}, variations: undefined })
      resetLines()
      setError(isPlayableFen(full) ? '' : 'Posizione visualizzabile ma non giocabile (controlla re e tratto).')
      setFenText('')
    } catch {
      setError('FEN non valido')
    }
  }

  const turn = fen.split(' ')[1]
  return (
    <div className="board-editor" data-fonts={fonts}>
      {sources.length > 0 && (
        <select
          value=""
          onChange={(e) => {
            const src = sources.find((x) => String(x.index) === e.target.value)
            if (src && confirm(`Sostituire questa scacchiera con quella della slide ${src.index + 1}?`)) onChange(structuredClone(src.board))
          }}
        >
          <option value="">Copia scacchiera da un'altra slide…</option>
          {sources.map((x) => (
            <option key={x.index} value={x.index}>
              Slide {x.index + 1} — {x.title.replace(/\*/g, '').slice(0, 40)}
            </option>
          ))}
        </select>
      )}
      <div className="seg">
        {(['move', 'setup', 'annotate'] as Mode[]).map((m) => (
          <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
            {m === 'move' ? 'Muovi' : m === 'setup' ? 'Posiziona' : 'Annota'}
          </button>
        ))}
      </div>

      <canvas
        ref={ref}
        className="board-canvas"
        style={{ width: SIZE, height: SIZE }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onContextMenu={(e) => e.preventDefault()}
      />

      {mode === 'setup' ? (
        <div className="palette">
          {['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'].map((c) => (
            <button key={c} className={palette === c ? 'on' : ''} onClick={() => setPalette(c)}>
              <img src={pieceUrl(brand.pieceSet, c)} alt={c} />
            </button>
          ))}
          <button className={palette === 'x' ? 'on' : ''} onClick={() => setPalette('x')} title="Gomma">
            ✕
          </button>
          <div className="row gap wrap" style={{ width: '100%', marginTop: 6 }}>
            <button
              onClick={() => {
                const parts = board.startFen.split(' ')
                parts[1] = parts[1] === 'w' ? 'b' : 'w'
                onChange({ ...board, startFen: parts.join(' '), moves: [], ply: 0, variations: undefined })
                resetLines()
              }}
            >
              Tratto: {turn === 'w' ? 'Bianco' : 'Nero'}
            </button>
            <button onClick={() => (onChange(emptyBoard('8/8/8/8/8/8/8/8 w - - 0 1')), resetLines())}>Svuota</button>
            <button onClick={() => (onChange({ ...emptyBoard(START_FEN), flipped: board.flipped }), resetLines())}>Iniziale</button>
          </div>
          {!line.playable && <p className="warn">Posizione non giocabile: servono un re per lato e il tratto corretto.</p>}
        </div>
      ) : (
        <div className="row gap wrap">
          {(Object.keys(ARROW_COLORS) as ArrowColor[]).map((c) => (
            <button key={c} className={'swatch ' + (color === c ? 'on' : '')} style={{ background: ARROW_COLORS[c] }} onClick={() => setColor(c)} title="Colore frecce" />
          ))}
          <span className="muted small">{mode === 'annotate' ? 'Trascina = freccia, clic = casa' : 'Tasto destro: frecce e case'}</span>
          {(note.arrows.length > 0 || note.highlights.length > 0) && (
            <button className="link" onClick={() => setNote((n) => ({ ...n, arrows: [], highlights: [] }))}>
              Pulisci
            </button>
          )}
        </div>
      )}

      <div className="row gap nav">
        <button onClick={() => goto(0)}>⏮</button>
        <button onClick={() => goto(ply - 1)}>◀</button>
        <span className="ply">
          {ply}/{line.moves.length}
        </span>
        <button onClick={() => goto(ply + 1)}>▶</button>
        <button onClick={() => goto(line.moves.length)}>⏭</button>
        <span style={{ flex: 1 }} />
        <button onClick={() => onChange({ ...board, flipped: !board.flipped })} title="Gira scacchiera">
          ⇅
        </button>
        <select value={promo} onChange={(e) => setPromo(e.target.value as typeof promo)} title="Promozione">
          <option value="q">={brand.notation === 'it' ? 'D' : 'Q'}</option>
          <option value="r">={brand.notation === 'it' ? 'T' : 'R'}</option>
          <option value="b">={brand.notation === 'it' ? 'A' : 'B'}</option>
          <option value="n">={brand.notation === 'it' ? 'C' : 'N'}</option>
        </select>
      </div>

      {pending && (
        <div className="pending-bar">
          <span>
            <b>{sanLabel(pending, brand.notation)}</b> è diversa dalla mossa {sanLabel(cur.line.moves[ply], brand.notation)}
          </span>
          <button className="primary" onClick={() => commitPending('variation')}>
            Crea variante
          </button>
          <button onClick={() => confirm(`Sostituire le ${cur.line.moves.length - ply} mosse successive?`) && commitPending('replace')}>Sostituisci linea</button>
          <button className="ghost" onClick={() => setPending(null)}>
            Annulla
          </button>
        </div>
      )}

      {inVar && (
        <div className="var-bar">
          <span>
            Stai modificando una {path.length > 1 ? 'sottovariante' : 'variante'}: mostrata nel video <b>prima</b> della mossa principale.
          </span>
          <button onClick={() => gotoLine(path.slice(0, -1), path[path.length - 1].ply)}>↩ Linea principale</button>
          <button
            className="danger"
            onClick={() => {
              if (!confirm('Eliminare questa variante?')) return
              onChange(removeVariation(board, path))
              gotoLine(path.slice(0, -1), path[path.length - 1].ply)
            }}
          >
            Elimina
          </button>
        </div>
      )}

      {board.moves.length > 0 && (
        <div className="movelist">
          <button className={'mv ' + (!inVar && ply === 0 ? 'on' : '')} onClick={() => gotoLine([], 0)}>
            inizio
          </button>
          <MoveTree
            startFen={board.startFen}
            line={board}
            path={[]}
            cursor={{ path: inVar ? path : [], ply }}
            onPick={gotoLine}
            notation={brand.notation}
          />
          {countVariations(board) > 0 && <span className="muted small var-count">{countVariations(board) === 1 ? '1 variante' : `${countVariations(board)} varianti`}</span>}
        </div>
      )}

      {ply > 0 && lastMv && (
        <div className="glyphs">
          <span className="muted small" style={{ marginRight: 4 }}>
            Simbolo {sanLabel(lastMv.san, brand.notation)}:
          </span>
          {GLYPH_IDS.map((g) => (
            <button
              key={g}
              className={'glyph-btn ' + (glyphFor(note, lastMv.san) === g ? 'on' : '')}
              style={{ background: GLYPHS[g].image ? 'transparent' : GLYPHS[g].color }}
              aria-label={GLYPHS[g].label}
              aria-pressed={glyphFor(note, lastMv.san) === g}
              title={GLYPHS[g].label}
              onClick={() => setNote((n) => ({ ...n, glyph: n.glyph === g ? '' : (g as GlyphId) }))}
            >
              {GLYPHS[g].image ? <img src={GLYPHS[g].image} alt={GLYPHS[g].label} /> : GLYPHS[g].sym}
            </button>
          ))}
          <button className={'glyph-btn none ' + (!glyphFor(note, lastMv.san) ? 'on' : '')} title="Nessun simbolo" onClick={() => setNote((n) => ({ ...n, glyph: '' }))}>
            –
          </button>
        </div>
      )}

      <label className="field">
        <span>Risultato su questa posizione · simboli sui due re</span>
        <select value={note.resigned ? `resign-${note.resigned}` : note.winner === undefined ? 'auto' : note.winner} onChange={(e) => {
          const value = e.target.value
          const resigned = value === 'resign-w' ? 'w' : value === 'resign-b' ? 'b' : undefined
          const next: PlyNote = { ...note, resigned, winner: resigned ? (resigned === 'w' ? 'b' : 'w') : value === 'auto' ? undefined : value as 'w' | 'b' | '' }
          const updated = updateLine(board, inVar ? path : [], l => ({ ...l, notes: { ...l.notes, [ply]: next } }))
          if (resigned && !inVar && ply > 0 && onResign) onResign(updated, ply)
          else onChange(updated)
        }}>
          <option value="auto">Automatico allo scacco matto</option>
          <option value="resign-w">Il bianco si arrende · vince il nero</option>
          <option value="resign-b">Il nero si arrende · vince il bianco</option>
          <option value="w">Bianco vincitore · Nero sconfitto</option>
          <option value="b">Nero vincitore · Bianco sconfitto</option>
          <option value="">Nessun simbolo di risultato</option>
        </select>
      </label>

      {onResign && !inVar && <p className="hint">Scegli la resa sulla posizione dove vuoi fermarti: il video finirà qui, con i simboli sui due re. Le mosse successive restano salvate. Puoi cambiare il punto finale nella scheda Slide.</p>}

      <label className="field">
        <span>Commento su questa posizione (mostrato nei video)</span>
        <textarea rows={2} value={note.comment} onChange={(e) => setNote((n) => ({ ...n, comment: e.target.value }))} placeholder="Es. Il cavallo salta in e5 e attacca f7!" />
      </label>

      <label className="check">
        <input type="checkbox" checked={board.showLastMove} onChange={(e) => onChange({ ...board, showLastMove: e.target.checked })} /> Evidenzia ultima mossa
      </label>

      <details className="io">
        <summary>Importa PGN / FEN</summary>
        <textarea rows={4} value={pgnText} onChange={(e) => setPgnText(e.target.value)} placeholder='[Event "..."]&#10;1. e4 e5 2. Nf3 Nc6 ...  (notazione inglese)' />
        <button onClick={loadPgn} disabled={!pgnText.trim()}>
          Carica PGN
        </button>
        <input value={fenText} onChange={(e) => setFenText(e.target.value)} placeholder="FEN, es. r1bqkbnr/pppp1ppp/2n5/..." />
        <button onClick={loadFen} disabled={!fenText.trim()}>
          Imposta FEN
        </button>
        {error && <p className="warn">{error}</p>}
        <div className="row gap wrap">
          <button onClick={() => navigator.clipboard.writeText(fen)}>Copia FEN</button>
          {line.playable && line.moves.length > 0 && <button onClick={() => navigator.clipboard.writeText(linePgn(board.startFen, board.moves))}>Copia PGN</button>}

        </div>
      </details>
    </div>
  )
}

function GlyphMark({ note, san }: { note?: PlyNote; san: string }) {
  const g = glyphFor(note, san)
  if (!g || g === 'mate') return null
  return (
    <span className="g" style={{ color: GLYPHS[g].color }}>
      {GLYPHS[g].image ? <img src={GLYPHS[g].image} alt={GLYPHS[g].label} /> : GLYPHS[g].sym}
    </span>
  )
}

function MoveTree({
  startFen,
  line,
  path,
  cursor,
  onPick,
  notation,
}: {
  startFen: string
  line: LineData
  path: LinePath
  cursor: { path: LinePath; ply: number }
  onPick: (path: LinePath, ply: number) => void
  notation: 'it' | 'en'
}) {
  const computed = computeLine(startFen, line.moves)
  const parts = startFen.split(' ')
  const whiteStarts = parts[1] !== 'b'
  const full = Number(parts[5] ?? 1) || 1
  const here = samePath(path, cursor.path)
  const out: React.ReactNode[] = []
  computed.moves.forEach((m, k) => {
    const idx = k + (whiteStarts ? 0 : 1)
    const num = full + Math.floor(idx / 2)
    const white = idx % 2 === 0
    if (white) out.push(<span key={'n' + k} className="num">{num}.</span>)
    else if (k === 0) out.push(<span key={'n' + k} className="num">{num}…</span>)
    out.push(
      <button key={'m' + k} className={'mv ' + (here && cursor.ply === k + 1 ? 'on' : '') + (line.notes[k + 1]?.comment ? ' has' : '')} onClick={() => onPick(path, k + 1)}>
        {sanLabel(m.san, notation)}
        <GlyphMark note={line.notes[k + 1]} san={m.san} />
      </button>,
    )
    ;(line.variations?.[k] ?? []).forEach((v, vi) => {
      out.push(
        <span key={'v' + k + '-' + vi} className={'var depth' + Math.min(path.length + 1, 3)}>
          (
          <MoveTree startFen={computed.fens[k]} line={v} path={[...path, { ply: k, vi }]} cursor={cursor} onPick={onPick} notation={notation} />)
        </span>,
      )
      // after a variation, repeat the move number for the next black move
      if (white && k + 1 < computed.moves.length) out.push(<span key={'r' + k + '-' + vi} className="num">{num}…</span>)
    })
  })
  return <>{out}</>
}
