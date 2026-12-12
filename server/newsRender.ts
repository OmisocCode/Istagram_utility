import { createCanvas, GlobalFonts, loadImage, type Image } from '@napi-rs/canvas'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { ROOT } from './config.ts'
import { drawNews, drawNewsFrame, NEWS_ACTIONS, NEWS_CLOSING_BODY, type NewsAssets, type NewsRenderInput } from '../src/render/news.ts'
import { NEWS_AREAS, type Brand, type NewsArea, type NewsSource } from '../src/types.ts'

/**
 * Server-side render of an AItalia News edition (for the Telegram bot's /day_news, when the studio is closed):
 * the same renderer as the site (src/render/news.ts) on @napi-rs/canvas, with the same fonts (server/fonts, OFL).
 * Output: ZIP with the 5 PNG slides (opening, sinistra, centro, destra, closing) + caption.
 */

GlobalFonts.registerFromPath(join(ROOT, 'server', 'fonts', 'Inter.ttf'), 'Inter')
GlobalFonts.registerFromPath(join(ROOT, 'server', 'fonts', 'SpaceGrotesk.ttf'), 'Space Grotesk')

export type NewsBrand = Pick<Brand, 'name' | 'handle' | 'fontTitle' | 'fontBody' | 'logo'>
export const DEFAULT_BRAND: NewsBrand = { name: 'AItalia News', handle: '@aitalianews', fontTitle: 'Space Grotesk', fontBody: 'Inter', logo: '/graphics/aitalia-news-logo.png' }

export interface EditionData { data: string; slides: { area: NewsArea; tema: string; titolo: string; testo: string; fonti: NewsSource[] }[] }

const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
export const longDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

/** Same texts as the studio (src/newsSlides.ts + src/newsroom.ts). */
export function editionSlides(e: EditionData): NewsRenderInput['slide'][] {
  const blank = { news: undefined, items: undefined }
  return [
    { ...blank, layout: 'cover', title: 'Le notizie.\nTre prospettive.', subtitle: 'COME LEGGERE IL POST', body: 'Ogni notizia con la lettura di entrambe le parti: chi è di destra non sente solo la destra, chi è di sinistra non sente solo la sinistra. Informazione equilibrata, senza bolle.', items: ['Verde · Un tema in primo piano a sinistra', 'Bianco · Un fatto, senza schieramenti', 'Rosso · Un tema in primo piano a destra'] },
    ...e.slides.map((s) => ({ layout: 'news' as const, title: s.titolo, subtitle: s.tema, body: s.testo, news: { area: s.area, fonti: s.fonti, data: e.data }, items: undefined })),
    { ...blank, layout: 'cta', title: 'Il confronto\ncontinua con te.', subtitle: 'RESTA NEL CONFRONTO', body: NEWS_CLOSING_BODY, items: [...NEWS_ACTIONS] },
  ]
}

export function editionCaption(e: EditionData) {
  const lines = e.slides.map((s) => `${NEWS_AREAS[s.area].emoji} ${NEWS_AREAS[s.area].label}: ${s.titolo}`)
  const sources = [...new Set(e.slides.flatMap((s) => s.fonti.map((f) => f.testata)))]
  return [`🗞️ AItalia News · ${longDate(e.data)}`, '', ...lines, '', `Fonti: ${sources.join(', ')}`].join('\n')
}

let logoCache: { src: string; img: Image | null } | null = null
async function logoFor(src?: string) {
  if (!src) return null
  if (logoCache?.src === src) return logoCache.img
  let img: Image | null = null
  try {
    const file = src.startsWith('data:') ? Buffer.from(src.split(',')[1], 'base64') : join(ROOT, 'public', src.replace(/^\/+/, ''))
    if (typeof file !== 'string' || existsSync(file)) img = await loadImage(file)
  } catch {
    img = null
  }
  logoCache = { src, img }
  return img
}

export async function renderEdition(e: EditionData, brand: NewsBrand = DEFAULT_BRAND, hashtags = '#notizie #italia #politica #aitalianews') {
  const W = 1080
  const H = 1350
  const assets: NewsAssets = {
    logo: (await logoFor(brand.logo)) as unknown as NewsAssets['logo'],
    canvas: (w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement,
  }
  const slides = editionSlides(e)
  const zip = new JSZip()
  slides.forEach((slide, index) => {
    const canvas = createCanvas(W, H)
    const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D
    const input: NewsRenderInput = { brand, post: { format: 'post', date: e.data, slides }, slide, index }
    if (slide.layout === 'news') drawNews(ctx, input, W, H, assets)
    else drawNewsFrame(ctx, input, W, H, assets)
    zip.file(`${String(index + 1).padStart(2, '0')}.png`, canvas.toBuffer('image/png'))
  })
  zip.file('didascalia.txt', `${editionCaption(e)}\n\n${hashtags}\n`)
  return zip.generateAsync({ type: 'nodebuffer' })
}
