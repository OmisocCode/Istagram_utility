import { create } from 'zustand'
import type { NewsArea, NewsSource, Post, Rubrica, Slide } from './types'
import { NEWS_AREAS } from './types'
import { useStore } from './store'
import { newPost, newSlide, uid } from './defaults'
import { frameNewsSlides } from './newsSlides'
import { WS } from './workspace'

/**
 * AItalia News: asks the local server to run the "giornalisti" newsroom (Claude Code, folder giornalisti/)
 * and turns today's edition into a five-slide post: green (sinistra), white (centro), red (destra).
 */

export interface EditionSlide { area: NewsArea; tema: string; titolo: string; testo: string; fonti: NewsSource[] }
export interface Edition { data: string; slides: EditionSlide[]; nota: string; model: string; costUsd?: number; ms: number; scartate: string[] }
interface Job { status: 'idle' | 'running' | 'done' | 'error'; startedAt?: number; endedAt?: number; progress: string[]; error?: string; edition?: Edition }

interface NewsState { job: Job | null; postId: string | null; message: string }
export const useNewsroom = create<NewsState>(() => ({ job: null, postId: null, message: '' }))

const RUBRICA_ID = 'edizione'
const editionRubrica = (): Rubrica => ({
  id: RUBRICA_ID,
  name: 'Edizione del giorno',
  emoji: '🗞️',
  color: '#b3261e',
  description: 'Sinistra, centro e destra a confronto: la redazione «giornalisti» prepara le tre slide',
  hashtags: WS.hashtags,
  defaultFormat: 'post',
})

let timer: ReturnType<typeof setInterval> | null = null

async function api(method: 'GET' | 'POST', body?: unknown): Promise<Job> {
  const res = await fetch('/api/edizione', { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  if (!res.ok) throw new Error(res.status >= 500 ? 'server non raggiungibile: avvialo con npm run studio' : `errore ${res.status}`)
  return res.json()
}

const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
const longDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

/** Editions already turned into posts in this browser (so a post deleted on purpose is not imported again). */
const IMPORTED_KEY = 'aitalia-imported-editions'
const imported = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(IMPORTED_KEY) ?? '[]')
  } catch {
    return []
  }
}
const markImported = (date: string) => {
  try {
    localStorage.setItem(IMPORTED_KEY, JSON.stringify([...new Set([...imported(), date])].slice(-120)))
  } catch {
    /* storage unavailable: worst case an edition is offered again */
  }
}

/** Builds (or rebuilds, for the same day) the post of an edition. open = show it in the editor. */
function toPost(e: Edition, open = true): string {
  const st = useStore.getState()
  if (!st.rubriche.some((r) => r.id === RUBRICA_ID)) st.upsertRubrica(editionRubrica())
  const rubrica = useStore.getState().rubriche.find((r) => r.id === RUBRICA_ID)!
  const slides: Slide[] = frameNewsSlides(e.slides.map((s) => ({
    ...newSlide('news'),
    id: uid(),
    title: s.titolo,
    subtitle: s.tema,
    body: s.testo,
    news: { area: s.area, fonti: s.fonti, data: e.data },
  })))
  const lines = e.slides.map((s) => `${NEWS_AREAS[s.area].emoji} ${NEWS_AREAS[s.area].label}: ${s.titolo}`)
  const sources = e.slides.flatMap((s) => s.fonti.map((f) => f.testata))
  const caption = [`🗞️ AItalia News · ${longDate(e.data)}`, '', ...lines, '', `Fonti: ${[...new Set(sources)].join(', ')}`].join('\n')
  const name = `Edizione ${longDate(e.data)}`
  markImported(e.data)
  // same id as the edition made from Telegram (ed-YYYY-MM-DD), so the studio's version replaces it on the bot
  const id = `ed-${e.data}`
  const existing = st.posts.find((p) => p.id === id || (p.name === name && p.rubricaId === RUBRICA_ID))
  if (existing) {
    // a new run from the studio refreshes the post; an import never overwrites what is already here
    if (open && existing.status !== 'pubblicato') st.updatePost(existing.id, { slides, caption })
    if (open) st.setView({ kind: 'post', postId: existing.id })
    return existing.id
  }
  const post: Post = { ...newPost(rubrica, 'post'), id, name, slides, caption, date: e.data, status: 'bozza' }
  if (open) st.addPost(post)
  else st.importPosts([post])
  return post.id
}

function finish(job: Job) {
  if (timer) clearInterval(timer)
  timer = null
  if (job.status === 'error') return useNewsroom.setState({ job, message: `Errore: ${job.error}` })
  const e = job.edition!
  const postId = toPost(e)
  const secs = Math.round(e.ms / 1000)
  const parts = [
    e.nota,
    e.scartate.length ? `${e.scartate.length} fonti scartate (fuori elenco o pagina inesistente).` : '',
    e.ms ? `Pronta in ${Math.floor(secs / 60)} min ${secs % 60} s${e.costUsd ? ` · ${e.costUsd.toFixed(2)} $` : ''}.` : '',
  ]
  useNewsroom.setState({ job, postId, message: parts.filter(Boolean).join(' ') })
}

const poll = () => {
  if (timer) return
  timer = setInterval(async () => {
    try {
      const job = await api('GET')
      useNewsroom.setState({ job })
      if (job.status === 'done' || job.status === 'error') finish(job)
    } catch (e) {
      if (timer) clearInterval(timer)
      timer = null
      useNewsroom.setState({ message: `Errore: ${(e as Error).message}` })
    }
  }, 3000)
}

/** Starts today's edition (or loads it if already made today, unless force). */
export async function prepareEdition(force = false) {
  useNewsroom.setState({ message: '', postId: null })
  try {
    const job = await api('POST', { force })
    useNewsroom.setState({ job })
    if (job.status === 'running') poll()
    else finish(job)
  } catch (e) {
    useNewsroom.setState({ message: `Errore: ${(e as Error).message}` })
  }
}

/** On page load: reattach to an edition still running on the server. */
export async function resumeEdition() {
  try {
    const job = await api('GET')
    if (job.status === 'running') {
      useNewsroom.setState({ job })
      poll()
    }
  } catch {
    /* server off: nothing to resume */
  }
}

/** On page load: editions prepared from Telegram (/day_news) become posts here too. */
export async function importEditions() {
  try {
    const res = await fetch('/api/edizioni')
    if (!res.ok) return
    const done = new Set(imported())
    for (const e of (await res.json()) as Edition[]) if (!done.has(e.data)) toPost(e, false)
  } catch {
    /* server off */
  }
}
