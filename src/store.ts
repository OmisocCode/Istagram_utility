import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import { del, get, set } from 'idb-keyval'
import type { Brand, Post, Rubrica, Slide } from './types'
import { chesSolveRubrica, chesStrategyRubrica, chessMatchRubrica, defaultBrand, defaultRubriche, newPost, uid } from './defaults'
import { frameNewsSlides, NEWS_ACTIONS, NEWS_CLOSING_BODY } from './newsSlides'
import { WS } from './workspace'

const idbStorage: StateStorage = {
  getItem: async (name) => (await get(name)) ?? null,
  setItem: async (name, value) => set(name, value),
  removeItem: async (name) => del(name),
}

export type View = { kind: 'library'; rubricaId: string | null } | { kind: 'post'; postId: string } | { kind: 'brand' } | { kind: 'players' }

interface State {
  brand: Brand
  rubriche: Rubrica[]
  posts: Post[]
  /** puzzles already imported (kept even if the post is deleted, so the same puzzle is not published twice) */
  importedPuzzles: Record<string, { at: number; name: string }>
  view: View
  setView: (v: View) => void
  setBrand: (patch: Partial<Brand>) => void
  upsertRubrica: (r: Rubrica) => void
  deleteRubrica: (id: string) => void
  createPost: (rubricaId: string, format?: Post['format']) => string
  addPost: (post: Post) => void
  importPosts: (posts: Post[]) => void
  forgetPuzzle: (id: string) => void
  updatePost: (id: string, patch: Partial<Post>) => void
  updateSlide: (postId: string, slideId: string, patch: Partial<Slide>) => void
  setSlides: (postId: string, slides: Slide[]) => void
  duplicatePost: (id: string) => string
  deletePost: (id: string) => void
  importData: (data: { brand: Brand; rubriche: Rubrica[]; posts: Post[]; importedPuzzles?: State['importedPuzzles'] }) => void
}

const touch = (p: Post, patch: Partial<Post>): Post => ({ ...p, ...patch, updatedAt: Date.now() })
/** chessMatch posts get the next match number of their rubrica (editable afterwards). */
const withMatchNumber = (p: Post, s: { posts: Post[]; rubriche: Rubrica[] }): Post =>
  p.match != null || s.rubriche.find((r) => r.id === p.rubricaId)?.template !== 'chessmatch'
    ? p
    : { ...p, match: Math.max(0, ...s.posts.filter((x) => x.rubricaId === p.rubricaId).map((x) => x.match ?? 0)) + 1 }

export const useStore = create<State>()(
  persist(
    (setState, getState) => ({
      brand: defaultBrand(),
      rubriche: defaultRubriche(),
      posts: [],
      importedPuzzles: {},
      view: { kind: 'library', rubricaId: null },
      setView: (view) => setState({ view }),
      setBrand: (patch) => setState((s) => ({ brand: { ...s.brand, ...patch } })),
      upsertRubrica: (r) =>
        setState((s) => ({
          rubriche: s.rubriche.some((x) => x.id === r.id) ? s.rubriche.map((x) => (x.id === r.id ? r : x)) : [...s.rubriche, r],
        })),
      deleteRubrica: (id) =>
        setState((s) => ({ rubriche: s.rubriche.filter((r) => r.id !== id), posts: s.posts.filter((p) => p.rubricaId !== id) })),
      createPost: (rubricaId, format) => {
        const r = getState().rubriche.find((x) => x.id === rubricaId) ?? getState().rubriche[0]
        if (!r) return ''
        const p = withMatchNumber(newPost(r, format), getState())
        setState((s) => ({ posts: [p, ...s.posts], view: { kind: 'post', postId: p.id } }))
        return p.id
      },
      importPosts: (posts) =>
        setState((s) => {
          const importedPuzzles = { ...s.importedPuzzles }
          for (const p of posts) if (p.source?.kind === 'lichess-puzzle') importedPuzzles[p.source.id] = { at: Date.now(), name: p.name }
          return { posts: [...posts, ...s.posts], importedPuzzles }
        }),
      forgetPuzzle: (id) =>
        setState((s) => {
          const importedPuzzles = { ...s.importedPuzzles }
          delete importedPuzzles[id]
          return { importedPuzzles }
        }),
      addPost: (post) => setState((s) => ({ posts: [withMatchNumber(post, s), ...s.posts], view: { kind: 'post', postId: post.id } })),
      updatePost: (id, patch) => setState((s) => ({ posts: s.posts.map((p) => (p.id === id ? touch(p, patch) : p)) })),
      updateSlide: (postId, slideId, patch) =>
        setState((s) => ({
          posts: s.posts.map((p) =>
            p.id === postId ? touch(p, { slides: p.slides.map((sl) => (sl.id === slideId ? { ...sl, ...patch } : sl)) }) : p,
          ),
        })),
      setSlides: (postId, slides) => setState((s) => ({ posts: s.posts.map((p) => (p.id === postId ? touch(p, { slides }) : p)) })),
      duplicatePost: (id) => {
        const src = getState().posts.find((p) => p.id === id)!
        const copy: Post = {
          ...structuredClone(src),
          id: uid(),
          name: src.name + ' (copia)',
          status: 'bozza',
          slides: src.slides.map((s) => ({ ...structuredClone(s), id: uid() })),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        }
        setState((s) => ({ posts: [copy, ...s.posts] }))
        return copy.id
      },
      deletePost: (id) => setState((s) => ({ posts: s.posts.filter((p) => p.id !== id) })),
      importData: (data) => {
        const importedPuzzles = { ...(data.importedPuzzles ?? {}) }
        for (const p of data.posts) if (p.source?.kind === 'lichess-puzzle' && !importedPuzzles[p.source.id]) importedPuzzles[p.source.id] = { at: p.createdAt, name: p.name }
        setState({ brand: { ...defaultBrand(), ...data.brand }, rubriche: data.rubriche, posts: data.posts, importedPuzzles })
      },
    }),
    {
      name: WS.storeName, // each Instagram page keeps its own data
      storage: createJSONStorage(() => idbStorage),
      partialize: (s) => ({ brand: s.brand, rubriche: s.rubriche, posts: s.posts, importedPuzzles: s.importedPuzzles }),
      version: 8,
      migrate: (persisted, version) => {
        const p = persisted as { rubriche?: Rubrica[]; brand?: Brand; posts?: Post[] }
        if (!WS.chess) {
          if (version < 4) {
            if (p.brand && !p.brand.logo) p.brand.logo = '/graphics/aitalia-news-logo.png'
            p.posts = (p.posts ?? []).map((post) => post.status !== 'pubblicato' && post.slides.length === 3 && post.slides.every((s) => s.layout === 'news')
              ? { ...post, slides: frameNewsSlides(post.slides), updatedAt: Date.now() } : post)
          }
          if (version < 5) {
            p.posts = p.posts?.map((post) => {
              const closing = post.slides.at(-1)
              if (post.status === 'pubblicato' || !post.slides.some((slide) => slide.layout === 'news') ||
                closing?.layout !== 'cta' || closing.items?.join('|') !== 'Condividi|Mi piace|Segui') return post
              const body = closing.body === 'Condividi il post, lascia un mi piace e segui AItalia News per le prossime edizioni.'
                ? NEWS_CLOSING_BODY : closing.body
              return { ...post, slides: [...post.slides.slice(0, -1), { ...closing, body, items: [...NEWS_ACTIONS] }] }
            })
          }
          if (version < 6) {
            p.posts = p.posts?.map((post) => {
              if (post.status === 'pubblicato' || !post.slides.some((slide) => slide.layout === 'news')) return post
              return {
                ...post,
                slides: post.slides.map((slide) => slide.layout === 'cta' && slide.subtitle === 'AITAlIA NEWS'
                  ? { ...slide, subtitle: 'RESTA NEL CONFRONTO' } : slide),
              }
            })
          }
          return p as never
        } // the migrations below are ChesSpace history
        // v2: the Instagram handle is @_chesspace_
        if (version < 2 && p?.brand && /^@?chesspace$/i.test(p.brand.handle?.trim() ?? '')) p.brand.handle = '@_chesspace_'
        // v1: introduce the chesSolve rubrica as the first one
        if (version < 1 && p?.rubriche && !p.rubriche.some((r) => r.id === 'chessolve')) p.rubriche = [chesSolveRubrica(), ...p.rubriche]
        // v3: only chesSolve and chesStrategy remain; posts of removed rubriche move to chesStrategy (nothing is lost)
        if (version < 3 && p?.rubriche) {
          const solve = p.rubriche.find((r) => r.id === 'chessolve') ?? chesSolveRubrica()
          const strategy = p.rubriche.find((r) => r.id === 'chesstrategy') ?? chesStrategyRubrica()
          p.rubriche = [solve, strategy]
          p.posts = (p.posts ?? []).map((post) => (post.rubricaId === 'chessolve' || post.rubricaId === 'chesstrategy' ? post : { ...post, rubricaId: 'chesstrategy' }))
        }
        // v7: the chessMatch rubrica (world championship)
        if (version < 7 && p?.rubriche && !p.rubriche.some((r) => r.template === 'chessmatch')) p.rubriche = [...p.rubriche, chessMatchRubrica()]
        if (version < 8) p.rubriche = p.rubriche?.map((r) => r.template === 'chessolve' || ['chessolve', 'tattiche'].includes(r.id) ? { ...r, template: 'chessolve', defaultFormat: 'reel' } : r)
        return p as never
      },
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<State>
        return { ...current, ...p, brand: { ...current.brand, ...(p.brand ?? {}) } }
      },
    },
  ),
)
