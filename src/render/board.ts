import { getImage, BOARD_TEXTURES } from '../graphics'
import { Chess, type Move } from 'chess.js'
import type { Arrow, BoardTheme, GlyphId, Highlight } from '../types'
import { drawGlyph } from '../chess/glyphs'
import { ARROW_COLORS } from '../defaults'
import { coordsOf, FILES, parsePlacement } from '../chess/game'
import type { PieceImages } from '../chess/pieces'

export interface BoardDrawOpts {
  x: number
  y: number
  size: number
  fen: string
  theme: BoardTheme
  pieces?: PieceImages
  flipped?: boolean
  coords?: boolean
  border?: boolean
  font?: string
  lastMove?: { from: string; to: string } | null
  highlights?: Highlight[]
  arrows?: Arrow[]
  /** animate `move` (from move.before to move.after); t in 0..1 */
  anim?: { move: Move; t: number } | null
  /** fade-in factor for annotations (0..1) */
  noteAlpha?: number
  selected?: string | null
  targets?: string[]
  hidden?: string | null
  ghost?: { code: string; x: number; y: number } | null
  /** move symbol badge on a square (alpha 0..1 also drives a small pop-in) */
  winner?: 'w' | 'b' | ''
  glyph?: { square: string; id: GlyphId; alpha?: number } | null
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

const hexA = (hex: string, a: number) => {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

export function drawBoard(ctx: CanvasRenderingContext2D, o: BoardDrawOpts) {
  const { x, y, size, theme } = o
  const sq = size / 8
  const flip = !!o.flipped
  const pos = (sqName: string) => {
    const { col, row } = coordsOf(sqName)
    const c = flip ? 7 - col : col
    const r = flip ? 7 - row : row
    return { px: x + c * sq, py: y + r * sq }
  }
  const center = (sqName: string) => {
    const p = pos(sqName)
    return { cx: p.px + sq / 2, cy: p.py + sq / 2 }
  }

  ctx.save()
  // frame / shadow
  const radius = o.border ? size * 0.012 : 0
  if (o.border) {
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.45)'
    ctx.shadowBlur = size * 0.04
    ctx.shadowOffsetY = size * 0.012
    ctx.fillStyle = theme.dark
    roundRect(ctx, x, y, size, size, radius)
    ctx.fill()
    ctx.restore()
  }
  ctx.save()
  roundRect(ctx, x, y, size, size, radius)
  ctx.clip()

  // squares
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? theme.light : theme.dark
      ctx.fillRect(x + c * sq, y + r * sq, Math.ceil(sq), Math.ceil(sq))
      if (theme.texture === 'cosmic') {
        const texture = getImage(BOARD_TEXTURES[(r + c) % 2])
        if (texture) ctx.drawImage(texture, x + c * sq, y + r * sq, Math.ceil(sq), Math.ceil(sq))
      }
    }

  // last move
  if (o.lastMove) {
    ctx.fillStyle = 'rgba(232, 196, 40, 0.42)'
    for (const s of [o.lastMove.from, o.lastMove.to]) {
      const p = pos(s)
      ctx.fillRect(p.px, p.py, sq, sq)
    }
  }
  const na = o.noteAlpha ?? 1
  for (const h of o.highlights ?? []) {
    const p = pos(h.square)
    ctx.fillStyle = hexA(ARROW_COLORS[h.color], 0.55 * na)
    ctx.fillRect(p.px, p.py, sq, sq)
  }
  if (o.selected) {
    const p = pos(o.selected)
    ctx.fillStyle = 'rgba(20, 85, 30, 0.5)'
    ctx.fillRect(p.px, p.py, sq, sq)
  }

  // coordinates
  if (o.coords) {
    ctx.font = `600 ${Math.round(sq * 0.18)}px "${o.font ?? 'Inter'}"`
    for (let i = 0; i < 8; i++) {
      const file = flip ? FILES[7 - i] : FILES[i]
      const rank = flip ? i + 1 : 8 - i
      // files on bottom row
      ctx.fillStyle = (7 + i) % 2 === 0 ? theme.dark : theme.light
      ctx.textAlign = 'right'
      ctx.textBaseline = 'bottom'
      ctx.fillText(file, x + (i + 1) * sq - sq * 0.06, y + size - sq * 0.03)
      // ranks on left column
      ctx.fillStyle = i % 2 === 0 ? theme.dark : theme.light
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.fillText(String(rank), x + sq * 0.06, y + i * sq + sq * 0.05)
    }
  }

  // pieces
  const anim = o.anim
  const grid = parsePlacement(anim ? anim.move.before : o.fen)
  const moving: { code: string; from: string; to: string }[] = []
  let captured: string | null = null
  if (anim) {
    const m = anim.move
    const color = m.color
    moving.push({ code: color + m.piece.toUpperCase(), from: m.from, to: m.to })
    const rank = color === 'w' ? '1' : '8'
    if (m.flags.includes('k')) moving.push({ code: color + 'R', from: 'h' + rank, to: 'f' + rank })
    if (m.flags.includes('q')) moving.push({ code: color + 'R', from: 'a' + rank, to: 'd' + rank })
    if (m.flags.includes('e')) captured = m.to[0] + m.from[1]
    else if (m.captured) captured = m.to
  }
  const skip = new Set(moving.map((mv) => mv.from))
  const drawPiece = (code: string, px: number, py: number, alpha = 1) => {
    const img = o.pieces?.[code]
    if (!img) return
    ctx.globalAlpha = alpha
    ctx.drawImage(img, px, py, sq, sq)
    ctx.globalAlpha = 1
  }
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++) {
      const code = grid[r][c]
      if (!code) continue
      const name = FILES[c] + (8 - r)
      if (skip.has(name) || name === o.hidden) continue
      const p = pos(name)
      if (anim && name === captured) drawPiece(code, p.px, p.py, 1 - ease(anim.t))
      else drawPiece(code, p.px, p.py)
    }

  // legal targets
  for (const t of o.targets ?? []) {
    const { cx, cy } = center(t)
    ctx.fillStyle = 'rgba(20, 85, 30, 0.45)'
    ctx.beginPath()
    ctx.arc(cx, cy, sq * 0.15, 0, Math.PI * 2)
    ctx.fill()
  }

  if (anim) {
    const t = ease(anim.t)
    for (const mv of moving) {
      const a = pos(mv.from)
      const b = pos(mv.to)
      drawPiece(mv.code, a.px + (b.px - a.px) * t, a.py + (b.py - a.py) * t)
    }
  }
  ctx.restore()

  // arrows (not clipped so heads can touch edges)
  for (const ar of o.arrows ?? []) drawArrow(ctx, center(ar.from), center(ar.to), sq, ARROW_COLORS[ar.color], na, ar.from, ar.to)

  const badges = o.glyph ? [o.glyph] : []
  if (!o.anim) {
    let winner = o.winner
    if (winner === undefined) {
      try {
        const chess = new Chess(o.fen)
        if (chess.isCheckmate()) winner = chess.turn() === 'w' ? 'b' : 'w'
      } catch { /* Edited positions can be incomplete. */ }
    }
    if (winner) {
      for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
        const code = grid[row][col]
        if (code === 'wK' || code === 'bK') {
          const square = FILES[col] + (8 - row)
          const previous = badges.findIndex(badge => badge.square === square)
          if (previous >= 0) badges.splice(previous, 1)
          badges.push({ square, id: code[0] === winner ? 'winner' : 'loser', alpha: o.noteAlpha ?? 1 })
        }
      }
    }
  }
  for (const badge of badges) {
    if ((badge.alpha ?? 1) <= 0) continue
    const a = badge.alpha ?? 1
    const p = pos(badge.square)
    const rad = sq * 0.25 * (0.6 + 0.4 * Math.min(1, a * 1.2))
    const cx = Math.min(p.px + sq * 0.86, x + size - rad - 2)
    const cy = Math.max(p.py + sq * 0.14, y + rad + 2)
    ctx.save()
    ctx.globalAlpha = a
    ctx.shadowColor = 'rgba(0,0,0,0.45)'
    ctx.shadowBlur = sq * 0.08
    drawGlyph(ctx, badge.id, cx - rad, cy - rad, rad * 2)
    ctx.restore()
  }

  if (o.ghost) {
    const img = o.pieces?.[o.ghost.code]
    if (img) ctx.drawImage(img, o.ghost.x - sq / 2, o.ghost.y - sq / 2, sq, sq)
  }
  ctx.restore()
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  a: { cx: number; cy: number },
  b: { cx: number; cy: number },
  sq: number,
  color: string,
  alpha: number,
  from: string,
  to: string,
) {
  if (from === to) return
  const df = Math.abs(from.charCodeAt(0) - to.charCodeAt(0))
  const dr = Math.abs(Number(from[1]) - Number(to[1]))
  const pts = [{ x: a.cx, y: a.cy }]
  if ((df === 1 && dr === 2) || (df === 2 && dr === 1)) {
    // knight: go along the longer axis first
    const dx = Math.abs(b.cx - a.cx)
    const dy = Math.abs(b.cy - a.cy)
    pts.push(dy > dx ? { x: a.cx, y: b.cy } : { x: b.cx, y: a.cy })
  }
  pts.push({ x: b.cx, y: b.cy })
  const w = sq * 0.17
  const headL = sq * 0.45
  const headW = sq * 0.48
  const last = pts[pts.length - 1]
  const prev = pts[pts.length - 2]
  const ang = Math.atan2(last.y - prev.y, last.x - prev.x)
  const tip = { x: last.x - Math.cos(ang) * sq * 0.08, y: last.y - Math.sin(ang) * sq * 0.08 }
  const base = { x: tip.x - Math.cos(ang) * headL, y: tip.y - Math.sin(ang) * headL }
  // shorten start a bit
  const sAng = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x)
  pts[0] = { x: pts[0].x + Math.cos(sAng) * sq * 0.2, y: pts[0].y + Math.sin(sAng) * sq * 0.2 }

  ctx.save()
  ctx.globalAlpha = 0.82 * alpha
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = w
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length - 1; i++) ctx.lineTo(pts[i].x, pts[i].y)
  ctx.lineTo(base.x, base.y)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(tip.x, tip.y)
  ctx.lineTo(base.x + Math.cos(ang + Math.PI / 2) * headW / 2, base.y + Math.sin(ang + Math.PI / 2) * headW / 2)
  ctx.lineTo(base.x + Math.cos(ang - Math.PI / 2) * headW / 2, base.y + Math.sin(ang - Math.PI / 2) * headW / 2)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  if (r <= 0) ctx.rect(x, y, w, h)
  else ctx.roundRect(x, y, w, h, r)
}
