/** Rich text on canvas. `*testo*` = accent color. Supports \n. */

export interface TextStyle {
  family: string
  weight: number
  size: number
  lineHeight?: number // multiplier
  color: string
  accent: string
  align?: 'left' | 'center'
  maxWidth: number
  maxLines?: number
  upper?: boolean
  letterSpacing?: number
}

interface Word { text: string; accent: boolean; w: number; space: number }

const fontOf = (s: TextStyle, size = s.size) => `${s.weight} ${size}px "${s.family}"`

function layout(ctx: CanvasRenderingContext2D, raw: string, s: TextStyle, size: number) {
  ctx.font = fontOf(s, size)
  if ('letterSpacing' in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${(s.letterSpacing ?? 0) * size}px`
  const text = s.upper ? raw.toUpperCase() : raw
  const spaceW = ctx.measureText(' ').width
  const lines: Word[][] = []
  for (const para of text.split('\n')) {
    // tokenize keeping accent state across words
    let accent = false
    const words: Word[] = []
    for (const token of para.split(/(\*)/)) {
      if (token === '*') {
        accent = !accent
        continue
      }
      const parts = token.split(' ')
      parts.forEach((p, i) => {
        if (p === '') {
          if (i > 0 && words.length) words[words.length - 1].space = spaceW
          return
        }
        if (i > 0 && words.length) words[words.length - 1].space = spaceW
        words.push({ text: p, accent, w: ctx.measureText(p).width, space: 0 })
      })
    }
    let line: Word[] = []
    let lw = 0
    for (const w of words) {
      const prevSpace = line.length ? line[line.length - 1].space : 0
      if (line.length && lw + prevSpace + w.w > s.maxWidth) {
        lines.push(line)
        line = []
        lw = 0
      }
      lw += (line.length ? line[line.length - 1].space : 0) + w.w
      line.push({ ...w })
    }
    lines.push(line)
  }
  return lines
}

const lineWidth = (line: Word[]) => line.reduce((a, w, i) => a + w.w + (i < line.length - 1 ? w.space : 0), 0)

/** Shrinks the font until text fits `maxLines`. Returns the size used. */
export function fitSize(ctx: CanvasRenderingContext2D, text: string, s: TextStyle, minSize = s.size * 0.5) {
  let size = s.size
  if (!s.maxLines) return size
  while (size > minSize) {
    const lines = layout(ctx, text, s, size)
    if (lines.length <= s.maxLines && lines.every((l) => lineWidth(l) <= s.maxWidth + 1)) break
    size -= Math.max(1, size * 0.05)
  }
  return size
}

export function measureRich(ctx: CanvasRenderingContext2D, text: string, s: TextStyle) {
  if (!text.trim()) return { height: 0, size: s.size }
  const size = fitSize(ctx, text, s)
  const lines = layout(ctx, text, s, size)
  const n = s.maxLines ? Math.min(lines.length, s.maxLines) : lines.length
  return { height: n * size * (s.lineHeight ?? 1.2), size }
}

/** Draws text with top at y. Returns drawn height. */
export function drawRich(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, s: TextStyle): number {
  if (!text.trim()) return 0
  const size = fitSize(ctx, text, s)
  let lines = layout(ctx, text, s, size)
  if (s.maxLines && lines.length > s.maxLines) lines = lines.slice(0, s.maxLines)
  const lh = size * (s.lineHeight ?? 1.2)
  ctx.save()
  ctx.font = fontOf(s, size)
  if ('letterSpacing' in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${(s.letterSpacing ?? 0) * size}px`
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  lines.forEach((line, i) => {
    const w = lineWidth(line)
    let cx = s.align === 'center' ? x + (s.maxWidth - w) / 2 : x
    const by = y + i * lh + size * 0.9 + (lh - size) / 2
    for (const word of line) {
      ctx.fillStyle = word.accent ? s.accent : s.color
      ctx.fillText(word.text, cx, by)
      cx += word.w + word.space
    }
  })
  ctx.restore()
  return lines.length * lh
}

export async function ensureFonts(families: string[]) {
  if (!('fonts' in document)) return
  await Promise.all(
    families.flatMap((f) => [400, 600, 700, 800].map((w) => document.fonts.load(`${w} 40px "${f}"`).catch(() => null))),
  )
}
