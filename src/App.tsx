import { useState } from 'react'
import { useStore } from './store'
import { Library } from './components/Library'
import { PostEditor } from './components/PostEditor'
import { BrandSettings } from './components/BrandSettings'
import { PlayersPage } from './components/PlayersPage'
import { RubricaDialog } from './components/RubricaDialog'
import { useFontsReady } from './assets'
import { uid } from './defaults'
import type { Rubrica } from './types'
import { WS } from './workspace'

export default function App() {
  const { view, setView, rubriche, posts, brand } = useStore()
  const [newRub, setNewRub] = useState<Rubrica | null>(null)
  useFontsReady()

  const activeRub = view.kind === 'library' ? view.rubricaId : view.kind === 'post' ? posts.find((p) => p.id === view.postId)?.rubricaId : undefined

  return (
    <div className="app">
      <nav className="sidebar">
        <div className="logo">
          {WS.news ? <img src={brand.logo || "/graphics/aitalia-news-logo.png"} alt={WS.name} /> : WS.images ? <img src="/graphics/emblem.webp" alt={WS.name} /> : <span className="logo-initial">{WS.name[0]}</span>}
          <div>
            <b>{WS.name} Studio</b>
            <small>{brand.handle}</small>
          </div>
        </div>
        <a className="nav-item pages" href="/Home">
          ← Cambia pagina
        </a>
        <button className={'nav-item ' + (view.kind === 'library' && !view.rubricaId ? 'on' : '')} onClick={() => setView({ kind: 'library', rubricaId: null })}>
          <span className="dot" style={{ background: '#888' }} />
          Tutti i post <span className="count">{posts.length}</span>
        </button>
        <div className="nav-label">Rubriche</div>
        {rubriche.map((r) => (
          <button
            key={r.id}
            className={'nav-item ' + (activeRub === r.id && view.kind !== 'brand' && view.kind !== 'players' ? 'on' : '')}
            onClick={() => setView({ kind: 'library', rubricaId: r.id })}
            style={{ ['--acc' as string]: r.color }}
          >
            <span className="emoji">{r.emoji}</span>
            {r.name}
            <span className="count">{posts.filter((p) => p.rubricaId === r.id).length}</span>
          </button>
        ))}
        <button
          className="nav-item add"
          onClick={() => setNewRub({ id: uid(), name: '', emoji: WS.chess ? '♞' : '📰', color: '#e0a84b', description: '', hashtags: WS.hashtags, defaultFormat: 'post' })}
        >
          + Nuova rubrica
        </button>
        <span style={{ flex: 1 }} />
        {WS.chess && (
          <button className={'nav-item ' + (view.kind === 'players' ? 'on' : '')} onClick={() => setView({ kind: 'players' })}>
            ♟ Giocatori
          </button>
        )}
        <button className={'nav-item ' + (view.kind === 'brand' ? 'on' : '')} onClick={() => setView({ kind: 'brand' })}>
          {WS.chess ? '🎨 Stile e scacchiera' : '🎨 Stile'}
        </button>
      </nav>
      <div className="main">
        {view.kind === 'library' && <Library rubricaId={view.rubricaId} />}
        {view.kind === 'post' && <PostEditor key={view.postId} postId={view.postId} />}
        {view.kind === 'brand' && <BrandSettings />}
        {view.kind === 'players' && <PlayersPage />}
      </div>
      {newRub && <RubricaDialog rubrica={newRub} onClose={() => setNewRub(null)} />}
    </div>
  )
}
