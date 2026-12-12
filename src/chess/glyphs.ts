import { getImage } from '../graphics'
import type { GlyphId, PlyNote } from '../types'

export const GLYPHS: Record<GlyphId, { sym: string; label: string; color: string; image?: string }> = {
  winner: { image: '/graphics/glyphs/winner.png', sym: '♛', label: 'Vincitore', color: '#e8b931' },
  loser: { image: '/graphics/glyphs/loser.png', sym: '⚑', label: 'Sconfitto', color: '#a99bff' },
  brilliant: { image: '/graphics/glyphs/brilliant.png', sym: '!!', label: 'Geniale', color: '#1baca6' },
  great: { sym: '!', label: 'Ottima', color: '#5c8bb0' },
  best: { image: '/graphics/glyphs/best.png', sym: '★', label: 'Migliore', color: '#81b64c' },
  forced: { image: '/graphics/glyphs/forced.png', sym: '□', label: 'Forzata', color: '#8d93a3' },
  mate: { image: '/graphics/glyphs/mate.png', sym: '#', label: 'Matto', color: '#e8b931' },
  interesting: { sym: '!?', label: 'Interessante', color: '#d77bb5' },
  inaccuracy: { image: '/graphics/glyphs/inaccuracy.png', sym: '?!', label: 'Mossa dubbia', color: '#f0c64a' },
  mistake: { sym: '?', label: 'Errore', color: '#f29a4a' },
  blunder: { image: '/graphics/glyphs/blunder.png', sym: '??', label: 'Errore grave', color: '#e4473a' },
}

export const GLYPH_IDS = ['brilliant', 'best', 'inaccuracy', 'blunder', 'forced', 'mate'] as GlyphId[]

/** Glyph to show after a move: explicit choice, otherwise automatic "#" on checkmate. */
export function glyphFor(note: PlyNote | undefined, san: string | undefined): GlyphId | null {
  if (note?.glyph === '') return null
  if (note?.glyph) return note.glyph
  return san?.includes('#') ? 'mate' : null
}

/** Shared renderer for board badges and move captions. */
export function drawGlyph(ctx: CanvasRenderingContext2D, id: GlyphId, x: number, y: number, size: number) {
  const g = GLYPHS[id]
  const image = getImage(g.image)
  if (image) { ctx.drawImage(image, x, y, size, size); return }
  ctx.save()
  ctx.beginPath()
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2)
  ctx.fillStyle = g.color
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.font = `800 ${size * 0.48}px Inter`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(g.sym, x + size / 2, y + size * 0.53)
  ctx.restore()
}
