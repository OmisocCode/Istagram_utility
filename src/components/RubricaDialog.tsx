import { useState } from 'react'
import type { Format, Rubrica } from '../types'
import { FORMATS } from '../types'
import { useStore } from '../store'
import { WS } from '../workspace'

export function RubricaDialog({ rubrica, onClose }: { rubrica: Rubrica; onClose: () => void }) {
  const { upsertRubrica, deleteRubrica, rubriche, posts, setView } = useStore()
  const [r, setR] = useState<Rubrica>(rubrica)
  const exists = rubriche.some((x) => x.id === rubrica.id)
  const count = posts.filter((p) => p.rubricaId === rubrica.id).length
  const set = (patch: Partial<Rubrica>) => setR({ ...r, ...patch })

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{exists ? 'Modifica rubrica' : 'Nuova rubrica'}</h2>
        <div className="row gap">
          <label className="field" style={{ width: 80 }}>
            <span>Emoji</span>
            <input value={r.emoji} onChange={(e) => set({ emoji: e.target.value })} />
          </label>
          <label className="field" style={{ flex: 1 }}>
            <span>Nome</span>
            <input value={r.name} onChange={(e) => set({ name: e.target.value })} autoFocus />
          </label>
          <label className="field" style={{ width: 80 }}>
            <span>Colore</span>
            <input type="color" value={r.color} onChange={(e) => set({ color: e.target.value })} />
          </label>
        </div>
        <label className="field">
          <span>Descrizione</span>
          <input value={r.description} onChange={(e) => set({ description: e.target.value })} />
        </label>
        <label className="field">
          <span>Hashtag predefiniti</span>
          <textarea rows={2} value={r.hashtags} onChange={(e) => set({ hashtags: e.target.value })} />
        </label>
        <label className="field">
          <span>Formato predefinito</span>
          <select value={r.defaultFormat} onChange={(e) => set({ defaultFormat: e.target.value as Format })}>
            {(Object.keys(FORMATS) as Format[]).map((f) => (
              <option key={f} value={f}>
                {FORMATS[f].label}
              </option>
            ))}
          </select>
        </label>
        {WS.chess && (
          <label className="field">
            <span>Modello per i nuovi post</span>
            <select value={r.template ?? 'standard'} onChange={(e) => set({ template: e.target.value as Rubrica['template'] })}>
              <option value="standard">Standard (copertina, scacchiera, chiusura)</option>
              <option value="chessolve">chesSolve (quiz, temi, spoiler, soluzione video, saluti)</option>
              <option value="chesstrategy">chesStrategy (sfidanti, partita video, curiosità, chiusura)</option>
              <option value="chessmatch">chessMatch (come chesStrategy, con «Match N» e i giocatori nel video)</option>
            </select>
          </label>
        )}
        <div className="row gap">
          {exists && (
            <button
              className="danger"
              onClick={() => {
                if (!confirm(count ? `Eliminare la rubrica e i suoi ${count} post?` : 'Eliminare la rubrica?')) return
                deleteRubrica(r.id)
                setView({ kind: 'library', rubricaId: null })
                onClose()
              }}
            >
              Elimina
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button className="ghost" onClick={onClose}>
            Annulla
          </button>
          <button
            className="primary"
            disabled={!r.name.trim()}
            onClick={() => {
              upsertRubrica(r)
              setView({ kind: 'library', rubricaId: r.id })
              onClose()
            }}
          >
            Salva
          </button>
        </div>
      </div>
    </div>
  )
}
