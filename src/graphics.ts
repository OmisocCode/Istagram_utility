import { WS } from './workspace'

export const RUBRICA_FRAMES: Record<string, string> = { chessolve: '/graphics/chessolve-template-v2.jpeg', chesstrategy: '/graphics/chesstrategy-template-v2.jpeg', chessmatch: '/graphics/chessmatch-template.jpeg' }
export const CLOSING_LOGO = '/graphics/chesspace-closing.png'
export const CHESSOLVE_LOGO = '/graphics/chessolve-transparent.png'
export const CHESSTRATEGY_LOGO = '/graphics/chesstrategy-transparent.png'
/** Logo shown in the header of a rubrica's slides (by template). */
export const RUBRICA_LOGOS: Record<string, string> = { chessolve: CHESSOLVE_LOGO, chesstrategy: CHESSTRATEGY_LOGO, chessmatch: CHESSTRATEGY_LOGO }
export const FOOTER_SYMBOL = '/graphics/brand-symbol.jpeg'
export const ARTWORK = '/graphics/astronaut.webp'
export const BOARD_TEXTURES = ['/graphics/moon.webp', '/graphics/stars.webp']

// ---------- image cache (bg images, logo) ----------
const imgCache = new Map<string, HTMLImageElement>()
export function getImage(src?: string): HTMLImageElement | null {
  if (!src) return null
  let img = imgCache.get(src)
  if (!img) {
    img = new Image()
    img.src = src
    imgCache.set(src, img)
  }
  return img.complete && img.naturalWidth ? img : null
}
export function preloadImage(src?: string): Promise<void> {
  if (!src) return Promise.resolve()
  getImage(src)
  const img = imgCache.get(src)!
  if (img.complete) return Promise.resolve()
  return new Promise((r) => {
    img.addEventListener('load', () => r(), { once: true })
    img.addEventListener('error', () => r(), { once: true })
  })
}


export const coverArtwork = (slide: { layout: string; coverArt?: string }) => slide.layout === 'cover' ? (slide.coverArt ?? (WS.images ? ARTWORK : undefined)) : undefined
export const preloadGraphics = () => !WS.images ? Promise.resolve([]) : Promise.all([...Object.values(RUBRICA_FRAMES), CHESSOLVE_LOGO, CHESSTRATEGY_LOGO, FOOTER_SYMBOL, CLOSING_LOGO, ...BOARD_TEXTURES, ...['winner', 'loser', 'brilliant', 'best', 'inaccuracy', 'blunder', 'forced', 'mate'].map(id => `/graphics/glyphs/${id}.png`)].map(preloadImage))
