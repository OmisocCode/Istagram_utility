import { useEffect, useState } from 'react'
import { deletePlayer, fileToDataUrl, imageUrl, loadPlayers, savePlayer, usePlayers, type Player, type Variant } from '../portraits'

/** Censimento giocatori: the medallions made by hand, chosen as White/Black in the "Sfidanti" cover. */
export function PlayersPage() {
  const { players, error } = usePlayers()
  const [editing, setEditing] = useState<Player | 'new' | null>(null)
  useEffect(() => void loadPlayers(), [])
  return (
    <div className="library" style={{ ['--acc' as string]: '#e0a84b' }}>
      <header className="lib-head" style={{ ['--acc' as string]: '#e0a84b' }}>
        <div>
          <h1>♟ Giocatori</h1>
          <p className="hint">
            I medaglioni che crei tu: uno con la cornice bianca (quando il giocatore ha il Bianco) e uno con la cornice nera. Nella slide «Sfidanti» li scegli come Bianco e Nero.
            Sono salvati nella cartella <code>giocatori/</code> del progetto.
          </p>
        </div>
        <button className="primary" onClick={() => setEditing('new')}>+ Nuovo giocatore</button>
      </header>
      {error && <p className="hint" style={{ color: '#e07070' }}>{error}</p>}
      {editing && <PlayerForm player={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {players && !players.length && !editing && <p className="hint">Nessun giocatore ancora: aggiungi il primo con «+ Nuovo giocatore».</p>}
      <div className="players-grid">
        {players?.map((p) => (
          <button key={p.id} className="player-card" onClick={() => setEditing(p)} title="Modifica">
            <div className="player-imgs">
              {(['bianco', 'nero'] as Variant[]).map((v) => (imageUrl(p, v) ? <img key={v} src={imageUrl(p, v)!} alt={v} /> : <span key={v} className={`player-empty ${v}`}>{v === 'bianco' ? '♔' : '♚'}</span>))}
            </div>
            <b>{p.nome}</b>
            <small>{p.info || '—'}</small>
          </button>
        ))}
      </div>
    </div>
  )
}

function PlayerForm({ player, onClose }: { player: Player | null; onClose: () => void }) {
  const [nome, setNome] = useState(player?.nome ?? '')
  const [info, setInfo] = useState(player?.info ?? '')
  const [imgs, setImgs] = useState<Partial<Record<Variant, string | null>>>({}) // dataURL = new, null = remove
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const preview = (v: Variant) => (imgs[v] !== undefined ? imgs[v] : player && imageUrl(player, v))
  const save = async () => {
    setBusy(true)
    setErr('')
    try {
      await savePlayer(player?.id ?? null, { nome, info, ...imgs })
      onClose()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <fieldset className="player-form">
      <legend>{player ? `Modifica ${player.nome}` : 'Nuovo giocatore'}</legend>
      <div className="row gap">
        <label className="field" style={{ flex: 2 }}>
          <span>Nome (come lo vuoi in copertina)</span>
          <input value={nome} placeholder="Magnus Carlsen" onChange={(e) => setNome(e.target.value)} autoFocus />
        </label>
        <label className="field" style={{ flex: 1 }}>
          <span>Titolo / Elo</span>
          <input value={info} placeholder="GM · 2830" onChange={(e) => setInfo(e.target.value)} />
        </label>
      </div>
      <div className="row gap">
        {(['bianco', 'nero'] as Variant[]).map((v) => (
          <div key={v} className="player-slot">
            {preview(v) ? <img src={preview(v)!} alt="" /> : <span className={`player-empty ${v}`}>{v === 'bianco' ? '♔' : '♚'}</span>}
            <small>Cornice {v === 'bianco' ? 'bianca' : 'nera'}</small>
            <label className="link" style={{ cursor: 'pointer' }}>
              {preview(v) ? 'Sostituisci' : 'Carica'}
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={async (e) => e.target.files?.[0] && setImgs({ ...imgs, [v]: await fileToDataUrl(e.target.files[0]) })} />
            </label>
            {preview(v) && <button className="link" onClick={() => setImgs({ ...imgs, [v]: null })}>Togli</button>}
          </div>
        ))}
      </div>
      {err && <p className="hint" style={{ color: '#e07070' }}>{err}</p>}
      <div className="row gap">
        <button className="primary" disabled={busy || !nome.trim()} onClick={save}>{busy ? 'Salvo…' : 'Salva'}</button>
        <button onClick={onClose}>Annulla</button>
        <span style={{ flex: 1 }} />
        {player && (
          <button className="link" style={{ color: '#e07070' }} onClick={async () => confirm(`Eliminare ${player.nome} dal censimento?`) && (await deletePlayer(player.id), onClose())}>
            Elimina
          </button>
        )}
      </div>
    </fieldset>
  )
}
