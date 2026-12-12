import { useState } from 'react'
import type { Post, Rubrica } from '../types'
import { useStore } from '../store'
import { SlideCanvas } from './SlideCanvas'
import { moveNumberLabel } from '../chess/game'
import { sanLabel } from '../render/slide'
import {
  DIFFICULTIES,
  SEARCH_THEMES,
  THEMES_IT,
  fetchNextPuzzle,
  fetchPuzzle,
  fromCsvRow,
  parsePasted,
  puzzleToPost,
  puzzleUrl,
  themesIt,
  type Puzzle,
} from '../chess/lichess'

const MAX = 7

interface Candidate {
  puzzle: Puzzle
  post: Post
  dup: string | null // why it is a duplicate
  selected: boolean
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Quick import of Lichess puzzles as chesSolve posts: search or paste, preview (max 7), skip what was already imported. */
export function TacticsImport({ rubrica, onClose }: { rubrica: Rubrica; onClose: () => void }) {
  const { posts, importedPuzzles, importPosts, setView, brand } = useStore()
  const [mode, setMode] = useState<'lichess' | 'paste'>('lichess')
  const [theme, setTheme] = useState('mateIn2')
  const [difficulty, setDifficulty] = useState('easier')
  const [count, setCount] = useState(5)
  const [minPlays, setMinPlays] = useState(300)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [items, setItems] = useState<Candidate[]>([])

  const dupReason = (id: string, taken: Set<string>) => {
    const old = importedPuzzles[id]
    if (old) return `Già importata il ${new Date(old.at).toLocaleDateString('it-IT')} (${old.name})`
    const p = posts.find((x) => x.source?.kind === 'lichess-puzzle' && x.source.id === id)
    if (p) return `Già presente: ${p.name}`
    if (taken.has(id)) return 'Doppione in questo import'
    return null
  }

  const candidate = (puzzle: Puzzle, taken: Set<string>): Candidate => {
    const dup = dupReason(puzzle.id, taken)
    taken.add(puzzle.id)
    return { puzzle, post: puzzleToPost(rubrica, puzzle), dup, selected: !dup }
  }

  const search = async () => {
    setError('')
    setNote('')
    setItems([])
    const found: Candidate[] = []
    const taken = new Set<string>()
    let dups = 0
    let unpopular = 0
    try {
      for (let attempt = 0; attempt < count * 4 && found.length < count; attempt++) {
        setBusy(`Cerco su Lichess… ${found.length}/${count}`)
        const p = await fetchNextPuzzle(theme, difficulty)
        if (taken.has(p.id) || dupReason(p.id, new Set())) {
          dups++
          taken.add(p.id)
        } else if ((p.plays ?? 0) < minPlays) {
          unpopular++
          taken.add(p.id)
        } else {
          found.push(candidate(p, taken))
          setItems([...found])
        }
        await wait(250)
      }
      const skipped = [dups && `${dups} già importate o ripetute`, unpopular && `${unpopular} poco giocate`].filter(Boolean).join(', ')
      setNote(`${found.length} tattiche trovate${skipped ? ` · scartate: ${skipped}` : ''}.`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const loadPasted = async () => {
    setError('')
    setNote('')
    const { ids, rows } = parsePasted(text)
    const seen = new Set<string>()
    const all = [...rows.map((r) => ({ row: r, key: r.split(',')[0] })), ...ids.map((id) => ({ id, key: id }))].filter((x) => !seen.has(x.key) && !!seen.add(x.key))
    const repeated = rows.length + ids.length - all.length
    if (!all.length) return setError('Non ho trovato né righe CSV del database Lichess né link/ID di puzzle.')
    const list = all.slice(0, MAX)
    const out: Candidate[] = []
    const taken = new Set<string>()
    let bad = 0
    try {
      for (const [i, it] of list.entries()) {
        setBusy(`Leggo ${i + 1}/${list.length}…`)
        let p: Puzzle | null = null
        try {
          p = 'row' in it ? fromCsvRow(it.row) : await fetchPuzzle(it.id)
        } catch {
          p = null
        }
        if (!p) bad++
        else out.push(candidate(p, taken))
        setItems([...out])
      }
      setNote(
        [
          all.length > MAX && `Massimo ${MAX} per volta: ho preso le prime ${MAX} su ${all.length}.`,
          repeated && `${repeated} ${repeated === 1 ? 'doppione ignorato' : 'doppioni ignorati'}.`,
          bad && `${bad} righe non valide ignorate.`,
        ]
          .filter(Boolean)
          .join(' '),
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const chosen = items.filter((c) => c.selected && !c.dup)
  const doImport = () => {
    importPosts(chosen.map((c) => c.post))
    setView({ kind: 'library', rubricaId: rubrica.id })
    onClose()
  }

  return (
    <div className="modal-bg" onClick={() => !busy && onClose()}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>🧩 Importa tattiche da Lichess</h2>
        <p className="muted small" style={{ margin: 0 }}>
          Ogni tattica diventa un reel chesSolve: posizione, ELO arrotondato, voce, countdown con meteoriti e soluzione animata. Massimo {MAX} per volta; quelle già importate vengono
          riconosciute e scartate. Fonte: Lichess puzzle database (CC0), citata nella caption.
        </p>

        <div className="seg" style={{ maxWidth: 420 }}>
          <button className={mode === 'lichess' ? 'on' : ''} onClick={() => setMode('lichess')}>
            Cerca su Lichess
          </button>
          <button className={mode === 'paste' ? 'on' : ''} onClick={() => setMode('paste')}>
            Incolla link / CSV
          </button>
        </div>

        {mode === 'lichess' ? (
          <div className="row gap wrap import-filters">
            <label className="field">
              <span>Tema</span>
              <select value={theme} onChange={(e) => setTheme(e.target.value)}>
                {SEARCH_THEMES.map((t) => (
                  <option key={t} value={t}>
                    {t === '' ? 'Misto' : t === 'endgame' ? 'Finale' : THEMES_IT[t]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Difficoltà</span>
              <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                {Object.entries(DIFFICULTIES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Quante (max {MAX})</span>
              <input type="number" min={1} max={MAX} value={count} onChange={(e) => setCount(Math.max(1, Math.min(MAX, Number(e.target.value) || 1)))} />
            </label>
            <label className="field">
              <span>Giocate almeno</span>
              <input type="number" min={0} step={100} value={minPlays} onChange={(e) => setMinPlays(Math.max(0, Number(e.target.value) || 0))} />
            </label>
            <button className="primary" disabled={!!busy} onClick={search}>
              Cerca
            </button>
          </div>
        ) : (
          <div className="stack">
            <textarea
              rows={4}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={'Un elemento per riga:\nhttps://lichess.org/training/ZbAl7\nZbAl7\noppure righe del CSV del database: 00sHx,q3k1nr/1pp1nQpp/3p4/1P2p3/4P3/B1PP1b2/B5PP/5K2 b k - 0 17,e8d7 a2e6 d7d8 f7f8,...'}
            />
            <button className="primary" disabled={!!busy || !text.trim()} onClick={loadPasted}>
              Mostra anteprima
            </button>
          </div>
        )}

        {busy && <p className="busy">{busy}</p>}
        {error && <p className="warn">{error}</p>}
        {note && <p className="muted small">{note}</p>}

        {items.length > 0 && (
          <div className="puzzle-grid">
            {items.map((c, i) => {
              const sol = c.puzzle.moves
                .slice(1)
                .map((san, k) => moveNumberLabel(c.puzzle.startFen, k + 2, sanLabel(san, brand.notation)))
                .join('  ')
              return (
                <div key={c.puzzle.id} className={'puzzle-card ' + (c.dup ? 'dup' : c.selected ? 'on' : '')}>
                  <SlideCanvas post={c.post} index={0} width={176} />
                  <div className="puzzle-info">
                    <label className="check">
                      <input
                        type="checkbox"
                        disabled={!!c.dup}
                        checked={c.selected && !c.dup}
                        onChange={(e) => setItems(items.map((x, k) => (k === i ? { ...x, selected: e.target.checked } : x)))}
                      />
                      <b>#{c.puzzle.id}</b>
                    </label>
                    <span className="muted small">
                      {c.puzzle.rating && `Rating ${c.puzzle.rating}`}
                      {c.puzzle.plays ? ` · ${c.puzzle.plays.toLocaleString('it-IT')} giocate` : ''}
                    </span>
                    <div className="chips">
                      {themesIt(c.puzzle)
                        .slice(0, 4)
                        .map((t) => (
                          <span key={t} className="tchip">
                            {t}
                          </span>
                        ))}
                    </div>
                    <details>
                      <summary className="small">Soluzione</summary>
                      <code className="small">{sol}</code>
                    </details>
                    {c.dup && <span className="warn">{c.dup}</span>}
                    <a className="small" href={puzzleUrl(c.puzzle.id)} target="_blank" rel="noreferrer">
                      Apri su Lichess ↗
                    </a>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        <div className="row gap">
          <span style={{ flex: 1 }} />
          <button className="ghost" disabled={!!busy} onClick={onClose}>
            Chiudi
          </button>
          <button className="primary" disabled={!!busy || !chosen.length} onClick={doImport}>
            Importa {chosen.length || ''} {chosen.length === 1 ? 'tattica' : 'tattiche'}
          </button>
        </div>
      </div>
    </div>
  )
}
