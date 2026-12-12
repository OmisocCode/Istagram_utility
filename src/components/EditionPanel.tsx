import { useEffect, useState } from 'react'
import { importEditions, prepareEdition, resumeEdition, useNewsroom } from '../newsroom'
import { useStore } from '../store'

/** AItalia News: "Prepara edizione" button and live progress of the giornalisti newsroom. */
export function EditionPanel() {
  const { job, message, postId } = useNewsroom()
  const setView = useStore((s) => s.setView)
  const [now, setNow] = useState(Date.now())
  const running = job?.status === 'running'
  useEffect(() => {
    resumeEdition()
    importEditions()
  }, [])
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [running])
  const elapsed = running && job?.startedAt ? Math.max(0, Math.round((now - job.startedAt) / 1000)) : 0
  return (
    <section className="edition-panel">
      <div className="row gap wrap">
        <button className="primary" disabled={running} onClick={() => prepareEdition()} title="La redazione «giornalisti» legge le testate di sinistra, centro e destra e prepara il post a cinque slide, con apertura e chiusura">
          {running ? `Redazione al lavoro… ${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}` : '🗞️ Prepara edizione di oggi'}
        </button>
        {!running && job?.status === 'done' && (
          <button className="ghost" onClick={() => prepareEdition(true)} title="Rifà tutta la ricerca (alcuni minuti, nuovo costo)">
            Rifai da capo
          </button>
        )}
        {!running && postId && (
          <button className="ghost" onClick={() => setView({ kind: 'post', postId })}>
            Apri il post
          </button>
        )}
      </div>
      {running && (
        <ul className="edition-progress">
          {job!.progress.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}
      {running && <p className="hint">Di solito servono 3–6 minuti. Puoi continuare a lavorare: il post comparirà da solo.</p>}
      {message && <p className={message.startsWith('Errore') ? 'warn' : 'hint'}>{message}</p>}
    </section>
  )
}
