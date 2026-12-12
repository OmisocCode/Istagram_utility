import { useEffect, useRef, useState } from 'react'
import { coverArtwork, preloadGraphics } from '../graphics'
import { versusArt } from '../portraits'
import type { Post } from '../types'
import { FORMATS } from '../types'
import { useStore } from '../store'
import { useFontsReady, usePieces } from '../assets'
import { preloadImage, renderSlide } from '../render/slide'
import type { SceneState } from '../render/timeline'

interface Props {
  post: Post
  index: number
  width: number
  scene?: SceneState | null
  safeZones?: boolean
  className?: string
}

export function SlideCanvas({ post, index, width, scene, safeZones, className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const brand = useStore((s) => s.brand)
  const rubrica = useStore((s) => s.rubriche.find((r) => r.id === post.rubricaId)) ?? useStore.getState().rubriche[0]
  const pieces = usePieces(brand.pieceSet)
  const fonts = useFontsReady()
  const [imgTick, setImgTick] = useState(0)
  const slide = post.slides[index]
  const { w, h } = FORMATS[post.format]
  const height = (width * h) / w

  useEffect(() => {
    // every slide's portraits: chessMatch shows the medallions in the video slide too
    const arts = post.slides.flatMap(versusArt)
    Promise.all([preloadImage(brand.logo), preloadImage(slide?.bgImage), preloadImage(slide && coverArtwork(slide)), ...arts.map(preloadImage), preloadGraphics()]).then(() => setImgTick((t) => t + 1))
  }, [brand.logo, slide?.bgImage, slide?.coverArt, slide?.layout, post.slides.flatMap(versusArt).join('|')])

  useEffect(() => {
    const c = ref.current
    if (!c || !slide || !rubrica) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const pw = Math.round(width * dpr)
    const ph = Math.round(height * dpr)
    if (c.width !== pw) c.width = pw
    if (c.height !== ph) c.height = ph
    const ctx = c.getContext('2d')!
    ctx.setTransform(pw / w, 0, 0, ph / h, 0, 0)
    ctx.clearRect(0, 0, w, h)
    renderSlide(ctx, { brand, rubrica, post, slide, index, pieces, scene, safeZones })
  }, [brand, rubrica, post, slide, index, pieces, scene, safeZones, width, height, w, h, fonts, imgTick])

  return <canvas ref={ref} className={className} style={{ width, height, display: 'block' }} />
}
