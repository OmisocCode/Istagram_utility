/**
 * The studio serves several Instagram pages, each with its own data (brand, rubriche, posts):
 *   /Home       choose the page
 *   /ChesSpace  chess page (@_chesspace_)
 *   /AItaliaNews  AItalia News: daily edition sinistra / centro / destra (giornalisti newsroom); /NewsWord still works
 * The page is chosen by the URL when the app loads; switching page is a normal link (full reload),
 * so every module can read `WS` as a constant.
 */

export type PageId = 'chesspace' | 'aitalia'

export interface PageConfig {
  id: PageId
  path: string
  name: string
  description: string
  storeName: string // IndexedDB key of this page's data
  images: boolean // brand artwork in slides (cover art, footer symbol, closing logo)
  chess: boolean // chessboard tools (game import, tactics, board settings)
  hashtags: string // default for new rubriche
  news: boolean // AItalia News tools (daily edition, news slides)
  aliases?: string[] // old paths that still open this page
}

export const PAGES: Record<PageId, PageConfig> = {
  chesspace: {
    id: 'chesspace',
    path: '/ChesSpace',
    name: 'ChesSpace',
    description: 'Scacchi: chesSolve, chesStrategy',
    storeName: 'scacchi-studio', // unchanged: existing posts stay where they are
    images: true,
    chess: true,
    hashtags: '#scacchi #chess',
    news: false,
  },
  aitalia: {
    id: 'aitalia',
    path: '/AItaliaNews',
    aliases: ['/NewsWord'],
    name: 'AItalia News',
    description: 'Le notizie del giorno: sinistra, centro, destra',
    storeName: 'newsword-studio', // unchanged: keeps the data saved when the page was called NewsWord
    images: false,
    chess: false,
    hashtags: '#notizie #italia #politica #aitalianews',
    news: true,
  },
}

/** Page for a URL path (case-insensitive); null = home. */
export function pageFromPath(path: string): PageConfig | null {
  const p = path.replace(/\/+$/, '').toLowerCase()
  return Object.values(PAGES).find((c) => [c.path, ...(c.aliases ?? [])].some((x) => x.toLowerCase() === p)) ?? null
}

/** Page open in this tab; null on /Home. */
export const CURRENT: PageConfig | null = typeof location === 'undefined' ? null : pageFromPath(location.pathname)

/** Page whose data and rules apply (home falls back to ChesSpace, but it never touches the store). */
export const WS: PageConfig = CURRENT ?? PAGES.chesspace
