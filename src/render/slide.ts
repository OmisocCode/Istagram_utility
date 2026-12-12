import { drawCountdown, drawLunarBackdrop } from './tactic'
import type { Brand, GlyphId, Notation, Post, Rubrica, Slide } from '../types'
import { GLYPHS, glyphFor, drawGlyph } from '../chess/glyphs'
import { FORMATS } from '../types'
import { drawNews, drawNewsFrame, type NewsAssets } from './news.ts'
import { computeLine, moveNumberLabel } from '../chess/game'
import type { PieceImages } from '../chess/pieces'
import { drawBoard, roundRect } from './board'
import { drawRich, measureRich, type TextStyle } from './text'
import type { SceneState } from './timeline'

export interface RenderInput {
  brand: Brand
  rubrica: Rubrica
  post: Post
  slide: Slide
  index: number
  pieces?: PieceImages
  scene?: SceneState | null // video playback state
  safeZones?: boolean
}

import { WS } from '../workspace'
import { RUBRICA_FRAMES, getImage, coverArtwork, RUBRICA_LOGOS, FOOTER_SYMBOL, CLOSING_LOGO } from '../graphics'
export { getImage, preloadImage } from '../graphics'

const IT: Record<string, string> = { K: 'R', Q: 'D', R: 'T', B: 'A', N: 'C' }
export const sanLabel = (san: string, notation: Notation) => (notation === 'it' ? san.replace(/[KQRBN]/g, (c) => IT[c]) : san)

function safeArea(post: Post, W: number, H: number) {
  const pad = Math.round(W * 0.074)
  if (post.format === 'reel') return { top: 230, bottom: H - 440, left: pad, right: W - pad - 40, pad }
  if (post.format === 'story') return { top: 250, bottom: H - 270, left: pad, right: W - pad, pad }
  return { top: pad, bottom: H - pad, left: pad, right: W - pad, pad }
}

/** Browser side of the shared AItalia News renderer (the server passes @napi-rs/canvas equivalents). */
const newsAssets = (brand: Brand): NewsAssets => ({
  logo: getImage(brand.logo),
  canvas: (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }),
})

export function renderSlide(ctx: CanvasRenderingContext2D, r: RenderInput) {
  const { brand, rubrica, post, slide } = r
  const { w: W, h: H } = FORMATS[post.format]
  const video = !!r.scene
  const A = safeArea(post, W, H)
  const cw = A.right - A.left
  const accent = rubrica.color

  ctx.save()
  ctx.textBaseline = 'alphabetic'

  if (WS.news && (slide.layout === 'cover' || slide.layout === 'cta')) {
    drawNewsFrame(ctx, { brand, post, slide, index: r.index }, W, H, newsAssets(brand))
    if (r.safeZones) drawSafeZones(ctx, post, W, H)
    ctx.restore()
    return
  }

  if (slide.layout === 'news') {
    drawNews(ctx, { brand, post, slide, index: r.index }, W, H, newsAssets(brand))
    if (r.safeZones) drawSafeZones(ctx, post, W, H)
    ctx.restore()
    return
  }

  // ---------- background ----------
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H)
  g.addColorStop(0, brand.bg2)
  g.addColorStop(1, brand.bg)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W, 0, 0, W, 0, W * 0.9)
  glow.addColorStop(0, accent + '38')
  glow.addColorStop(1, accent + '00')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)
  const bgImg = getImage(slide.bgImage)
  if (bgImg) {
    const s = Math.max(W / bgImg.naturalWidth, H / bgImg.naturalHeight)
    const iw = bgImg.naturalWidth * s
    const ih = bgImg.naturalHeight * s
    ctx.drawImage(bgImg, (W - iw) / 2, (H - ih) / 2, iw, ih)
    const ov = ctx.createLinearGradient(0, 0, 0, H)
    ov.addColorStop(0, `rgba(0,0,0,${slide.bgOverlay * 0.7})`)
    ov.addColorStop(1, `rgba(0,0,0,${Math.min(1, slide.bgOverlay * 1.3)})`)
    ctx.fillStyle = ov
    ctx.fillRect(0, 0, W, H)
  }

  if (slide.tacticReel && post.format === 'reel') {
    const b = slide.board
    const line = computeLine(b.startFen, b.moves)
    const initial = Math.min(slide.playFrom ?? b.ply, line.fens.length - 1)
    const state = r.scene
    const challenge = !state || state.challengeTime != null
    const side = line.fens[initial].split(' ')[1] === 'w' ? 'bianco' : 'nero'
    const rating = post.source?.rating
    ctx.textAlign = 'center'
    ctx.fillStyle = accent; ctx.font = `700 40px "${brand.fontBody}"`
    drawLunarBackdrop(ctx)
    const logo = getImage(RUBRICA_LOGOS.chessolve)
    if (logo) ctx.drawImage(logo, 355, 138, 330, 165)
    else ctx.fillText(rubrica.name, 520, 270)
    ctx.fillStyle = brand.fg; ctx.font = `700 42px "${brand.fontBody}"`
    ctx.fillText(rating ? `Tattica da giocatori ${Math.round(rating / 100) * 100} ELO` : 'Trova la mossa vincente', 520, 345, 880)
    ctx.font = `500 34px "${brand.fontBody}"`
    ctx.fillText(challenge ? `Mossa al ${side} · Trova la mossa vincente` : 'Soluzione', 520, 410, 880)
    const last = state?.lastMove
    drawBoard(ctx, {
      x: 100, y: 460, size: 800, fen: state?.fen ?? line.fens[initial],
      theme: brand.boardTheme, pieces: r.pieces, flipped: b.flipped, coords: brand.coords,
      border: brand.boardBorder, font: brand.fontBody,
      lastMove: b.showLastMove ? last ?? (initial > 0 ? line.moves[initial - 1] : null) : null,
      anim: state?.anim, noteAlpha: state?.noteAlpha,
      arrows: challenge ? [] : state?.note?.arrows, highlights: challenge ? [] : state?.note?.highlights,
      glyph: !challenge && !state?.anim && last && state?.note?.glyph
        ? { square: last.to, id: state.note.glyph, alpha: state.noteAlpha } : null,
    })
    if (challenge) {
      drawCountdown(ctx, state?.challengeTime ?? 0, accent)
      if ((state?.challengeTime ?? 0) < 4) {
        ctx.fillStyle = brand.muted; ctx.font = `500 30px "${brand.fontBody}"`
        ctx.fillText('Osserva la posizione…', 520, 1380)
      }
    } else {
      ctx.fillStyle = accent; ctx.font = `700 48px "${brand.fontBody}"`
      ctx.fillText(sanLabel(state?.moveLabel ?? '', brand.notation), 520, 1380)
    }
    ctx.fillStyle = brand.muted; ctx.font = `500 24px "${brand.fontBody}"`
    ctx.fillText(brand.handle, 520, 1460)
    if (r.safeZones) drawSafeZones(ctx, post, W, H)
    ctx.restore()
    return
  }

  // rubriche with their own logo (chesSolve, chesStrategy) share the starry background, progress bar and logo header
  const tpl = rubrica.template === 'chessolve' || rubrica.template === 'chesstrategy' || rubrica.template === 'chessmatch' ? rubrica.template : ['chessolve', 'tattiche'].includes(rubrica.id) ? 'chessolve' : ['chesstrategy', 'partite'].includes(rubrica.id) ? 'chesstrategy' : ''
  const branded = !!RUBRICA_LOGOS[tpl]
  if (branded) {
    ctx.save()
    for (let i = 0; i < 58; i++) {
      const sx = ((i * 293 + 47) % 1080) / 1080 * W
      const sy = ((i * 419 + 71) % 1350) / 1350 * H
      ctx.fillStyle = i % 5 === 0 ? '#e9c97066' : '#c4b6ff33'
      ctx.beginPath(); ctx.arc(sx, sy, i % 5 === 0 ? 2.4 : 1.3, 0, Math.PI * 2); ctx.fill()
    }
    const gap = 10, count = post.slides.length
    const segment = (cw - gap * (count - 1)) / count
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = i === r.index ? '#e9c970' : '#b4a0f533'
      roundRect(ctx, A.left + i * (segment + gap), A.top - 26, segment, 4, 2); ctx.fill()
    }
    ctx.restore()
  }

  // ---------- header: rubrica badge + page ----------
  const badgeH = branded ? 140 : 58
  ctx.font = `700 26px "${brand.fontBody}"`
  ;(ctx as unknown as { letterSpacing: string }).letterSpacing = '2px'
  const label = `${rubrica.emoji}  ${rubrica.name.toUpperCase()}`
  const bw = ctx.measureText(label).width + 48
  const rubricaLogo = branded ? getImage(RUBRICA_LOGOS[tpl]) : null
  if (rubricaLogo) {
    const width = badgeH * rubricaLogo.naturalWidth / rubricaLogo.naturalHeight
    ctx.drawImage(rubricaLogo, A.left, A.top, width, badgeH)
  } else {
  ctx.fillStyle = accent
  roundRect(ctx, A.left, A.top, bw, badgeH, badgeH / 2)
  ctx.fill()
  ctx.fillStyle = contrastOn(accent)
  ctx.textBaseline = 'middle'
  ctx.fillText(label, A.left + 24, A.top + badgeH / 2 + 1)
  }
  const total = post.slides.length
  if (!FORMATS[post.format].video && total > 1) {
    ctx.font = `600 26px "${brand.fontBody}"`
    ctx.fillStyle = brand.muted
    ctx.textAlign = 'right'
    ctx.fillText(`${r.index + 1}/${total}`, A.right, A.top + badgeH / 2 + 1)
    ctx.textAlign = 'left'
  }
  ;(ctx as unknown as { letterSpacing: string }).letterSpacing = '0px'
  ctx.textBaseline = 'alphabetic'

  // ---------- footer ----------
  const footerH = brand.footer ? 54 : 0
  if (brand.footer) drawFooter(ctx, r, A, W)

  const top = A.top + badgeH + 40
  const bottom = A.bottom - footerH - (footerH ? 24 : 0)

  // ---------- board data ----------
  const b = slide.board
  const line = computeLine(b.startFen, b.moves)
  const sc = r.scene
  const ply = Math.min(sc ? sc.ply : b.ply, line.fens.length - 1)
  const note = sc ? sc.note : b.notes[ply]
  const fen = sc ? sc.fen : line.fens[ply]
  const anim = sc?.anim ?? null
  const lastMv = sc ? (anim ? anim.move : sc.lastMove) : ply > 0 ? line.moves[ply - 1] : null
  const moveLabel = sc ? (sc.moveLabel ? sanLabel(sc.moveLabel, brand.notation) : '') : lastMv ? moveNumberLabel(b.startFen, ply, sanLabel(lastMv.san, brand.notation)) : ''

  const ts = (o: Partial<TextStyle> & { size: number }): TextStyle => ({
    family: brand.fontBody,
    weight: 400,
    color: brand.fg,
    accent,
    maxWidth: cw,
    lineHeight: 1.3,
    ...o,
  })
  const titleStyle = (size: number, maxLines: number, center = false): TextStyle =>
    ts({ family: brand.fontTitle, weight: 700, size, maxLines, lineHeight: 1.08, align: center ? 'center' : 'left' })

  const vertical = H / W > 1.5
  const bodyText = video && note?.comment ? note.comment : slide.body
  const glyph = !anim && lastMv ? glyphFor(note, lastMv.san) : null

  if (RUBRICA_FRAMES[tpl]) {
    // Stretch only the central section: preserve the supplied header and footer proportions.
    const frame = getImage(RUBRICA_FRAMES[tpl])
    const scale = W / 1254
    const fy = post.format === 'reel' ? 180 : post.format === 'story' ? 180 : 0
    const fh = H - fy - (post.format === 'reel' ? 360 : post.format === 'story' ? 200 : 0)
    const capTop = 185 * scale, capBottom = 185 * scale
    ctx.fillStyle = '#020c1c'; ctx.fillRect(0, 0, W, H)
    if (frame) {
      ctx.drawImage(frame, 0, 0, 1254, 185, 0, fy, W, capTop)
      ctx.drawImage(frame, 0, 185, 1254, 884, 0, fy + capTop, W, fh - capTop - capBottom)
      ctx.drawImage(frame, 0, 1069, 1254, 185, 0, fy + fh - capBottom, W, capBottom)
      if (tpl === 'chessmatch') drawMatchHeader(ctx, post.match ?? 1, brand, scale, fy)
    }
    const left = 24 * scale, right = W - 24 * scale
    const innerTop = fy + capTop + 12 * scale
    const innerBottom = fy + fh - capBottom - 12 * scale
    const area = { left, right, top: innerTop, bottom: innerBottom, pad: left }
    const width = right - left
    const style = (o: Partial<TextStyle> & { size: number }): TextStyle => ({ ...ts(o), maxWidth: width })
    const heading = (size: number, maxLines: number, center = false): TextStyle => ({ ...titleStyle(size, maxLines, center), maxWidth: width })
    ctx.save()
    ctx.beginPath(); ctx.rect(left, innerTop, width, innerBottom - innerTop); ctx.clip()
    if (slide.layout === 'themes') {
      drawThemes(ctx, r, area, innerTop, innerBottom, style, heading)
    } else if (slide.layout === 'versus') {
      drawVersus(ctx, r, area, innerTop, innerBottom, style, heading)
    } else if (slide.layout === 'facts') {
      drawFacts(ctx, r, area, innerTop + 20 * scale, innerBottom, style, heading)
    } else if (slide.layout === 'cta') {
      drawCta(ctx, r, area, innerTop, innerBottom, style, heading)
    } else if (slide.showBoard && slide.layout !== 'spoiler' && slide.layout !== 'text') {
      const title = heading(42 * scale, 2, true)
      const subtitle = style({ size: 26 * scale, color: brand.muted, maxLines: 2, align: 'center' })
      let y = innerTop
      if (slide.title.trim()) y += drawRich(ctx, slide.title, left, y, title) + 10 * scale
      if (slide.subtitle.trim()) y += drawRich(ctx, slide.subtitle, left, y, subtitle) + 10 * scale
      // Reserve only the tallest actual comment, consistently across the whole animation.
      const commentStyle = style({ size: 30 * scale, maxLines: 3, align: 'center' })
      const comments = [slide.body]
      const collectComments = (line: import('../types').LineData) => {
        for (const note of Object.values(line.notes)) comments.push(note.comment)
        for (const branches of Object.values(line.variations ?? {})) branches.forEach(collectComments)
      }
      if (slide.playFrom != null) collectComments(b)
      const commentHeight = Math.max(0, ...comments.filter(text => text.trim()).map(text => measureRich(ctx, text, commentStyle).height + 12 * scale))
      const hasComments = commentHeight > 0
      // chessMatch: a bar with medallion and name above and below the board (the players come from the "Sfidanti" slide)
      const matchPlayers = tpl === 'chessmatch' && slide.layout === 'boardFull' ? post.slides.find((s) => s.layout === 'versus')?.players ?? null : null
      const barH = matchPlayers ? 64 * scale : 0, barGap = matchPlayers ? 10 * scale : 0
      const size = Math.max(1, Math.min(width, innerBottom - y - commentHeight - 2 * (barH + barGap)))
      const by = y + barH + barGap + Math.max(0, (innerBottom - y - commentHeight - 2 * (barH + barGap) - size) / 2)
      if (matchPlayers) {
        const bx = left + (width - size) / 2
        const topWhite = b.flipped
        drawPlayerBar(ctx, r, bx, by - barGap - barH, size, barH, matchPlayers, topWhite, scale)
        drawPlayerBar(ctx, r, bx, by + size + barGap, size, barH, matchPlayers, !topWhite, scale)
      }
      drawBoard(ctx, {
        x: left + (width - size) / 2, y: by, size, fen,
        theme: brand.boardTheme, pieces: r.pieces, flipped: b.flipped,
        coords: brand.coords, border: brand.boardBorder, font: brand.fontBody,
        lastMove: b.showLastMove && lastMv ? { from: lastMv.from, to: lastMv.to } : null,
        arrows: anim ? [] : note?.arrows, highlights: anim ? [] : note?.highlights,
        anim, noteAlpha: sc?.noteAlpha ?? 1,
        winner: note?.winner,
          glyph: glyph && lastMv ? { square: lastMv.to, id: glyph, alpha: sc?.noteAlpha ?? 1 } : null,
      })
      if (hasComments) drawRich(ctx, bodyText, left, by + size + barGap + barH + 12 * scale, commentStyle)
    } else {
      // Storytelling, trivia and spoiler copy share the same framed text area.
      let y = innerTop + 28 * scale
      y += drawRich(ctx, slide.title, left, y, heading(64 * scale, 3)) + 30 * scale
      if (slide.subtitle.trim()) y += drawRich(ctx, slide.subtitle, left, y, style({ size: 34 * scale, color: brand.muted, maxLines: 3 })) + 26 * scale
      const remaining = innerBottom - y
      let fontSize = 40 * scale
      while (fontSize > 22 * scale && measureRich(ctx, bodyText, style({ size: fontSize, lineHeight: 1.4 })).height > remaining) fontSize -= 1
      drawRich(ctx, bodyText, left, y, style({ size: fontSize, lineHeight: 1.4, maxLines: Math.max(1, Math.floor(remaining / (fontSize * 1.4))) }))
    }
    ctx.restore()
    if (r.safeZones) drawSafeZones(ctx, post, W, H)
    ctx.restore()
    return
  }

  // ---------- layouts ----------
  const art = getImage(coverArtwork(slide))
  if (slide.layout === 'cover' && coverArtwork(slide)) {
    const available = bottom - top
    const artSize = Math.min(cw * 0.82, available * 0.55)
    let y = top + 10
    const title = titleStyle(vertical ? 104 : 88, 3)
    title.maxWidth = cw
    y += drawRich(ctx, slide.title, A.left, y, title) + 24
    if (slide.subtitle) y += drawRich(ctx, slide.subtitle, A.left, y, ts({ size: 34, color: brand.muted, maxLines: 2 })) + 20
    if (slide.body) y += drawRich(ctx, bodyText, A.left, y, ts({ size: 30, maxLines: 2 })) + 20
    const room = Math.max(0, Math.min(artSize, bottom - y))
    if (art && room > 0) {
      const scale = room / Math.max(art.naturalWidth, art.naturalHeight)
      const iw = art.naturalWidth * scale, ih = art.naturalHeight * scale
      ctx.drawImage(art, A.left + (cw - iw) / 2, bottom - ih, iw, ih)
    }
  } else if (slide.layout === 'versus') {
    drawVersus(ctx, r, A, top, bottom, ts, titleStyle)
  } else if (slide.layout === 'facts') {
    drawFacts(ctx, r, A, top, bottom, ts, titleStyle)
  } else if (slide.layout === 'themes') {
    drawThemes(ctx, r, A, top, bottom, ts, titleStyle)
  } else if (slide.layout === 'spoiler') {
    drawSpoiler(ctx, r, A, top, bottom, W, ts, titleStyle)
  } else if (slide.layout === 'text' || slide.layout === 'cta' || !slide.showBoard) {
    if (slide.layout === 'cta') drawCta(ctx, r, A, top, bottom, ts, titleStyle)
    else {
      let y = top + (vertical ? 60 : 20)
      y += drawRich(ctx, slide.title, A.left, y, titleStyle(slide.layout === 'cover' ? 112 : 88, 4))
      ctx.fillStyle = accent
      ctx.fillRect(A.left, y + 26, 110, 8)
      y += 70
      if (slide.subtitle) y += drawRich(ctx, slide.subtitle, A.left, y, ts({ size: 44, weight: 600, color: brand.muted, maxLines: 3 })) + 30
      drawRich(ctx, bodyText, A.left, y, ts({ size: vertical ? 44 : 40, maxLines: Math.floor((bottom - y) / ((vertical ? 44 : 40) * 1.3)) }))
    }
  } else {
    // flow layout: [title][subtitle][board][move row][body]
    const L = slide.layout
    const tStyle =
      L === 'cover' ? titleStyle(vertical ? 120 : 104, 3, false) : L === 'quiz' ? titleStyle(vertical ? 82 : 70, 2, true) : L === 'boardFull' ? titleStyle(54, 1) : titleStyle(vertical ? 76 : 64, 2)
    const sStyle = ts({ size: L === 'cover' ? 42 : 34, weight: 500, color: brand.muted, maxLines: 2, align: L === 'quiz' ? 'center' : 'left' })
    const bStyle = ts({ size: vertical ? 40 : 34, maxLines: L === 'boardFull' ? 2 : vertical ? 5 : 3, align: L === 'quiz' ? 'center' : 'left' })
    const gap = 30
    const blocks: { kind: string; h: number }[] = []
    if (slide.title.trim()) blocks.push({ kind: 'title', h: measureRich(ctx, slide.title, tStyle).height })
    if (slide.subtitle.trim()) blocks.push({ kind: 'subtitle', h: measureRich(ctx, slide.subtitle, sStyle).height })
    blocks.push({ kind: 'board', h: 0 })
    // animated slides always reserve the move row and the comment area (static preview and every video frame),
    // so the board keeps exactly the same size while the moves are shown
    const animated = slide.playFrom != null
    const showMoveRow = (animated && post.showMoveLabel) || (L === 'quiz' && slide.showTurn !== false && !video)
    if (showMoveRow) blocks.push({ kind: 'moveRow', h: 64 })
    const quizHint = L === 'quiz' && post.slides.length > 1 && r.index < post.slides.length - 1
    if (animated) blocks.push({ kind: 'body', h: (bStyle.maxLines ?? 2) * bStyle.size * (bStyle.lineHeight ?? 1.3) })
    else if (bodyText.trim()) blocks.push({ kind: 'body', h: measureRich(ctx, bodyText, bStyle).height })
    else if (quizHint) blocks.push({ kind: 'hint', h: 44 })
    const fixed = blocks.reduce((a, x) => a + x.h, 0) + gap * (blocks.length - 1)
    const maxBoard = L === 'cover' ? cw * (vertical ? 0.9 : 0.74) : L === 'boardFull' ? Math.min(W - A.pad, cw + A.pad * 0.8) : cw
    const boardSize = Math.max(280, Math.min(maxBoard, bottom - top - fixed))
    blocks.find((x) => x.kind === 'board')!.h = boardSize
    const totalH = fixed + boardSize
    let y = L === 'cover' ? top + 10 : top + Math.max(0, (bottom - top - totalH) / 2)
    for (const blk of blocks) {
      if (blk.kind === 'title') drawRich(ctx, slide.title, A.left, y, tStyle)
      if (blk.kind === 'subtitle') drawRich(ctx, slide.subtitle, A.left, y, sStyle)
      if (blk.kind === 'body') drawRich(ctx, bodyText, A.left, y, bStyle)
      if (blk.kind === 'hint') {
        ctx.font = `700 34px "${brand.fontBody}"`
        ctx.fillStyle = accent
        ctx.textAlign = 'center'
        ctx.fillText(rubrica.template === 'chessolve' || rubrica.id === 'chessolve' ? 'Scorri per indizi e soluzione  →' : 'Soluzione nella prossima slide  →', A.left + cw / 2, y + 34)
        ctx.textAlign = 'left'
      }
      if (blk.kind === 'board') {
        const bx = L === 'boardFull' ? (W - boardSize) / 2 - (post.format === 'reel' ? 20 : 0) : A.left + (cw - boardSize) / 2
        // cover: board anchored to the bottom, above the footer
        if (L === 'cover') y = Math.max(y, bottom - boardSize - (blocks.length - 1 - blocks.indexOf(blk)) * gap - blocks.slice(blocks.indexOf(blk) + 1).reduce((a, x) => a + x.h, 0))
        drawBoard(ctx, {
          x: bx,
          y,
          size: boardSize,
          fen,
          theme: brand.boardTheme,
          pieces: r.pieces,
          flipped: b.flipped,
          coords: brand.coords,
          border: brand.boardBorder,
          font: brand.fontBody,
          lastMove: b.showLastMove && lastMv ? { from: lastMv.from, to: lastMv.to } : null,
          arrows: anim ? [] : note?.arrows,
          highlights: anim ? [] : note?.highlights,
          anim,
          noteAlpha: r.scene?.noteAlpha ?? 1,
          winner: note?.winner,
          glyph: glyph && lastMv ? { square: lastMv.to, id: glyph, alpha: r.scene?.noteAlpha ?? 1 } : null,
        })
      }
      if (blk.kind === 'moveRow') drawMoveRow(ctx, r, A.left, y, cw, fen, moveLabel, L === 'quiz', glyph)
      y += blk.h + gap
    }
  }

  if ((slide.layout === 'cover' || slide.layout === 'spoiler' || slide.layout === 'versus') && !FORMATS[post.format].video && r.index < post.slides.length - 1) {
    ctx.font = `700 30px "${brand.fontBody}"`
    ctx.fillStyle = brand.fg
    ctx.textAlign = 'right'
    ctx.fillText('Scorri  →', A.right, A.bottom - 14)
    ctx.textAlign = 'left'
  }

  if (r.safeZones) drawSafeZones(ctx, post, W, H)
  ctx.restore()
}

function drawMoveRow(
  ctx: CanvasRenderingContext2D,
  r: RenderInput,
  x: number,
  y: number,
  cw: number,
  fen: string,
  label: string,
  quiz: boolean,
  glyph: GlyphId | null = null,
) {
  const { brand, rubrica } = r
  const h = 64
  if (quiz && !r.scene) {
    const white = fen.split(' ')[1] === 'w'
    const text = white ? 'Muove il bianco' : 'Muove il nero'
    ctx.font = `700 32px "${brand.fontBody}"`
    const tw = ctx.measureText(text).width
    const total = tw + 70
    const sx = x + (cw - total) / 2
    ctx.beginPath()
    ctx.arc(sx + 20, y + h / 2, 18, 0, Math.PI * 2)
    ctx.fillStyle = white ? '#f5f5f5' : '#111'
    ctx.fill()
    ctx.lineWidth = 3
    ctx.strokeStyle = brand.muted
    ctx.stroke()
    ctx.fillStyle = brand.fg
    ctx.textBaseline = 'middle'
    ctx.fillText(text, sx + 54, y + h / 2 + 1)
    ctx.textBaseline = 'alphabetic'
    return
  }
  const x0 = x
  const depth = r.scene?.depth ?? 0
  if (r.scene?.banner) {
    ctx.font = `800 34px "${brand.fontBody}"`
    const bw = ctx.measureText(r.scene.banner).width + 56
    ctx.fillStyle = 'rgba(255,255,255,0.1)'
    roundRect(ctx, x, y, bw, h, 14)
    ctx.fill()
    ctx.strokeStyle = rubrica.color
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.fillStyle = brand.fg
    ctx.textBaseline = 'middle'
    ctx.fillText(r.scene.banner, x + 28, y + h / 2 + 2)
    ctx.textBaseline = 'alphabetic'
    return
  }
  if (!label) return
  if (depth > 0) {
    // minor line: grey pill tagged "VARIANTE"
    const tag = depth > 1 ? 'SOTTOVARIANTE' : 'VARIANTE'
    ctx.font = `800 26px "${brand.fontBody}"`
    const tgw = ctx.measureText(tag).width + 36
    ctx.fillStyle = 'rgba(255,255,255,0.14)'
    roundRect(ctx, x, y, tgw, h, 14)
    ctx.fill()
    ctx.fillStyle = brand.muted
    ctx.textBaseline = 'middle'
    ctx.fillText(tag, x + 18, y + h / 2 + 2)
    ctx.textBaseline = 'alphabetic'
    x += tgw + 12
  }
  ctx.font = `700 38px "JetBrains Mono"`
  const tw = ctx.measureText(label).width
  const pill = depth > 0 ? '#5d5a86' : rubrica.color
  ctx.fillStyle = pill
  roundRect(ctx, x, y, tw + 48, h, 14)
  ctx.fill()
  ctx.fillStyle = contrastOn(pill)
  ctx.textBaseline = 'middle'
  ctx.fillText(label, x + 24, y + h / 2 + 2)
  if (glyph) {
    const g = GLYPHS[glyph]
    const gl = g.label.toUpperCase()
    ctx.font = `800 32px "${brand.fontBody}"`
    const gx = x + tw + 48 + 14
    const gw = Math.min(ctx.measureText(gl).width + 96, cw - (x - x0) - tw - 62)
    ctx.globalAlpha = r.scene?.noteAlpha ?? 1
    ctx.fillStyle = '#24233e'
    roundRect(ctx, gx, y, gw, h, 14)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    drawGlyph(ctx, glyph, gx + 6, y + 5, 54)
    ctx.fillText(gl, gx + 72, y + h / 2 + 2, Math.max(1, gw - 84))
    ctx.globalAlpha = 1
  }
  ctx.textBaseline = 'alphabetic'
}

/** Game data shown when there are no verified curiosities (spec: fallback with the game data only). */
export function gameFacts(post: Post): { label: string; value: string }[] {
  const h = post.game?.headers ?? {}
  const vs = post.slides.find((s) => s.layout === 'versus')?.players
  const known = (v?: string) => (v && v !== '?' && !v.startsWith('?') ? v : '')
  const video = post.slides.find((s) => s.layout === 'boardFull' || s.playFrom != null)
  const moves = video ? Math.ceil(video.board.moves.length / 2) : 0
  return [
    { label: 'Bianco', value: known(h.White) || vs?.white || '' },
    { label: 'Nero', value: known(h.Black) || vs?.black || '' },
    { label: 'Evento', value: [known(h.Event), known(h.Site)].filter(Boolean).join(', ') },
    { label: 'Data', value: known(h.Date)?.replace(/\.\?\?/g, '') ?? '' },
    { label: 'Apertura', value: [known(h.Opening), known(h.ECO)].filter(Boolean).join(' · ') },
    { label: 'Risultato', value: known(h.Result) && h.Result !== '*' ? h.Result.replace('1/2-1/2', '½-½') : '' },
    { label: 'Mosse', value: moves ? String(moves) : '' },
  ].filter((r) => r.value)
}

/** "Lo sapevi?": up to 3 curiosities, each with its source; without curiosities, the game data card. */
function drawFacts(
  ctx: CanvasRenderingContext2D,
  r: RenderInput,
  A: { left: number; right: number },
  top: number,
  bottom: number,
  ts: (o: Partial<TextStyle> & { size: number }) => TextStyle,
  titleStyle: (size: number, maxLines: number, center?: boolean) => TextStyle,
) {
  const { brand, slide, rubrica, post } = r
  const cw = A.right - A.left
  let y = top
  y += drawRich(ctx, slide.title, A.left, y, titleStyle(80, 2)) + 18
  ctx.fillStyle = rubrica.color
  ctx.fillRect(A.left, y, 110, 8)
  y += 40
  if (slide.subtitle.trim()) y += drawRich(ctx, slide.subtitle, A.left, y, ts({ size: 32, weight: 500, color: brand.muted, maxLines: 2 })) + 30
  const facts = (slide.facts ?? []).filter((f) => f.testo.trim())
  const gap = 22
  const pad = 26
  const inner = cw - pad * 2 - 14
  if (!facts.length) {
    // fallback: game data
    const rows = gameFacts(post)
    const rowH = Math.min(84, (bottom - y) / Math.max(1, rows.length))
    rows.forEach((row, i) => {
      const ry = y + i * rowH
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.07)'
      roundRect(ctx, A.left, ry, cw, rowH - 6, 14)
      ctx.fill()
      const lab = ts({ size: 26, weight: 800, color: rubrica.color, maxLines: 1, upper: true, letterSpacing: 0.1 })
      lab.maxWidth = cw * 0.3
      drawRich(ctx, row.label, A.left + pad, ry + (rowH - 6 - 32) / 2, lab)
      const val = ts({ size: 32, weight: 600, maxLines: 1 })
      val.maxWidth = cw * 0.66 - pad
      drawRich(ctx, row.value, A.left + cw * 0.32, ry + (rowH - 6 - 40) / 2, val)
    })
    return
  }
  // pick the largest font that fits all cards
  let size = 40
  const layoutCards = (sz: number) =>
    facts.map((f) => {
      const tStyle = ts({ size: sz, weight: 600, maxLines: 5, lineHeight: 1.28 })
      tStyle.maxWidth = inner
      const th = measureRich(ctx, f.testo, tStyle).height
      return { tStyle, th, h: pad * 2 + th + (f.fonteLabel || f.fonte ? 40 : 0) }
    })
  let cards = layoutCards(size)
  while (size > 24 && cards.reduce((a, c) => a + c.h, 0) + gap * (cards.length - 1) > bottom - y) cards = layoutCards((size -= 2))
  facts.forEach((f, i) => {
    const c = cards[i]
    ctx.fillStyle = 'rgba(255,255,255,0.07)'
    roundRect(ctx, A.left, y, cw, c.h, 22)
    ctx.fill()
    ctx.fillStyle = rubrica.color
    roundRect(ctx, A.left, y, 10, c.h, 5)
    ctx.fill()
    drawRich(ctx, f.testo, A.left + pad + 14, y + pad, c.tStyle)
    const label = f.fonteLabel || (f.fonte ? f.fonte.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] : '')
    if (label) {
      const src = ts({ size: 22, weight: 600, color: brand.muted, maxLines: 1 })
      src.maxWidth = inner
      drawRich(ctx, `Fonte: ${label}`, A.left + pad + 14, y + pad + c.th + 10, src)
    }
    y += c.h + gap
  })
}

const START_POSITION = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

/** "Kasparov, Garry" → "Garry Kasparov" (PGN order → reading order) */
/** chessMatch header: "Match N" where the chesStrategy frame has its wordmark (chessmatch-template.jpeg has none). */
function drawMatchHeader(ctx: CanvasRenderingContext2D, n: number, brand: Brand, scale: number, fy: number) {
  ctx.save()
  ctx.textBaseline = 'alphabetic'
  ctx.font = `700 ${78 * scale}px "${brand.fontTitle}"`
  ctx.shadowColor = 'rgba(0,0,0,0.45)'
  ctx.shadowBlur = 8 * scale
  const x = 226 * scale, base = fy + 156 * scale
  ctx.fillStyle = '#f5efe3'
  ctx.fillText('Match ', x, base)
  ctx.fillStyle = '#8b62f2'
  ctx.fillText(String(n), x + ctx.measureText('Match ').width, base)
  ctx.restore()
}

/** chessMatch video: mini medallion + name (and title/Elo) of the player on that side of the board. */
function drawPlayerBar(ctx: CanvasRenderingContext2D, r: RenderInput, x: number, y: number, w: number, h: number, pl: NonNullable<Slide['players']>, white: boolean, scale: number) {
  const { brand, rubrica } = r
  const d = h * 0.86
  const cx = x + d / 2 + 2 * scale, cy = y + h / 2
  const img = getImage(white ? pl.whiteArt : pl.blackArt)
  ctx.save()
  ctx.beginPath(); ctx.arc(cx, cy, d / 2, 0, Math.PI * 2)
  ctx.fillStyle = white ? '#f3eddf' : '#101b35'
  ctx.fill()
  if (img) {
    ctx.save(); ctx.clip()
    const side = Math.min(img.naturalWidth, img.naturalHeight)
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, cx - d / 2, cy - d / 2, d, d)
    ctx.restore()
  } else {
    const piece = r.pieces?.[white ? 'wK' : 'bK']
    if (piece) ctx.drawImage(piece, cx - d * 0.36, cy - d * 0.38, d * 0.72, d * 0.72)
  }
  ctx.beginPath(); ctx.arc(cx, cy, d / 2, 0, Math.PI * 2)
  ctx.lineWidth = 3 * scale
  ctx.strokeStyle = white ? '#e9c970' : rubrica.color
  ctx.stroke()

  const tx = cx + d / 2 + 16 * scale
  const info = (white ? pl.whiteInfo : pl.blackInfo)?.trim() ?? ''
  ctx.textBaseline = 'middle'
  let infoW = 0
  if (info) {
    ctx.font = `600 ${24 * scale}px "${brand.fontBody}"`
    infoW = Math.min(ctx.measureText(info).width, w * 0.4)
    ctx.fillStyle = white ? '#e9c970' : rubrica.color
    ctx.textAlign = 'right'
    ctx.fillText(info, x + w, cy, w * 0.4)
    ctx.textAlign = 'left'
  }
  let size = 34 * scale
  const name = readingName(white ? pl.white : pl.black) || (white ? 'Bianco' : 'Nero')
  const room = x + w - tx - (info ? infoW + 20 * scale : 0)
  ctx.font = `700 ${size}px "${brand.fontTitle}"`
  while (size > 18 * scale && ctx.measureText(name).width > room) ctx.font = `700 ${(size -= 1)}px "${brand.fontTitle}"`
  ctx.fillStyle = brand.fg
  ctx.fillText(name, tx, cy + 1, room)
  ctx.restore()
}

const readingName = (n: string) => (/^[^,]+,[^,]+$/.test(n) ? n.split(',').reverse().map((x) => x.trim()).join(' ') : n.trim())

/**
 * Cover with the two players over the board in the starting position:
 * black player on the black pieces' side (top), white player on the white side (bottom), "VS" in the empty centre.
 */
function drawVersus(
  ctx: CanvasRenderingContext2D,
  r: RenderInput,
  A: ReturnType<typeof safeArea>,
  top: number,
  bottom: number,
  ts: (o: Partial<TextStyle> & { size: number }) => TextStyle,
  titleStyle: (size: number, maxLines: number, center?: boolean) => TextStyle,
) {
  const { brand, slide, rubrica } = r
  const cw = A.right - A.left
  const pl = slide.players ?? { white: 'Bianco', black: 'Nero' }
  let y = top + 10
  if (slide.title.trim()) y += drawRich(ctx, slide.title, A.left, y, titleStyle(76, 2, true)) + 26
  const eventStyle = ts({ size: 36, color: brand.muted, maxLines: 2, align: 'center' })
  const eventH = slide.subtitle.trim() ? measureRich(ctx, slide.subtitle, eventStyle).height + 26 : 0
  const size = Math.max(300, Math.min(cw, bottom - y - eventH))
  const bx = A.left + (cw - size) / 2
  const by = y
  const sq = size / 8

  drawBoard(ctx, { x: bx, y: by, size, fen: START_POSITION, theme: brand.boardTheme, pieces: r.pieces, coords: false, border: brand.boardBorder, font: brand.fontBody })
  // veil: pieces stay visible, the players read on top
  ctx.save()
  roundRect(ctx, bx, by, size, size, 6)
  ctx.clip()
  const veil = ctx.createLinearGradient(0, by, 0, by + size)
  veil.addColorStop(0, 'rgba(5,10,30,0.15)')
  veil.addColorStop(0.5, 'rgba(5,10,30,0.7)')
  veil.addColorStop(1, 'rgba(5,10,30,0.15)')
  ctx.fillStyle = veil
  ctx.fillRect(bx, by, size, size)
  ctx.restore()

  const arts = { white: getImage(pl.whiteArt), black: getImage(pl.blackArt) }
  const d = sq * 2.5 // medallion diameter
  const pad = sq * 0.35

  const player = (cy: number, name: string, info: string | undefined, white: boolean, artLeft: boolean) => {
    const cx = artLeft ? bx + pad + d / 2 : bx + size - pad - d / 2
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.6)'
    ctx.shadowBlur = 36
    ctx.beginPath()
    ctx.arc(cx, cy, d / 2, 0, Math.PI * 2)
    ctx.fillStyle = white ? '#f3eddf' : '#101b35'
    ctx.fill()
    ctx.restore()
    const portrait = white ? arts.white : arts.black
    if (portrait) {
      ctx.save()
      ctx.beginPath()
      ctx.arc(cx, cy, d / 2, 0, Math.PI * 2)
      ctx.clip()
      const side = Math.min(portrait.naturalWidth, portrait.naturalHeight)
      ctx.drawImage(portrait, (portrait.naturalWidth - side) / 2, (portrait.naturalHeight - side) / 2, side, side, cx - d / 2, cy - d / 2, d, d)
      ctx.restore()
    } else {
      const piece = r.pieces?.[white ? 'wK' : 'bK']
      if (piece) ctx.drawImage(piece, cx - d * 0.36, cy - d * 0.38, d * 0.72, d * 0.72)
    }
    ctx.beginPath()
    ctx.arc(cx, cy, d / 2, 0, Math.PI * 2)
    ctx.lineWidth = 6
    ctx.strokeStyle = white ? '#e9c970' : rubrica.color
    ctx.stroke()

    // name beside the medallion, on the inner side of the board
    const textW = size - d - pad * 3
    const tx = artLeft ? cx + d / 2 + pad : bx + pad
    const nameStyle = titleStyle(70, 2)
    nameStyle.maxWidth = textW
    const infoStyle = ts({ size: 34, weight: 600, color: white ? '#e9c970' : rubrica.color, maxLines: 1 })
    infoStyle.maxWidth = textW
    const shown = readingName(name)
    const nh = measureRich(ctx, shown, nameStyle).height
    const ih = info?.trim() ? measureRich(ctx, info, infoStyle).height + 8 : 0
    let ty = cy - (nh + ih) / 2
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.85)'
    ctx.shadowBlur = 22
    ty += drawRich(ctx, shown, tx, ty, nameStyle) + 8
    if (info?.trim()) drawRich(ctx, info, tx, ty, infoStyle)
    ctx.restore()
  }

  player(by + sq * 2.45, pl.black, pl.blackInfo, false, false) // black side, medallion on the right
  player(by + sq * 5.55, pl.white, pl.whiteInfo, true, true) // white side, medallion on the left

  // VS in the empty centre of the board
  const vx = bx + size / 2
  const vy = by + size / 2
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.5)'
  ctx.shadowBlur = 24
  ctx.beginPath()
  ctx.arc(vx, vy, sq * 0.5, 0, Math.PI * 2)
  ctx.fillStyle = rubrica.color
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = contrastOn(rubrica.color)
  ctx.font = `900 ${Math.round(sq * 0.42)}px "${brand.fontTitle}"`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('VS', vx, vy + 2)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  if (eventH) drawRich(ctx, slide.subtitle, A.left, by + size + 26, eventStyle)
}

function drawThemes(
  ctx: CanvasRenderingContext2D,
  r: RenderInput,
  A: ReturnType<typeof safeArea>,
  top: number,
  bottom: number,
  ts: (o: Partial<TextStyle> & { size: number }) => TextStyle,
  titleStyle: (size: number, maxLines: number, center?: boolean) => TextStyle,
) {
  const { brand, slide, rubrica } = r
  const cw = A.right - A.left
  const items = (slide.items ?? []).filter((t) => t.trim())
  let y = top + 20
  y += drawRich(ctx, slide.title, A.left, y, titleStyle(84, 2))
  ctx.fillStyle = rubrica.color
  ctx.fillRect(A.left, y + 22, 110, 8)
  y += 62
  if (slide.subtitle) y += drawRich(ctx, slide.subtitle, A.left, y, ts({ size: 38, weight: 500, color: brand.muted, maxLines: 2 })) + 34
  const bodyH = slide.body.trim() ? measureRich(ctx, slide.body, ts({ size: 32, color: brand.muted, maxLines: 3 })).height + 30 : 0
  const room = bottom - y - bodyH
  const gap = 18
  const rowH = Math.min(118, items.length ? (room - gap * (items.length - 1)) / items.length : 118)
  const size = Math.max(26, Math.min(46, rowH * 0.4))
  items.forEach((item, i) => {
    const ry = y + i * (rowH + gap)
    ctx.fillStyle = 'rgba(255,255,255,0.07)'
    roundRect(ctx, A.left, ry, cw, rowH, 22)
    ctx.fill()
    ctx.fillStyle = rubrica.color
    roundRect(ctx, A.left, ry, 10, rowH, 5)
    ctx.fill()
    const cr = rowH * 0.3
    ctx.beginPath()
    ctx.arc(A.left + 34 + cr, ry + rowH / 2, cr, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = contrastOn(rubrica.color)
    ctx.font = `800 ${Math.round(cr * 1.1)}px "${brand.fontBody}"`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(i + 1), A.left + 34 + cr, ry + rowH / 2 + 1)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    const tx = A.left + 34 + cr * 2 + 28
    const st = ts({ size, weight: 700, maxLines: 2, lineHeight: 1.15 })
    st.maxWidth = A.right - tx - 24
    const th = measureRich(ctx, item, st).height
    drawRich(ctx, item, tx, ry + (rowH - th) / 2, st)
  })
  if (bodyH) drawRich(ctx, slide.body, A.left, bottom - bodyH + 30, ts({ size: 32, color: brand.muted, maxLines: 3 }))
}

function drawSpoiler(
  ctx: CanvasRenderingContext2D,
  r: RenderInput,
  A: ReturnType<typeof safeArea>,
  top: number,
  bottom: number,
  _W: number,
  ts: (o: Partial<TextStyle> & { size: number }) => TextStyle,
  titleStyle: (size: number, maxLines: number, center?: boolean) => TextStyle,
) {
  const { slide } = r
  const cw = A.right - A.left
  const tape = (ty: number, _angle: number) => {
    ctx.save()
    ctx.strokeStyle = '#b4a0f555'; ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(A.left, ty); ctx.lineTo(A.right, ty); ctx.stroke()
    ctx.restore()
  }
  const icon = 230
  const tS = titleStyle(92, 2, true)
  const bS = ts({ size: 42, maxLines: 5, align: 'center', lineHeight: 1.35 })
  const th = measureRich(ctx, slide.title, tS).height
  const bh = measureRich(ctx, slide.body, bS).height
  const totalH = icon + 56 + th + 36 + bh
  const t0 = top + 90
  const t1 = bottom - 100
  let y = t0 + Math.max(0, (t1 - t0 - totalH) / 2)
  tape(top + 10, -0.05)
  tape(bottom - 36, 0.05)
  // Official ChesSpace symbol, held in a quiet orbital frame.
  const cx = A.left + cw / 2
  ctx.save()
  ctx.strokeStyle = '#b4a0f566'; ctx.lineWidth = 2
  ctx.beginPath(); ctx.ellipse(cx, y + icon / 2, icon * 0.76, icon * 0.45, -0.3, 0, Math.PI * 2); ctx.stroke()
  drawGlyph(ctx, 'inaccuracy', cx - icon / 2, y, icon)
  ctx.restore()
  y += icon + 56
  y += drawRich(ctx, slide.title, A.left, y, tS) + 36
  drawRich(ctx, slide.body, A.left, y, bS)
}

function drawFooter(ctx: CanvasRenderingContext2D, r: RenderInput, A: ReturnType<typeof safeArea>, _W: number) {
  const { brand } = r
  const y = A.bottom - 54
  let x = A.left
  const logo = WS.images ? getImage(FOOTER_SYMBOL) : null // pages without artwork: handle only
  if (logo) {
    // The WhatsApp artwork has black margins: use its complete emblem without a circular mask.
    ctx.drawImage(logo, 135, 65, 1035, 940, x, y - 8, 72, 66)
    x += 88
  }
  ctx.font = `600 28px "${brand.fontBody}"`
  ctx.fillStyle = brand.muted
  ctx.textBaseline = 'middle'
  ctx.fillText(brand.handle, x, y + 28)
  ctx.textBaseline = 'alphabetic'
}

function drawCta(
  ctx: CanvasRenderingContext2D,
  r: RenderInput,
  A: ReturnType<typeof safeArea>,
  top: number,
  bottom: number,
  ts: (o: Partial<TextStyle> & { size: number }) => TextStyle,
  titleStyle: (size: number, maxLines: number, center?: boolean) => TextStyle,
) {
  const { brand, slide, rubrica } = r
  const cw = A.right - A.left
  const icon = WS.images ? 220 : 0 // no closing logo → no empty space above the title
  const tS = titleStyle(96, 3, true)
  const bS = ts({ size: 40, color: brand.muted, maxLines: 4, align: 'center' })
  const th = measureRich(ctx, slide.title, tS).height
  const bh = measureRich(ctx, slide.body, bS).height
  const pills = slide.items?.filter((p) => p.trim()).length ? slide.items.filter((p) => p.trim()) : ['Salva', 'Condividi', 'Segui']
  const totalH = icon + 50 + th + 30 + bh + 70 + 80
  let y = top + Math.max(0, (bottom - top - totalH) / 2)
  const cx = A.left + cw / 2
  const logo = WS.images ? getImage(CLOSING_LOGO) : null
  if (logo) {
    const scale = icon / Math.max(logo.naturalWidth, logo.naturalHeight)
    const width = logo.naturalWidth * scale
    const height = logo.naturalHeight * scale
    ctx.drawImage(logo, cx - width / 2, y + (icon - height) / 2, width, height)
  }
  y += icon + 50
  y += drawRich(ctx, slide.title, A.left, y, tS) + 30
  y += drawRich(ctx, slide.body, A.left, y, bS) + 70
  ctx.font = `700 32px "${brand.fontBody}"`
  const widths = pills.map((p) => ctx.measureText(p).width + 60)
  const totalW = widths.reduce((a, b) => a + b, 0) + 20 * (pills.length - 1)
  let x = cx - totalW / 2
  pills.forEach((p, i) => {
    ctx.fillStyle = i === pills.length - 1 ? rubrica.color : 'rgba(255,255,255,0.1)'
    roundRect(ctx, x, y, widths[i], 76, 38)
    ctx.fill()
    ctx.fillStyle = i === pills.length - 1 ? contrastOn(rubrica.color) : brand.fg
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillText(p, x + widths[i] / 2, y + 39)
    x += widths[i] + 20
  })
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
}

function drawSafeZones(ctx: CanvasRenderingContext2D, post: Post, W: number, H: number) {
  ctx.save()
  ctx.fillStyle = 'rgba(255, 40, 80, 0.18)'
  ctx.strokeStyle = 'rgba(255, 40, 80, 0.7)'
  ctx.setLineDash([12, 10])
  ctx.lineWidth = 3
  if (post.format === 'reel') {
    ctx.fillRect(0, 0, W, 220)
    ctx.fillRect(0, H - 420, W, 420)
    ctx.fillRect(W - 140, 220, 140, H - 640)
  } else if (post.format === 'story') {
    ctx.fillRect(0, 0, W, 240)
    ctx.fillRect(0, H - 250, W, 250)
  } else {
    // profile grid crop (3:4 center) for 4:5 posts
    if (post.format === 'post') {
      const ch = W * (4 / 3)
      const off = (H - ch) / 2
      ctx.fillRect(0, 0, W, off)
      ctx.fillRect(0, H - off, W, off)
    }
  }
  ctx.restore()
}

export function contrastOn(hex: string) {
  const h = hex.replace('#', '')
  const n = parseInt(h.slice(0, 6), 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#14161c' : '#ffffff'
}

