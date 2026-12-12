import { BOARD_TEXTURES, getImage } from '../graphics'
import { computeLine } from '../chess/game'
import type { Post } from '../types'
import { TACTIC_VOICE_SECONDS } from './timeline'

export function tacticVoice(post: Post) {
  const slide = post.slides[0]
  if (!slide?.tacticReel) return null
  const fen = computeLine(slide.board.startFen, slide.board.moves).fens[slide.playFrom ?? slide.board.ply]
  return `/audio/tactic-${fen.split(' ')[1] === 'w' ? 'white' : 'black'}.wav`
}

export function drawLunarBackdrop(ctx: CanvasRenderingContext2D) {
  ctx.save()
  // Fixed positions keep the sky still while the pieces and meteors move.
  for (let i = 0; i < 145; i++) {
    const x = (i * 733 + i * i * 19) % 1080
    const y = (i * 541 + i * i * 13) % 1920
    ctx.fillStyle = i % 7 === 0 ? '#efe3d5a0' : '#c9caff50'
    ctx.beginPath()
    ctx.arc(x, y, i % 7 === 0 ? 1.8 : 1, 0, Math.PI * 2)
    ctx.fill()
  }
  // The lunar horizon sits beneath the board and the handle.
  ctx.beginPath()
  ctx.arc(760, 2920, 1330, 0, Math.PI * 2)
  ctx.strokeStyle = '#b9c9ee88'
  ctx.lineWidth = 3
  ctx.shadowColor = '#a0b7ff'
  ctx.shadowBlur = 18
  ctx.stroke()
  ctx.shadowBlur = 0
  ctx.clip()
  const soil = getImage(BOARD_TEXTURES[0])
  if (soil) ctx.drawImage(soil, 0, 1585, 1080, 920)
  const shade = ctx.createLinearGradient(0, 1590, 0, 1920)
  shade.addColorStop(0, '#17233d77')
  shade.addColorStop(1, '#080f21f2')
  ctx.fillStyle = shade
  ctx.fillRect(0, 1585, 1080, 335)
  ctx.restore()
}

export function drawCountdown(ctx: CanvasRenderingContext2D, time: number, color: string) {
  const t = time - TACTIC_VOICE_SECONDS
  if (t < 0 || t >= 3) return
  const soil = getImage(BOARD_TEXTURES[0])
  ctx.save()
  ctx.beginPath()
  ctx.rect(80, 1280, 880, 150)
  ctx.clip()
  for (let i = 0; i < 3; i++) {
    const progress = (t * (0.32 + i * 0.06) + i * 0.37) % 1
    ctx.save()
    ctx.translate(-35 + progress * 1130, 1298 + i * 36 + progress * 38)
    ctx.rotate(0.06)
    const trail = ctx.createLinearGradient(-115, 0, -6, 0)
    trail.addColorStop(0, '#e4c08a00')
    trail.addColorStop(1, '#e4c08ab0')
    ctx.fillStyle = trail
    ctx.beginPath()
    ctx.moveTo(-115, 0)
    ctx.lineTo(-4, -8)
    ctx.lineTo(-4, 9)
    ctx.fill()
    ctx.rotate(i + t * 1.7)
    ctx.beginPath()
    for (let j = 0; j < 9; j++) {
      const angle = j * Math.PI * 2 / 9
      const radius = 15 + i * 2 + 3 * Math.sin(j * 3 + i)
      ctx.lineTo(radius * Math.cos(angle), radius * Math.sin(angle))
    }
    ctx.closePath()
    ctx.fillStyle = '#c5c1b6'
    ctx.fill()
    ctx.clip()
    if (soil) ctx.drawImage(soil, -23, -23, 46, 46)
    const shadow = ctx.createLinearGradient(-12, -14, 14, 14)
    shadow.addColorStop(0, '#fff3d833')
    shadow.addColorStop(1, '#141729dd')
    ctx.fillStyle = shadow
    ctx.fillRect(-24, -24, 48, 48)
    ctx.restore()
  }
  ctx.fillStyle = '#101a30'
  ctx.beginPath()
  ctx.arc(520, 1360, 57, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '700 84px Inter'
  ctx.fillText(String(3 - Math.floor(t)), 520, 1364)
  ctx.restore()
}
