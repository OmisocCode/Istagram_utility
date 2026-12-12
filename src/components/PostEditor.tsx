import { tacticVoice } from '../render/tactic'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Fact, Format, Layout, NewsArea, NewsSource, Post, PostStatus, Slide } from '../types'
import { FORMATS, LAYOUTS, NEWS_AREAS, STATUSES, isGameTemplate } from '../types'
import { WS } from '../workspace'

/** Layouts offered on this page: pages without chess only get the text ones. */
const PAGE_LAYOUTS = (Object.keys(LAYOUTS) as Layout[]).filter((l) => (l === 'news' ? WS.news : WS.chess || ['cover', 'text', 'cta'].includes(l)))
import { useStore } from '../store'
import { ARTWORK } from '../graphics'
import { AUDIO_TRACKS, BOARDLESS, TACTICAL_THEMES, newSlide, postAudio, uid } from '../defaults'
import { GameImport, applyGameToPost } from './GameImport'
import { countVariations } from '../chess/pgn'
import { SlideCanvas } from './SlideCanvas'
import { BoardEditor } from './BoardEditor'
import { buildTimeline, playRange, sceneAt, slideTimeline, type SceneState } from '../render/timeline'
import { computeLine } from '../chess/game'
import { exportImages, exportVideo } from '../export/exporters'
import { setStatusWithBot } from '../botSync'
import { generateFacts, useCuriosities } from '../curiosities'
import { BotBadge } from './BotBadge'
import { applyPlayer, artKey, clearPortrait, loadPlayers, matchPlayer, sideImage, usePlayers, type Side } from '../portraits'

type Tab = 'slide' | 'board' | 'caption'

export function PostEditor({ postId }: { postId: string }) {
  const post = useStore((s) => s.posts.find((p) => p.id === postId))
  const { rubriche, brand, updatePost, updateSlide, setSlides, setView } = useStore()
  const [sel, setSel] = useState(0)
  const [tab, setTab] = useState<Tab>('slide')
  const [safe, setSafe] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [play, setPlay] = useState<{ t: number; playing: boolean } | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState({ w: 600, h: 700 })

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // reel/story: the whole post is one video; carousel: only slides with animated moves are videos
  const timeline = useMemo(() => {
    if (!post) return null
    if (FORMATS[post.format].video) return buildTimeline(post)
    const i = Math.min(sel, post.slides.length - 1)
    return playRange(post.slides[i]) ? slideTimeline(post, i) : null
  }, [post, sel])

  // playback loop
  useEffect(() => {
    if (!play?.playing || !timeline) return
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      setPlay((p) => {
        if (!p) return p
        const t = p.t + dt
        if (t >= timeline.total) return { t: timeline.total, playing: false }
        return { ...p, t }
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [play?.playing, timeline])

  // soundtrack while previewing (looped, like in the export)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audio = post ? postAudio(post, useStore.getState().rubriche.find((r) => r.id === post.rubricaId)) : null
  useEffect(() => {
    const el = audioRef.current
    if (!el) return
    if (play?.playing && audio) {
      if (!el.src.endsWith(audio.src) && el.src !== audio.src) el.src = audio.src
      el.loop = true
      el.volume = audio.volume * (post && tacticVoice(post) && play.t < 4 ? 0.18 : 1)
      if (el.duration) el.currentTime = play.t % el.duration
      el.play().catch(() => {})
    } else el.pause()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play?.playing, audio?.src, audio?.volume, !!(play && play.t < 4)])

  const voiceRef = useRef<HTMLAudioElement | null>(null)
  const voice = post ? tacticVoice(post) : null
  useEffect(() => {
    const el = voiceRef.current
    if (!el) return
    if (voice && play?.playing && play.t < 4) {
      if (!el.src.endsWith(voice)) el.src = voice
      if (Math.abs(el.currentTime - play.t) > 0.25) el.currentTime = play.t
      if (el.paused && !el.ended) el.play().catch(() => {})
    } else el.pause()
  }, [voice, play?.playing, play?.t])

  if (!post) return <div className="empty">Post non trovato</div>
  const rubrica = rubriche.find((r) => r.id === post.rubricaId) ?? rubriche[0]
  const fmt = FORMATS[post.format]
  const idx = Math.min(sel, post.slides.length - 1)
  const slide = post.slides[idx]

  let shownIndex = idx
  let scene: SceneState | null = null
  const slideVideo = !fmt.video && !!timeline
  if (play && timeline) {
    const r = sceneAt(post, timeline.scenes, play.t)
    shownIndex = r.scene.slideIndex
    scene = r.state
  }

  const previewW = Math.min(stage.w - 40, ((stage.h - 70) * fmt.w) / fmt.h)

  const patchSlide = (patch: Partial<Slide>) => updateSlide(post.id, slide.id, patch)
  const addSlide = (layout: Layout) => {
    const s = newSlide(layout, slide?.board)
    if (fmt.video && layout !== 'cta' && layout !== 'text') s.playFrom = null
    const slides = [...post.slides]
    slides.splice(idx + 1, 0, s)
    setSlides(post.id, slides)
    setSel(idx + 1)
  }
  const move = (i: number, d: number) => {
    const j = i + d
    if (j < 0 || j >= post.slides.length) return
    const slides = [...post.slides]
    ;[slides[i], slides[j]] = [slides[j], slides[i]]
    setSlides(post.id, slides)
    setSel(j)
  }
  const dup = (i: number) => {
    const slides = [...post.slides]
    slides.splice(i + 1, 0, { ...structuredClone(post.slides[i]), id: uid() })
    setSlides(post.id, slides)
    setSel(i + 1)
  }
  const remove = (i: number) => {
    if (post.slides.length === 1) return
    if (!confirm('Eliminare questa slide?')) return
    setSlides(
      post.id,
      post.slides.filter((_, k) => k !== i),
    )
    setSel(Math.max(0, i - 1))
  }

  const doExport = async (kind: 'png' | 'one' | 'mp4' | 'slideMp4') => {
    try {
      setPlay(null)
      if (kind === 'mp4' || kind === 'slideMp4') {
        setBusy('Video 0%')
        await exportVideo(brand, rubrica, post, (p) => setBusy(`Video ${Math.round(p * 100)}%`), kind === 'slideMp4' ? idx : undefined)
      } else {
        setBusy('Esporto…')
        await exportImages(brand, rubrica, post, kind === 'one' ? idx : undefined, setBusy)
      }
    } catch (e) {
      alert((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const fmtTime = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

  return (
    <div className="editor">
      <header className="topbar">
        <button className="ghost" onClick={() => setView({ kind: 'library', rubricaId: post.rubricaId })}>
          ← Libreria
        </button>
        <input className="title-input" value={post.name} onChange={(e) => updatePost(post.id, { name: e.target.value })} />
        <select value={post.rubricaId} onChange={(e) => updatePost(post.id, { rubricaId: e.target.value })}>
          {rubriche.map((r) => (
            <option key={r.id} value={r.id}>
              {r.emoji} {r.name}
            </option>
          ))}
        </select>
        <select value={post.format} onChange={(e) => (setPlay(null), updatePost(post.id, { format: e.target.value as Format }))}>
          {(Object.keys(FORMATS) as Format[]).map((f) => (
            <option key={f} value={f}>
              {FORMATS[f].label}
            </option>
          ))}
        </select>
        <select value={post.status} onChange={(e) => setStatusWithBot(post, e.target.value as PostStatus)} style={{ color: STATUSES[post.status].color }} title="«Pronto» = disponibile ai soci sul bot Telegram">
          {(Object.keys(STATUSES) as PostStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUSES[s].label}
            </option>
          ))}
        </select>
        <BotBadge post={post} />
        <input type="date" value={post.date} onChange={(e) => updatePost(post.id, { date: e.target.value })} title="Data di pubblicazione prevista" />
        <span style={{ flex: 1 }} />
        {busy ? (
          <span className="busy">{busy}</span>
        ) : (
          <>
            <button onClick={() => doExport('one')}>PNG slide</button>
            {slideVideo && <button onClick={() => doExport('slideMp4')}>MP4 slide</button>}
            <button onClick={() => doExport('png')}>{post.slides.length > 1 ? 'Tutte (ZIP)' : 'PNG'}</button>
            {fmt.video && (
              <button className="primary" onClick={() => doExport('mp4')}>
                Esporta MP4
              </button>
            )}
          </>
        )}
      </header>

      <div className="editor-body">
        <aside className="slides">
          {post.slides.map((s, i) => (
            <div key={s.id} className={'slide-thumb ' + (i === shownIndex ? 'on' : '')} onClick={() => (setSel(i), setPlay(null))}>
              <div className="thumb-num">{i + 1}</div>
              <SlideCanvas post={post} index={i} width={128} />
              <div className="thumb-tools" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => move(i, -1)} title="Su">
                  ↑
                </button>
                <button onClick={() => move(i, 1)} title="Giù">
                  ↓
                </button>
                <button onClick={() => dup(i)} title="Duplica">
                  ⧉
                </button>
                <button onClick={() => remove(i)} title="Elimina">
                  ✕
                </button>
              </div>
            </div>
          ))}
          <details className="add-slide">
            <summary>+ Slide</summary>
            {PAGE_LAYOUTS.map((l) => (
              <button key={l} onClick={(e) => (addSlide(l), (e.currentTarget.parentElement as HTMLDetailsElement).removeAttribute('open'))}>
                <b>{LAYOUTS[l].label}</b>
                <small>{LAYOUTS[l].hint}</small>
              </button>
            ))}
          </details>
        </aside>

        <audio ref={audioRef} preload="auto" />
        <audio ref={voiceRef} preload="auto" />
        <main className="stage" ref={stageRef}>
          <div className="stage-inner">
            <SlideCanvas post={post} index={shownIndex} width={Math.max(200, previewW)} scene={scene} safeZones={safe} className="preview" />
            <div className="stage-tools">
              <label className="check">
                <input type="checkbox" checked={safe} onChange={(e) => setSafe(e.target.checked)} /> {fmt.video ? 'Zone coperte da IG' : post.format === 'post' ? 'Ritaglio griglia profilo' : 'Guide'}
              </label>
              {timeline && (
                <>
                  <button
                    className="primary"
                    onClick={() =>
                      setPlay((p) =>
                        p?.playing ? { ...p, playing: false } : { t: p && p.t < timeline.total - 0.05 ? p.t : (slideVideo ? 0 : timeline.scenes[idx]?.start ?? 0), playing: true },
                      )
                    }
                  >
                    {play?.playing ? '❚❚ Pausa' : '▶ Riproduci'}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={timeline.total}
                    step={0.01}
                    value={play?.t ?? (slideVideo ? 0 : timeline.scenes[idx]?.start ?? 0)}
                    onChange={(e) => setPlay({ t: Number(e.target.value), playing: false })}
                    style={{ width: 220 }}
                  />
                  <span className="muted small">
                    {fmtTime(play?.t ?? 0)} / {fmtTime(timeline.total)}
                  </span>
                  {play && (
                    <button className="ghost" onClick={() => setPlay(null)}>
                      Modifica
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </main>

        <aside className="panel">
          <div className="tabs">
            {(['slide', 'board', 'caption'] as Tab[]).map((t) => (
              <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
                {t === 'slide' ? 'Slide' : t === 'board' ? 'Scacchiera' : 'Caption'}
              </button>
            ))}
          </div>
          <div className="panel-body">
            {tab === 'slide' && <SlidePanel post={post} slide={slide} patch={patchSlide} goBoard={() => setTab('board')} />}
            {tab === 'board' &&
              (slide.showBoard ? (
                <BoardEditor
                  board={slide.board}
                  onChange={(board) => patchSlide({ board })}
                  onResign={(board, ply) => {
                    setPlay(null)
                    patchSlide({ board: { ...board, ply }, playTo: ply, playFrom: Math.min(slide.playFrom ?? 0, ply - 1) })
                  }}
                  sources={post.slides.map((s, i) => ({ index: i, board: s.board, title: s.title })).filter((x) => x.index !== idx && post.slides[x.index].showBoard)}
                />
              ) : (
                <div className="empty small">
                  Questa slide non mostra la scacchiera.
                  <button onClick={() => patchSlide({ showBoard: true, layout: BOARDLESS.includes(slide.layout) ? 'board' : slide.layout })}>Aggiungi scacchiera</button>
                </div>
              ))}
            {tab === 'caption' && <CaptionPanel post={post} />}
          </div>
        </aside>
      </div>
    </div>
  )
}

function SlidePanel({ post, slide, patch, goBoard }: { post: Post; slide: Slide; patch: (p: Partial<Slide>) => void; goBoard: () => void }) {
  const updatePost = useStore((s) => s.updatePost)
  const setSlides = useStore((s) => s.setSlides)
  const rubrica = useStore((s) => s.rubriche.find((r) => r.id === post.rubricaId))
  const framed = rubrica?.template === 'chessolve' || isGameTemplate(rubrica?.template) || ['chessolve', 'chesstrategy', 'tattiche', 'partite'].includes(post.rubricaId)
  const audio = postAudio(post, rubrica)
  const varCount = countVariations(slide.board)
  const onAudioFile = (f?: File) => {
    if (!f) return
    const reader = new FileReader()
    reader.onload = () => updatePost(post.id, { audio: { src: String(reader.result), name: f.name, volume: audio?.volume ?? 0.8 } })
    reader.readAsDataURL(f)
  }
  const fmt = FORMATS[post.format]
  const line = computeLine(slide.board.startFen, slide.board.moves)
  const onImage = (f?: File) => {
    if (!f) return
    const reader = new FileReader()
    reader.onload = () => patch({ bgImage: String(reader.result) })
    reader.readAsDataURL(f)
  }
  return (
    <div className="stack">
      <div className="layouts">
        {PAGE_LAYOUTS.map((l) => (
          <button
            key={l}
            className={slide.layout === l ? 'on' : ''}
            onClick={() =>
              patch({
                layout: l,
                showBoard: BOARDLESS.includes(l) ? false : BOARDLESS.includes(slide.layout) ? true : slide.showBoard,
                items: slide.items ?? newSlide(l).items,
              })
            }
            title={LAYOUTS[l].hint}
          >
            {LAYOUTS[l].label}
          </button>
        ))}
      </div>
      {rubrica?.template === 'chessmatch' && (
        <label className="field">
          <span>Numero del match (in alto su tutte le slide: «Match {post.match ?? 1}»)</span>
          <input type="number" min={1} value={post.match ?? 1} onChange={(e) => updatePost(post.id, { match: Math.max(1, Math.round(Number(e.target.value)) || 1) })} />
        </label>
      )}
      <label className="field">
        <span>Titolo</span>
        <textarea rows={2} value={slide.title} onChange={(e) => patch({ title: e.target.value })} />
      </label>
      <label className="field">
        <span>Sottotitolo</span>
        <input value={slide.subtitle} onChange={(e) => patch({ subtitle: e.target.value })} />
      </label>
      <label className="field">
        <span>Testo</span>
        <textarea rows={4} value={slide.body} onChange={(e) => patch({ body: e.target.value })} />
      </label>
      <p className="hint">
        Scrivi <code>*parola*</code> per colorarla con il colore della rubrica. A capo con Invio.
      </p>
      {slide.layout === 'news' && <NewsEditor slide={slide} patch={patch} />}
      {slide.layout === 'facts' && <FactsEditor post={post} slide={slide} patch={patch} />}
      {slide.layout === 'versus' && (
        <fieldset>
          <legend>Sfidanti</legend>
          <p className="hint">Il titolo è facoltativo (es. “L'Immortale”); nel sottotitolo metti torneo, anno e risultato. I giocatori stanno sulla scacchiera iniziale: il Nero in alto dalla parte dei pezzi neri, il Bianco in basso. Si compilano da soli importando il PGN nella slide della partita.</p>
          {(['white', 'black'] as const).map((side) => (
            <div key={side} className="row gap">
              <label className="field" style={{ flex: 2 }}>
                <span>{side === 'white' ? 'Bianco' : 'Nero'}</span>
                <input value={slide.players?.[side] ?? ''} onChange={(e) => patch({ players: { white: '', black: '', ...slide.players, [side]: e.target.value } })} />
              </label>
              <label className="field" style={{ flex: 1 }}>
                <span>Titolo / Elo</span>
                <input
                  value={slide.players?.[side === 'white' ? 'whiteInfo' : 'blackInfo'] ?? ''}
                  placeholder="GM · 2830"
                  onChange={(e) => patch({ players: { white: '', black: '', ...slide.players, [side === 'white' ? 'whiteInfo' : 'blackInfo']: e.target.value } })}
                />
              </label>
            </div>
          ))}
          <PortraitsEditor post={post} slide={slide} />
        </fieldset>
      )}
      {WS.news && slide.layout === 'cover' && <ItemsEditor items={slide.items ?? []} onChange={(items) => patch({ items })} label="Legenda dei colori" />}
      {slide.layout === 'themes' && <ItemsEditor items={slide.items ?? []} onChange={(items) => patch({ items })} suggestions={TACTICAL_THEMES} label="Temi tattici" />}
      {slide.layout === 'cta' && <ItemsEditor items={slide.items ?? []} onChange={(items) => patch({ items })} label="Pulsanti (l'ultimo è evidenziato)" />}
      {!framed && slide.layout === 'quiz' && (
        <label className="check">
          <input type="checkbox" checked={slide.showTurn !== false} onChange={(e) => patch({ showTurn: e.target.checked })} /> Mostra “Muove il bianco/nero” sotto la scacchiera
        </label>
      )}
      {WS.chess && !BOARDLESS.includes(slide.layout) && (
        <label className="check">
          <input type="checkbox" checked={slide.showBoard} onChange={(e) => patch({ showBoard: e.target.checked })} /> Mostra scacchiera{' '}
          {slide.showBoard && (
            <button className="link" onClick={goBoard}>
              modifica →
            </button>
          )}
        </label>
      )}

      {(fmt.video || slide.showBoard) && (
        <fieldset>
          <legend>{fmt.video ? 'Video' : 'Video nel carosello'}</legend>
          {!fmt.video && <p className="hint">Se animi le mosse, questa slide viene esportata come MP4 dentro lo ZIP: Instagram accetta video nei caroselli.</p>}
          {slide.showBoard && (
            <details className="io" open={line.moves.length === 0}>
              <summary>⚡ Importa partita (PGN) e anima</summary>
              <GameImport
                showSync={post.slides.some((s) => s.layout === 'quiz' && s.id !== slide.id)}
                onImport={(g, from, sync) => {
                  setSlides(post.id, applyGameToPost(post, slide.id, g, from, sync))
                  updatePost(post.id, { game: { headers: g.headers } })
                  if (post.slides.some((s) => s.layout === 'facts' && !s.facts?.length)) generateFacts(post.id)
                }}
              />
            </details>
          )}
          {varCount > 0 && slide.playFrom != null && (
            <p className="hint">
              {varCount} variant{varCount === 1 ? 'e' : 'i'}: nel video ogni variante viene mostrata prima della mossa principale, poi si torna alla linea principale.
            </p>
          )}
          {slide.showBoard && line.moves.length > 0 ? (
            <label className="check">
              <input type="checkbox" checked={slide.playFrom != null} onChange={(e) => patch({ playFrom: e.target.checked ? 0 : null })} /> Anima le mosse
            </label>
          ) : (
            slide.showBoard && <p className="hint">Registra o importa delle mosse nella scheda Scacchiera per animarle.</p>
          )}
          {slide.playFrom != null && slide.showBoard ? (
            <>
              <label className="field">
                <span>Inizia dalla posizione: {Math.min(slide.playFrom, line.moves.length) === 0 ? 'iniziale' : `dopo ${slide.playFrom} semimosse`}</span>
                <input type="range" min={0} max={Math.max(0, (slide.playTo ?? line.moves.length) - 1)} value={Math.min(slide.playFrom, line.moves.length)} onChange={(e) => patch({ playFrom: Number(e.target.value) })} />
              </label>
              <label className="field">
                <span>Finisce: {slide.playTo == null || slide.playTo >= line.moves.length ? 'all’ultima mossa' : `dopo ${slide.playTo} semimosse`}</span>
                <input
                  type="range"
                  min={Math.min(line.moves.length, slide.playFrom + 1)}
                  max={line.moves.length}
                  value={Math.min(slide.playTo ?? line.moves.length, line.moves.length)}
                  onChange={(e) => patch({ playTo: Number(e.target.value) >= line.moves.length ? null : Number(e.target.value) })}
                />
              </label>
            </>
          ) : (
            fmt.video && <label className="field">
              <span>Durata scena: {slide.duration.toFixed(1)} s</span>
              <input type="range" min={1} max={10} step={0.5} value={slide.duration} onChange={(e) => patch({ duration: Number(e.target.value) })} />
            </label>
          )}
          {(fmt.video || slide.playFrom != null) && <>
          <label className="field">
            <span>Secondi per mossa (tutto il video): {post.secondsPerMove.toFixed(1)} s</span>
            <input type="range" min={0.6} max={4} step={0.1} value={post.secondsPerMove} onChange={(e) => updatePost(post.id, { secondsPerMove: Number(e.target.value) })} />
          </label>
          {!framed && <label className="check">
            <input type="checkbox" checked={post.showMoveLabel} onChange={(e) => updatePost(post.id, { showMoveLabel: e.target.checked })} /> Mostra la mossa giocata (es. 12. Cxe5)
          </label>}
          <p className="hint">I commenti e i simboli (!!, □, #…) messi su ogni mossa nella scheda Scacchiera compaiono durante il video.</p>
          <label className="field">
            <span>Musica (in loop per tutta la durata, dentro l'MP4)</span>
            <select
              value={audio ? (AUDIO_TRACKS.some((t) => t.src === audio.src) ? audio.src : 'custom') : ''}
              onChange={(e) => {
                const t = AUDIO_TRACKS.find((x) => x.src === e.target.value)
                if (e.target.value === '') updatePost(post.id, { audio: null })
                else if (t) updatePost(post.id, { audio: { ...t, volume: audio?.volume ?? t.volume } })
              }}
            >
              <option value="">Nessuna musica</option>
              {AUDIO_TRACKS.map((t) => (
                <option key={t.src} value={t.src}>
                  {t.name}
                </option>
              ))}
              {audio && !AUDIO_TRACKS.some((t) => t.src === audio.src) && <option value="custom">{audio.name}</option>}
            </select>
          </label>
          <div className="row gap">
            <input type="file" accept="audio/*" onChange={(e) => onAudioFile(e.target.files?.[0])} style={{ flex: 1 }} title="Carica una traccia tua" />
          </div>
          {audio && (
            <label className="field">
              <span>Volume musica: {Math.round(audio.volume * 100)}%</span>
              <input type="range" min={0.05} max={1} step={0.05} value={audio.volume} onChange={(e) => updatePost(post.id, { audio: { ...audio, volume: Number(e.target.value) } })} />
            </label>
          )}
          </>}
        </fieldset>
      )}

      {WS.chess && slide.layout === 'cover' && (
        <fieldset>
          <legend>Copertina ChesSpace</legend>
          <div className="artwork-options">
            {[{ src: ARTWORK, label: 'Regina astronauta' }, { src: '/graphics/emblem.webp', label: 'Emblema cosmico' }, { src: '', label: 'Scacchiera' }].map(({ src, label }) => (
              <button key={label} className={(slide.coverArt ?? ARTWORK) === src ? 'on' : ''} onClick={() => patch({ coverArt: src })}>
                {src ? <img src={src} alt="" /> : <span className="mini-board cosmic-board" />}
                <small>{label}</small>
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset>
        <legend>Sfondo</legend>
        <input type="file" accept="image/*" onChange={(e) => onImage(e.target.files?.[0])} />
        {slide.bgImage && (
          <>
            <label className="field">
              <span>Scurimento: {Math.round(slide.bgOverlay * 100)}%</span>
              <input type="range" min={0} max={1} step={0.05} value={slide.bgOverlay} onChange={(e) => patch({ bgOverlay: Number(e.target.value) })} />
            </label>
            <button className="link" onClick={() => patch({ bgImage: undefined })}>
              Rimuovi immagine
            </button>
          </>
        )}
      </fieldset>
    </div>
  )
}

function FactsEditor({ post, slide, patch }: { post: Post; slide: Slide; patch: (p: Partial<Slide>) => void }) {
  const busy = useCuriosities((s) => s.busy[post.id])
  const info = useCuriosities((s) => s.info[post.id])
  const facts = slide.facts ?? []
  const set = (i: number, f: Partial<Fact>) => patch({ facts: facts.map((x, k) => (k === i ? { ...x, ...f } : x)) })
  return (
    <fieldset>
      <legend>Curiosità (agente CURIOSITY)</legend>
      <p className="hint">
        CURIOSITY (agente Claude Code) cerca la partita sul web e propone fino a 3 curiosità, tenendo solo quelle con una fonte verificata. Ci mette circa un minuto. Il sottotitolo è il contesto (chi, dove, quando). Senza
        curiosità la slide mostra i dati della partita.
      </p>
      <div className="row gap wrap">
        <button className="primary" disabled={busy} onClick={() => generateFacts(post.id)}>
          {busy ? 'Ricerca in corso…' : facts.length ? '✨ Rigenera' : '✨ Genera curiosità con CURIOSITY'}
        </button>
        {facts.length > 0 && !busy && (
          <button className="ghost" title="Ignora il risultato salvato e rifà la ricerca (costa una nuova richiesta)" onClick={() => generateFacts(post.id, true)}>
            Nuova ricerca
          </button>
        )}
      </div>
      {info && <p className={info.startsWith('Errore') ? 'warn' : 'hint'}>{info}</p>}
      {facts.map((f, i) => (
        <div key={i} className="fact-row">
          <textarea rows={3} value={f.testo} maxLength={200} onChange={(e) => set(i, { testo: e.target.value })} />
          <div className="row gap">
            <span className={'small ' + (f.testo.length > 140 ? 'warn' : 'muted')}>{f.testo.length}/140</span>
            {f.fonte ? (
              <a className="small" href={f.fonte} target="_blank" rel="noreferrer">
                Fonte: {f.fonteLabel || f.fonte} ↗
              </a>
            ) : (
              <span className="small warn">senza fonte</span>
            )}
            <span style={{ flex: 1 }} />
            <button className="link danger" onClick={() => patch({ facts: facts.filter((_, k) => k !== i) })}>
              Rimuovi
            </button>
          </div>
        </div>
      ))}
      {facts.length < 3 && (
        <button className="ghost" onClick={() => patch({ facts: [...facts, { testo: '' }] })}>
          + Curiosità scritta a mano
        </button>
      )}
    </fieldset>
  )
}

function NewsEditor({ slide, patch }: { slide: Slide; patch: (p: Partial<Slide>) => void }) {
  const news = slide.news ?? { area: 'centro' as NewsArea, fonti: [] }
  const set = (p: Partial<typeof news>) => patch({ news: { ...news, ...p } })
  const setFonte = (i: number, f: Partial<NewsSource>) => set({ fonti: news.fonti.map((x, k) => (k === i ? { ...x, ...f } : x)) })
  return (
    <fieldset>
      <legend>Notizia AItalia News</legend>
      <p className="hint">Titolo = titolo della notizia, Sottotitolo = tema (in alto, maiuscolo), Testo = il racconto. Il colore della slide dipende dall'area.</p>
      <div className="row gap wrap">
        {(Object.keys(NEWS_AREAS) as NewsArea[]).map((a) => (
          <button key={a} className={news.area === a ? 'primary' : ''} onClick={() => set({ area: a })}>
            {NEWS_AREAS[a].emoji} {NEWS_AREAS[a].label}
          </button>
        ))}
      </div>
      <span className={'small ' + (slide.title.length > 80 || slide.body.length > 320 ? 'warn' : 'muted')}>
        Titolo {slide.title.length}/80 · Testo {slide.body.length}/320
      </span>
      <div style={{ marginTop: 8 }}>
        {news.fonti.map((f, i) => (
          <div key={i} className="news-source">
            <input value={f.testata} placeholder="Testata" onChange={(e) => setFonte(i, { testata: e.target.value })} />
            <input value={f.url} placeholder="https://…" onChange={(e) => setFonte(i, { url: e.target.value })} />
            <span className="row gap">
              {f.url && (
                <a className="small" href={f.url} target="_blank" rel="noreferrer" title={f.verificata === false ? 'La testata blocca il controllo automatico: aprila tu per verificare' : 'Pagina controllata'}>
                  {f.verificata === false ? 'apri ⚠︎' : 'apri ↗'}
                </a>
              )}
              <button className="link danger" onClick={() => set({ fonti: news.fonti.filter((_, k) => k !== i) })}>
                ✕
              </button>
            </span>
          </div>
        ))}
        {news.fonti.length < 3 && (
          <button className="ghost" onClick={() => set({ fonti: [...news.fonti, { testata: '', url: '' }] })}>
            + Fonte
          </button>
        )}
      </div>
    </fieldset>
  )
}

function ItemsEditor({ items, onChange, suggestions, label }: { items: string[]; onChange: (items: string[]) => void; suggestions?: string[]; label: string }) {
  const set = (i: number, v: string) => onChange(items.map((x, k) => (k === i ? v : x)))
  const move = (i: number, d: number) => {
    const j = i + d
    if (j < 0 || j >= items.length) return
    const next = [...items]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }
  return (
    <fieldset>
      <legend>{label}</legend>
      {items.map((it, i) => (
        <div key={i} className="row gap item-row">
          <input value={it} onChange={(e) => set(i, e.target.value)} />
          <button onClick={() => move(i, -1)} title="Su">↑</button>
          <button onClick={() => move(i, 1)} title="Giù">↓</button>
          <button onClick={() => onChange(items.filter((_, k) => k !== i))} title="Rimuovi">✕</button>
        </div>
      ))}
      <button onClick={() => onChange([...items, ''])}>+ Aggiungi</button>
      {suggestions && (
        <div className="suggest">
          {suggestions
            .filter((t) => !items.includes(t))
            .map((t) => (
              <button key={t} className="chip-btn" onClick={() => onChange([...items.filter((x) => x.trim()), t])}>
                + {t}
              </button>
            ))}
        </div>
      )}
    </fieldset>
  )
}

function CaptionPanel({ post }: { post: Post }) {
  const updatePost = useStore((s) => s.updatePost)
  const rubrica = useStore((s) => s.rubriche.find((r) => r.id === post.rubricaId))
  const [copied, setCopied] = useState(false)
  const tags = post.hashtags.match(/#[^\s#]+/g) ?? []
  const full = post.caption.trim() + (post.hashtags.trim() ? '\n\n' + post.hashtags.trim() : '')
  const preview = post.caption.split('\n')[0].slice(0, 125)
  return (
    <div className="stack">
      <label className="field">
        <span>Caption</span>
        <textarea rows={10} value={post.caption} onChange={(e) => updatePost(post.id, { caption: e.target.value })} placeholder="Scrivi il testo del post…" />
      </label>
      <div className="muted small">
        Anteprima nel feed: <i>{preview || '—'}</i>
        {post.caption.length > 125 && '… altro'}
      </div>
      <label className="field">
        <span>Hashtag</span>
        <textarea rows={3} value={post.hashtags} onChange={(e) => updatePost(post.id, { hashtags: e.target.value })} />
      </label>
      {rubrica && (
        <button className="link" onClick={() => updatePost(post.id, { hashtags: rubrica.hashtags })}>
          Ripristina hashtag della rubrica
        </button>
      )}
      <div className={'counters ' + (full.length > 2200 || tags.length > 30 ? 'over' : '')}>
        {full.length}/2200 caratteri · {tags.length}/30 hashtag
      </div>
      <button
        className="primary"
        onClick={() => {
          navigator.clipboard.writeText(full)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? 'Copiato ✓' : 'Copia caption + hashtag'}
      </button>
    </div>
  )
}

/** White and Black of the "Sfidanti" cover chosen from the players registry (censimento, ♟ Giocatori). */
function PortraitsEditor({ post, slide }: { post: Post; slide: Slide }) {
  const { players, error } = usePlayers()
  const [busy, setBusy] = useState<Side | null>(null)
  const setView = useStore((s) => s.setView)
  useEffect(() => void loadPlayers(), [])
  const sides: Side[] = ['white', 'black']
  const pick = async (side: Side, id: string) => {
    const p = players?.find((x) => x.id === id)
    if (!p) return clearPortrait(post.id, slide.id, side)
    setBusy(side)
    try {
      await applyPlayer(post.id, slide.id, side, p)
    } finally {
      setBusy(null)
    }
  }
  return (
    <>
      <p className="hint">
        Medaglioni dal censimento <button className="link" onClick={() => setView({ kind: 'players' })}>♟ Giocatori</button>: sceglierne uno compila anche nome e titolo. Senza medaglione nel cerchio resta il re.
      </p>
      {error && <p className="hint" style={{ color: '#e07070' }}>{error}</p>}
      {sides.map((side) => {
        const name = slide.players?.[side]
        const current = players?.find((p) => p.nome === name)
        const suggested = !current ? matchPlayer(name, players ?? []) : undefined
        return (
          <div key={side} className="row gap" style={{ alignItems: 'center' }}>
            {slide.players?.[artKey(side)] ? <img src={slide.players[artKey(side)]} alt="" style={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'cover' }} /> : <span style={{ width: 44, textAlign: 'center', fontSize: 26 }}>{side === 'white' ? '♔' : '♚'}</span>}
            <label className="field" style={{ flex: 1 }}>
              <span>{side === 'white' ? 'Bianco' : 'Nero'}{busy === side ? ' · carico…' : ''}</span>
              <select value={current?.id ?? ''} disabled={!players || busy === side} onChange={(e) => pick(side, e.target.value)}>
                <option value="">{current ? '— nessuno —' : name ? `${name} (non censito)` : '— scegli —'}</option>
                {players?.map((p) => (
                  <option key={p.id} value={p.id} disabled={!sideImage(p, side)}>
                    {p.nome}{p.info ? ` · ${p.info}` : ''}{sideImage(p, side) ? '' : ' (senza medaglione)'}
                  </option>
                ))}
              </select>
            </label>
            {suggested && (
              <button className="link" title={`Il nome del PGN corrisponde a ${suggested.nome}`} onClick={() => pick(side, suggested.id)}>
                Usa {suggested.nome}
              </button>
            )}
          </div>
        )
      })}
    </>
  )
}
