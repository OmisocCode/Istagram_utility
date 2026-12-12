import { useState } from 'react'
import type { Format, PostStatus, Rubrica } from '../types'
import { FORMATS, STATUSES, isGameTemplate } from '../types'
import { useStore } from '../store'
import { SlideCanvas } from './SlideCanvas'
import { RubricaDialog } from './RubricaDialog'
import { GameImportDialog } from './GameImport'
import { TacticsImport } from './TacticsImport'
import { BotBadge } from './BotBadge'
import { removeFromBot } from '../botSync'
import { generateFacts } from '../curiosities'
import { WS } from '../workspace'
import { EditionPanel } from './EditionPanel'

export function Library({ rubricaId }: { rubricaId: string | null }) {
  const { posts, rubriche, createPost, addPost, duplicatePost, deletePost, setView } = useStore()
  const [gameImport, setGameImport] = useState(false)
  const [tactics, setTactics] = useState(false)
  const [status, setStatus] = useState<PostStatus | 'all'>('all')
  const [editing, setEditing] = useState<Rubrica | null>(null)
  const [grid, setGrid] = useState(false)
  const rubrica = rubriche.find((r) => r.id === rubricaId) ?? null
  const solveRubrica = (rubrica?.template === 'chessolve' ? rubrica : null) ?? (!rubrica ? rubriche.find((r) => r.template === 'chessolve') : null)

  let list = posts.filter((p) => (!rubricaId || p.rubricaId === rubricaId) && (status === 'all' || p.status === status))
  list = [...list].sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.updatedAt - a.updatedAt)

  const create = (f?: Format) => rubriche.length > 0 && createPost(rubricaId ?? rubriche[0].id, f)

  return (
    <div className="library">
      <header className="lib-head" style={{ ['--acc' as string]: rubrica?.color ?? '#e0a84b' }}>
        <div>
          <h1>
            {rubrica ? (
              <>
                <span className="emoji">{rubrica.emoji}</span> {rubrica.name}
              </>
            ) : (
              'Tutti i post'
            )}
          </h1>
          <p className="muted">{rubrica ? rubrica.description : `${posts.length} post in ${rubriche.length} rubriche`}</p>
        </div>
        <span style={{ flex: 1 }} />
        {rubrica && (
          <button className="ghost" onClick={() => setEditing(rubrica)}>
            Modifica rubrica
          </button>
        )}
        <div className="new-post">
          {WS.chess && solveRubrica && (
            <button className="primary" onClick={() => setTactics(true)} title="Cerca su Lichess o incolla link/CSV, con anteprima">
              🧩 Importa tattiche
            </button>
          )}
          {WS.chess && (
            <button onClick={() => setGameImport(true)} title="Incolla un PGN e ottieni subito il video animato">
              ⚡ Video da partita
            </button>
          )}
          {(Object.keys(FORMATS) as Format[]).map((f) => (
            <button
              key={f}
              className={f === (rubrica?.defaultFormat ?? 'post') ? 'primary' : ''}
              disabled={!rubriche.length}
              onClick={() => create(f)}
              title={rubriche.length ? FORMATS[f].hint : 'Crea prima una rubrica'}
            >
              + {FORMATS[f].label}
            </button>
          ))}
        </div>
      </header>

      {WS.news && <EditionPanel />}

      <div className="filters">
        {(['all', ...Object.keys(STATUSES)] as (PostStatus | 'all')[]).map((s) => (
          <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>
            {s === 'all' ? 'Tutti' : STATUSES[s].label}
            <span className="count">{posts.filter((p) => (!rubricaId || p.rubricaId === rubricaId) && (s === 'all' || p.status === s)).length}</span>
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <label className="check">
          <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> Anteprima griglia profilo
        </label>
      </div>

      {list.length === 0 ? (
        <div className="empty">
          {rubriche.length ? (
            <>
              <p>Nessun post qui. Crea il primo!</p>
              <button className="primary" onClick={() => create()}>
                + Nuovo post
              </button>
            </>
          ) : (
            <p>Nessuna rubrica ancora: crea la prima con «+ Nuova rubrica» nella barra a sinistra.</p>
          )}
        </div>
      ) : grid ? (
        <div className="ig-grid">
          {list.map((p) => (
            <div key={p.id} className="ig-cell" onClick={() => setView({ kind: 'post', postId: p.id })}>
              <SlideCanvas post={p} index={0} width={240} />
              {p.slides.length > 1 && !FORMATS[p.format].video && <span className="ig-badge">❐</span>}
              {FORMATS[p.format].video && <span className="ig-badge">▶</span>}
            </div>
          ))}
        </div>
      ) : (
        <div className="cards">
          {list.map((p) => {
            const r = rubriche.find((x) => x.id === p.rubricaId)
            return (
              <div key={p.id} className="card" onClick={() => setView({ kind: 'post', postId: p.id })}>
                <div className="card-thumb">
                  <SlideCanvas post={p} index={0} width={200} />
                </div>
                <div className="card-info">
                  <b>{p.name}</b>
                  <div className="row gap small">
                    <span className="chip" style={{ background: STATUSES[p.status].color }}>
                      {STATUSES[p.status].label}
                    </span>
                    <BotBadge post={p} compact />
                    <span className="muted">{FORMATS[p.format].label}</span>
                    {p.slides.length > 1 && <span className="muted">· {p.slides.length} slide</span>}
                  </div>
                  <div className="row gap small muted">
                    {!rubricaId && r && (
                      <span>
                        {r.emoji} {r.name}
                      </span>
                    )}
                    {p.date && <span>📅 {new Date(p.date).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}</span>}
                  </div>
                  <div className="card-actions" onClick={(e) => e.stopPropagation()}>
                    <button className="link" onClick={() => duplicatePost(p.id)}>
                      Duplica
                    </button>
                    <button className="link danger" onClick={() => confirm(`Eliminare "${p.name}"?`) && (deletePost(p.id), p.status === 'pronto' && removeFromBot(p.id))}>
                      Elimina
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
      {tactics && solveRubrica && <TacticsImport rubrica={solveRubrica} onClose={() => setTactics(false)} />}
      {gameImport && (
        <GameImportDialog
          rubrica={isGameTemplate(rubrica?.template) ? rubrica! : rubriche.find((r) => r.template === 'chesstrategy') ?? rubrica ?? rubriche[0]}
          onClose={() => setGameImport(false)}
          onCreate={(p) => {
            addPost(p)
            // chesStrategy: fill the "Lo sapevi?" slide with CURIOSITY right away
            if (p.slides.some((s) => s.layout === 'facts')) generateFacts(p.id)
            setGameImport(false)
          }}
        />
      )}
      {editing && <RubricaDialog rubrica={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
