import { FORMATS, NEWS_AREAS, type Brand, type Post, type Slide } from '../types.ts'
import { drawRich, measureRich, type TextStyle } from './text.ts'

/**
 * AItalia News slide renderer. Self-contained (explicit .ts imports, no DOM, no images) so the same code
 * draws the slides in the browser and on the server (server/newsRender.ts, @napi-rs/canvas) for /day_news.
 * drawNews = the green / white / red story slides; drawNewsFrame = opening (cover) and closing (cta) slides.
 */

export const NEWS_ACTIONS = ['Condividi', 'Mi piace', 'Commenta', 'Segui']
export const NEWS_CLOSING_BODY = 'Condividi il post, lascia un mi piace, commenta e segui AItalia News per le prossime edizioni.'

export interface NewsRenderInput {
  brand: Pick<Brand, 'name' | 'handle' | 'fontTitle' | 'fontBody'>
  post: Pick<Post, 'format' | 'date'> & { slides: unknown[] }
  slide: Pick<Slide, 'layout' | 'title' | 'subtitle' | 'body' | 'news' | 'items'>
  index: number
}

/** What the environment provides: the brand logo (already loaded) and a way to make an offscreen canvas. */
type Drawable = CanvasImageSource & { width: number; height: number; naturalWidth?: number; naturalHeight?: number }
export interface NewsAssets {
  logo: Drawable | null
  canvas: (w: number, h: number) => HTMLCanvasElement
}

function safeArea(post: Pick<Post, 'format'>, W: number, H: number) {
  const pad = Math.round(W * 0.074)
  if (post.format === 'reel') return { top: 230, bottom: H - 440, left: pad, right: W - pad - 40, pad }
  if (post.format === 'story') return { top: 250, bottom: H - 270, left: pad, right: W - pad, pad }
  return { top: pad, bottom: H - pad, left: pad, right: W - pad, pad }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

const NEWS_MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
const newsDate = (iso?: string) => {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? `${Number(m[3])} ${NEWS_MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''
}

const newsFabric = new Map<boolean, HTMLCanvasElement>()

/** Cache a light and shadow mask with curved folds, shared across previews and exports. */
function flagFabric(neutral: boolean, assets: NewsAssets) {
  const cached = newsFabric.get(neutral)
  if (cached) return cached
  const width = 300
  const height = 375
  const canvas = assets.canvas(width, height)
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(width, height)
  for (let y = 0; y < height; y++) {
    const v = y / height
    for (let x = 0; x < width; x++) {
      const u = x / width
      const phase = 2 * Math.PI * (2.65 * v - 0.36 * u + 0.21 * Math.sin(u * 4.7 + v * 2.5))
      const light = (Math.sin(phase) + 0.39 * Math.sin(phase * 2 + 0.8)) * (0.72 + u * 0.28)
      const offset = (y * width + x) * 4
      const tone = light < 0 ? 0 : 255
      image.data[offset] = image.data[offset + 1] = image.data[offset + 2] = tone
      const strength = neutral ? 22 : light < 0 ? 49 : 24
      image.data[offset + 3] = Math.abs(light) * strength
    }
  }
  ctx.putImageData(image, 0, 0)
  newsFabric.set(neutral, canvas)
  return canvas
}

/**
 * AItalia News slide: the whole slide takes the colour of its area (green = left, white = centre, red = right),
 * so the three slides of an edition read like the Italian flag. Title = headline, subtitle = topic, body = text.
 */
export function drawNews(ctx: CanvasRenderingContext2D, r: NewsRenderInput, W: number, H: number, assets: NewsAssets) {
  const { brand, post, slide } = r
  const area = slide.news?.area ?? 'centro'
  const c = NEWS_AREAS[area]
  const A = safeArea(post, W, H)
  const cw = A.right - A.left

  const g = ctx.createLinearGradient(0, 0, W * 0.5, H)
  g.addColorStop(0, c.bg2)
  g.addColorStop(1, c.bg)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  ctx.drawImage(flagFabric(area === 'centro', assets), 0, 0, W, H)

  const ts = (o: Partial<TextStyle> & { size: number }): TextStyle => ({ family: brand.fontBody, weight: 400, color: c.fg, accent: c.accent, maxWidth: cw, lineHeight: 1.3, ...o })

  // header: page name · date, then the three-colour progress strip
  let y = A.top
  ctx.font = `800 30px "${brand.fontTitle}"`
  ctx.fillStyle = c.fg
  ctx.textBaseline = 'middle'
  const logo = assets.logo
  if (logo) {
    ctx.fillStyle = '#ffffff'
    roundRect(ctx, A.left, y - 12, 72, 72, 12); ctx.fill()
    ctx.drawImage(logo, A.left + 4, y - 8, 64, 64)
  }
  ctx.fillStyle = c.fg
  ctx.fillText(brand.name || 'AItalia News', A.left + (logo ? 92 : 0), y + 20)
  const date = newsDate(slide.news?.data ?? post.date)
  if (date) {
    ctx.font = `600 26px "${brand.fontBody}"`
    ctx.fillStyle = c.muted
    ctx.textAlign = 'right'
    ctx.fillText(date, A.right, y + 20)
    ctx.textAlign = 'left'
  }
  ctx.textBaseline = 'alphabetic'
  y += 86
  const order = ['sinistra', 'centro', 'destra'] as const
  const segW = (cw - 20) / 3
  order.forEach((a, i) => {
    // the three flag colours; the current slide is thicker and outlined, so it stands out even on its own colour
    const on = a === area
    const h = on ? 16 : 10
    ctx.fillStyle = NEWS_AREAS[a].bg2
    ctx.globalAlpha = on ? 1 : 0.55
    roundRect(ctx, A.left + i * (segW + 10), y + (16 - h) / 2, segW, h, h / 2)
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.strokeStyle = on ? (area === 'centro' ? '#16181d' : '#ffffff') : area === 'centro' ? '#00000026' : '#ffffff66'
    ctx.lineWidth = on ? 3 : 1.5
    ctx.stroke()
  })
  y += 52

  // area pill
  ctx.font = `800 28px "${brand.fontBody}"`
  ;(ctx as unknown as { letterSpacing: string }).letterSpacing = '3px'
  const pill = c.label.toUpperCase()
  const pw = ctx.measureText(pill).width + 52
  ctx.fillStyle = area === 'centro' ? '#16181d' : '#ffffff'
  roundRect(ctx, A.left, y, pw, 56, 28)
  ctx.fill()
  ctx.fillStyle = area === 'centro' ? '#ffffff' : c.bg
  ctx.textBaseline = 'middle'
  ctx.fillText(pill, A.left + 26, y + 29)
  ;(ctx as unknown as { letterSpacing: string }).letterSpacing = '0px'
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'right'
  ctx.font = `600 28px "${brand.fontBody}"`
  ctx.fillStyle = c.muted
  ctx.fillText(`${String(r.index + 1).padStart(2, '0')} / ${String(post.slides.length).padStart(2, '0')}`, A.right, y + 36)
  ctx.textAlign = 'left'
  y += 96

  // bottom block: sources, page handle, swipe hint
  const bottom = A.bottom
  const fonti = slide.news?.fonti ?? []
  const names = [...new Set(fonti.map((f) => f.testata).filter(Boolean))]
  const srcStyle = ts({ size: 26, weight: 600, color: c.muted, maxLines: 2 })
  const srcText = names.length ? `Fonti: ${names.join(' · ')}` : ''
  const srcH = srcText ? measureRich(ctx, srcText, srcStyle).height : 0
  const footY = bottom - 34
  const textBottom = footY - 30 - (srcH ? srcH + 26 : 0)
  if (srcText) {
    ctx.fillStyle = c.fg
    ctx.globalAlpha = 0.25
    ctx.fillRect(A.left, textBottom + 6, cw, 2)
    ctx.globalAlpha = 1
    drawRich(ctx, srcText, A.left, textBottom + 26, srcStyle)
  }
  ctx.font = `600 26px "${brand.fontBody}"`
  ctx.fillStyle = c.muted
  ctx.textBaseline = 'middle'
  if (brand.handle) ctx.fillText(brand.handle, A.left, footY + 14)
  if (!FORMATS[post.format].video && r.index < post.slides.length - 1) {
    ctx.font = `700 28px "${brand.fontBody}"`
    ctx.fillStyle = c.fg
    ctx.textAlign = 'right'
    ctx.fillText('Scorri  →', A.right, footY + 14)
    ctx.textAlign = 'left'
  }
  ctx.textBaseline = 'alphabetic'

  // topic, headline, accent bar, text (largest sizes that fit)
  if (slide.subtitle.trim()) {
    y += drawRich(ctx, slide.subtitle, A.left, y, ts({ size: 25, weight: 700, color: c.muted, maxLines: 1, upper: true, letterSpacing: 0.08 })) + 22
  }
  const room = textBottom - y
  let tSize = 78
  let bSize = 38
  const fits = () => {
    const th = measureRich(ctx, slide.title, ts({ family: brand.fontTitle, weight: 800, size: tSize, maxLines: 4, lineHeight: 1.08 })).height
    const bh = measureRich(ctx, slide.body, ts({ size: bSize, lineHeight: 1.38 })).height
    return th + 34 + 12 + 30 + bh <= room
  }
  // three paragraphs (fact, left reading, right reading) need more room than one: shrink title and text together
  while (!fits() && (tSize > 50 || bSize > 24)) {
    if (tSize > 50) tSize -= 2
    if (bSize > 24) bSize -= 1
  }
  y += drawRich(ctx, slide.title, A.left, y, ts({ family: brand.fontTitle, weight: 800, size: tSize, maxLines: 4, lineHeight: 1.08 })) + 34
  ctx.fillStyle = c.accent
  ctx.fillRect(A.left, y, 72, 5)
  y += 42
  drawRich(ctx, slide.body, A.left, y, ts({ size: bSize, lineHeight: 1.38, maxLines: Math.max(1, Math.floor((textBottom - y) / (bSize * 1.38))) }))
}

/** Opening and closing share a quiet paper background and the full approved logo. */
export function drawNewsFrame(ctx: CanvasRenderingContext2D, r: NewsRenderInput, W: number, H: number, assets: NewsAssets) {
  const { brand, post, slide } = r
  const A = safeArea(post, W, H)
  const cw = A.right - A.left
  const opening = slide.layout === 'cover'
  const scale = Math.min(1, (A.bottom - A.top) / 1190)
  const sy = (v: number) => A.top + v * scale
  const colors = ['#087e43', '#ffffff', '#ce292e']
  ctx.fillStyle = '#f7f6f2'; ctx.fillRect(0, 0, W, H)
  colors.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(i * W / 3, 0, W / 3, 18) })
  const text = (value: string, y: number, size: number, options: Partial<TextStyle> = {}) => drawRich(ctx, value, A.left, sy(y), {
    family: brand.fontBody, weight: 400, size: size * scale, color: '#18241f', accent: '#087e43',
    maxWidth: cw, lineHeight: 1.2, ...options,
  })
  const logo = assets.logo
  const logoSize = (opening ? 250 : 210) * scale
  if (logo) {
    const lw = logo.naturalWidth || logo.width
    const lh = logo.naturalHeight || logo.height
    ctx.save()
    roundRect(ctx, A.left, sy(0), logoSize, logoSize, 20); ctx.clip()
    const ratio = Math.min(logoSize / lw, logoSize / lh)
    ctx.drawImage(logo, A.left + (logoSize - lw * ratio) / 2, sy(0) + (logoSize - lh * ratio) / 2, lw * ratio, lh * ratio)
    ctx.restore()
  }
  ctx.textAlign = 'right'; ctx.textBaseline = 'top'
  ctx.fillStyle = '#647068'; ctx.font = `600 ${24 * scale}px "${brand.fontBody}"`
  ctx.fillText(newsDate(post.date), A.right, sy(14))
  ctx.fillText(`${String(r.index + 1).padStart(2, '0')} / ${String(post.slides.length).padStart(2, '0')}`, A.right, sy(55))
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'
  text(slide.subtitle || (opening ? 'COME LEGGERE IL POST' : 'RESTA NEL CONFRONTO'), 288, 23, { weight: 700, letterSpacing: 0.1, color: '#647068', maxLines: 1 })
  text(slide.title, 340, 86, { family: brand.fontTitle, weight: 800, lineHeight: 1.05, maxLines: 2 })
  text(slide.body, 560, 34, { color: '#46544b', maxLines: 4, lineHeight: 1.35 })
  const items: string[] = slide.items ?? (opening ? ['Verde · Sinistra', 'Bianco · Neutrale', 'Rosso · Destra'] : NEWS_ACTIONS)
  if (opening) {
    items.slice(0, 3).forEach((label, i) => {
      const y = sy(790 + i * 90)
      ctx.fillStyle = '#ffffff'; roundRect(ctx, A.left, y, cw, 74 * scale, 14); ctx.fill()
      ctx.fillStyle = colors[i]; roundRect(ctx, A.left + 18, y + 17 * scale, 8, 40 * scale, 4); ctx.fill()
      if (i === 1) { ctx.strokeStyle = '#cbd2cd'; ctx.lineWidth = 1; ctx.stroke() }
      drawRich(ctx, label, A.left + 48, y + 18 * scale, { family: brand.fontBody, weight: 600, size: 29 * scale, color: '#18241f', accent: '#087e43', maxWidth: cw - 70, maxLines: 1 })
    })
  } else {
    const actions = items.slice(0, 4)
    const gap = 16
    const width = (cw - gap * (actions.length - 1)) / Math.max(1, actions.length)
    actions.forEach((label, i) => {
      const x = A.left + i * (width + gap), y = sy(825)
      const neutral = i > 0 && i < actions.length - 1
      ctx.fillStyle = neutral ? colors[1] : i === 0 ? colors[0] : colors[2]
      roundRect(ctx, x, y, width, 130 * scale, 18); ctx.fill()
      ctx.strokeStyle = '#dce2dd'; ctx.lineWidth = 1; ctx.stroke()
      drawRich(ctx, label, x + 12, y + 46 * scale, { family: brand.fontBody, weight: 700, size: 31 * scale, color: neutral ? '#18241f' : '#ffffff', accent: '#ffffff', maxWidth: width - 24, maxLines: 1, align: 'center' })
    })
  }
  ctx.fillStyle = '#cbd2cd'; ctx.fillRect(A.left, A.bottom - 58, cw, 1)
  ctx.fillStyle = '#46544b'; ctx.font = `600 25px "${brand.fontBody}"`
  ctx.fillText(brand.handle, A.left, A.bottom - 12)
  ctx.textAlign = 'right'; ctx.fillText(opening ? 'Scopri le tre letture  →' : 'A domani, con nuove prospettive.', A.right, A.bottom - 12); ctx.textAlign = 'left'
}
