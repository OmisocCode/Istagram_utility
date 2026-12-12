import { WS } from '../workspace'
import { useMemo, useRef } from 'react'
import type { Brand, Post } from '../types'
import { useStore } from '../store'
import { BOARD_THEMES, FONTS, PIECE_SETS, defaultBrand, newPost } from '../defaults'
import { pieceUrl } from '../chess/pieces'
import { SlideCanvas } from './SlideCanvas'
import { download } from '../export/exporters'

export function BrandSettings() {
  const { brand, setBrand, rubriche, posts, importedPuzzles, importData } = useStore()
  const fileRef = useRef<HTMLInputElement>(null)

  const sample: Post = useMemo(() => {
    const p = newPost(rubriche[0] ?? { id: 'x', name: 'Aperture', emoji: '♟️', color: '#e0a84b', description: '', hashtags: '', defaultFormat: 'post' }, 'post')
    p.slides[0].title = 'La *Partita Italiana*'
    p.slides[0].subtitle = 'Tre idee per giocarla da subito'
    const b = p.slides[1]
    b.title = 'Il punto debole: *f7*'
    b.body = 'Alfiere e cavallo puntano subito sulla casa più fragile del nero.'
    b.board.moves = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']
    b.board.ply = 5
    b.board.notes = { 5: { arrows: [{ from: 'c4', to: 'f7', color: 'red' }, { from: 'f3', to: 'g5', color: 'green' }], highlights: [{ square: 'f7', color: 'red' }], comment: '' } }
    return p
  }, [rubriche])

  const set = (patch: Partial<Brand>) => setBrand(patch)
  const onLogo = (f?: File) => {
    if (!f) return
    const reader = new FileReader()
    reader.onload = () => set({ logo: String(reader.result) })
    reader.readAsDataURL(f)
  }

  const exportBackup = () => {
    const data = JSON.stringify({ app: 'scacchi-studio', version: 1, brand, rubriche, posts, importedPuzzles }, null, 1)
    download(new Blob([data], { type: 'application/json' }), `scacchi-studio-backup-${new Date().toISOString().slice(0, 10)}.json`)
  }
  const importBackup = async (f?: File) => {
    if (!f) return
    try {
      const data = JSON.parse(await f.text())
      if (!data.rubriche || !data.posts) throw new Error('File non riconosciuto')
      if (!confirm(`Importare ${data.posts.length} post e ${data.rubriche.length} rubriche? I dati attuali verranno sostituiti.`)) return
      importData(data)
    } catch (e) {
      alert('Import fallito: ' + (e as Error).message)
    }
  }

  return (
    <div className="brand">
      <div className="brand-form">
        <h1>Stile della pagina</h1>
        <p className="muted">Queste impostazioni valgono per tutti i post. I colori di ogni rubrica si modificano dalla rubrica stessa.</p>

        {WS.chess && (
        <fieldset>
          <legend>Identità ChesSpace</legend>
          <p className="muted">Pezzi originali, case lunari e stellari, avorio e blu notte.</p>
          <button className="primary" onClick={() => set({ ...defaultBrand(), handle: brand.handle === '@la_tua_pagina' ? '@chesspace' : brand.handle, name: 'ChesSpace' })}>Applica lo stile ChesSpace</button>
        </fieldset>
        )}

        <fieldset>
          <legend>Identità</legend>
          <div className="row gap">
            <label className="field" style={{ flex: 1 }}>
              <span>Handle Instagram</span>
              <input value={brand.handle} onChange={(e) => set({ handle: e.target.value })} />
            </label>
            <label className="field" style={{ flex: 1 }}>
              <span>Nome pagina</span>
              <input value={brand.name} onChange={(e) => set({ name: e.target.value })} />
            </label>
          </div>
          <div className="row gap">
            <label className="field">
              <span>Logo</span>
              <input type="file" accept="image/*" onChange={(e) => onLogo(e.target.files?.[0])} />
            </label>
            {brand.logo && (
              <>
                <img src={brand.logo} className="logo-prev" alt="logo" />
                <button className="link" onClick={() => set({ logo: undefined })}>
                  Rimuovi
                </button>
              </>
            )}
          </div>
          <label className="check">
            <input type="checkbox" checked={brand.footer} onChange={(e) => set({ footer: e.target.checked })} /> Mostra handle in basso
          </label>
        </fieldset>

        <fieldset>
          <legend>Colori e font</legend>
          <div className="row gap wrap">
            {(
              [
                ['bg', 'Sfondo'],
                ['bg2', 'Sfondo 2'],
                ['fg', 'Testo'],
                ['muted', 'Testo secondario'],
              ] as const
            ).map(([k, l]) => (
              <label key={k} className="field color">
                <span>{l}</span>
                <input type="color" value={brand[k]} onChange={(e) => set({ [k]: e.target.value })} />
              </label>
            ))}
          </div>
          <div className="row gap">
            <label className="field" style={{ flex: 1 }}>
              <span>Font titoli</span>
              <select value={brand.fontTitle} onChange={(e) => set({ fontTitle: e.target.value })} style={{ fontFamily: brand.fontTitle }}>
                {FONTS.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
            <label className="field" style={{ flex: 1 }}>
              <span>Font testo</span>
              <select value={brand.fontBody} onChange={(e) => set({ fontBody: e.target.value })}>
                {FONTS.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
          </div>
        </fieldset>

        {WS.chess && (
        <fieldset>
          <legend>Scacchiera</legend>
          <div className="themes">
            {Object.entries(BOARD_THEMES).map(([name, t]) => (
              <button
                key={name}
                className={brand.boardTheme.light === t.light && brand.boardTheme.dark === t.dark && brand.boardTheme.texture === t.texture ? 'on' : ''}
                onClick={() => set({ boardTheme: { ...t } })}
                title={name}
              >
                <span className={t.texture ? "mini-board cosmic-board" : "mini-board"} style={{ ['--l' as string]: t.light, ['--d' as string]: t.dark }} />
                {name}
              </button>
            ))}
          </div>
          <div className="row gap">
            <label className="field color">
              <span>Case chiare</span>
              <input type="color" value={brand.boardTheme.light} onChange={(e) => set({ boardTheme: { ...brand.boardTheme, light: e.target.value, texture: undefined } })} />
            </label>
            <label className="field color">
              <span>Case scure</span>
              <input type="color" value={brand.boardTheme.dark} onChange={(e) => set({ boardTheme: { ...brand.boardTheme, dark: e.target.value, texture: undefined } })} />
            </label>
          </div>
          <div className="pieceset">
            {PIECE_SETS.map((s) => (
              <button key={s} className={brand.pieceSet === s ? 'on' : ''} onClick={() => set({ pieceSet: s })} title={s}>
                <img src={pieceUrl(s, 'wN')} alt="" />
                <img src={pieceUrl(s, 'bQ')} alt="" />
                <small>{s}</small>
              </button>
            ))}
          </div>
          <div className="row gap wrap">
            <label className="check">
              <input type="checkbox" checked={brand.coords} onChange={(e) => set({ coords: e.target.checked })} /> Coordinate
            </label>
            <label className="check">
              <input type="checkbox" checked={brand.boardBorder} onChange={(e) => set({ boardBorder: e.target.checked })} /> Ombra e bordi arrotondati
            </label>
            <label className="field">
              <span>Notazione</span>
              <select value={brand.notation} onChange={(e) => set({ notation: e.target.value as Brand['notation'] })}>
                <option value="it">Italiana (C, A, T, D, R)</option>
                <option value="en">Inglese (N, B, R, Q, K)</option>
              </select>
            </label>
          </div>
        </fieldset>
        )}

        <fieldset>
          <legend>Backup</legend>
          <p className="muted small">I dati sono salvati nel browser. Esporta un backup ogni tanto (o per spostarli su un altro computer).</p>
          <div className="row gap">
            <button onClick={exportBackup}>Esporta backup</button>
            <button onClick={() => fileRef.current?.click()}>Importa backup</button>
            <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => importBackup(e.target.files?.[0])} />
          </div>
        </fieldset>
      </div>
      <div className="brand-preview">
        <SlideCanvas post={sample} index={0} width={300} />
        <SlideCanvas post={sample} index={1} width={300} />
      </div>
    </div>
  )
}
