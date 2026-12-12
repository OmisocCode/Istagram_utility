import { tacticVoice } from '../render/tactic'
import { coverArtwork, preloadGraphics } from '../graphics'
import { versusArt } from '../portraits'
import JSZip from 'jszip'
import { Muxer, ArrayBufferTarget } from 'mp4-muxer'
import type { Brand, Post, PostAudio, Rubrica } from '../types'
import { postAudio } from '../defaults'
import { FORMATS } from '../types'
import { loadPieceSet } from '../chess/pieces'
import { ensureFonts } from '../render/text'
import { preloadImage, renderSlide } from '../render/slide'
import { buildTimeline, playRange, sceneAt, slideTimeline, type Scene } from '../render/timeline'
import type { PieceImages } from '../chess/pieces'

export async function prepareAssets(brand: Brand, post: Post) {
  await ensureFonts([brand.fontTitle, brand.fontBody, 'JetBrains Mono'])
  await Promise.all([preloadImage(brand.logo), preloadGraphics(), ...post.slides.flatMap((s) => [preloadImage(s.bgImage), preloadImage(coverArtwork(s)), ...versusArt(s).map(preloadImage)])])
  return loadPieceSet(brand.pieceSet)
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'post'

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

function makeCanvas(post: Post) {
  const { w, h } = FORMATS[post.format]
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/png'))

/** Carousel export: PNG per slide; slides with animated moves become MP4 (Instagram carousels accept videos). */
export async function exportImages(brand: Brand, rubrica: Rubrica, post: Post, only?: number, onProgress?: (msg: string) => void) {
  const files = await renderFiles(brand, rubrica, post, only, onProgress)
  if (files.length === 1) return download(files[0].blob, files[0].name)
  download(await zipFiles(files), `${postBaseName(rubrica, post)}.zip`)
}

export const postBaseName = (rubrica: Rubrica, post: Post) => `${slug(rubrica.name)}_${slug(post.name)}`

async function zipFiles(files: { name: string; blob: Blob }[]) {
  const zip = new JSZip()
  for (const b of files) zip.file(b.name, b.blob)
  return zip.generateAsync({ type: 'blob' })
}

/** Whole post as a ZIP (slides in order: PNG, video slides MP4; reels/stories as one MP4) — used for the Telegram bot. */
export async function buildPostZip(brand: Brand, rubrica: Rubrica, post: Post, onProgress?: (msg: string) => void): Promise<Blob> {
  if (FORMATS[post.format].video) {
    const pieces = await prepareAssets(brand, post)
    const { scenes, total } = buildTimeline(post)
    const blob = await encodeVideo(brand, rubrica, post, pieces, scenes, total, (p) => onProgress?.(`Video ${Math.round(p * 100)}%`), postAudio(post, rubrica))
    return zipFiles([{ name: `${postBaseName(rubrica, post)}.mp4`, blob }])
  }
  return zipFiles(await renderFiles(brand, rubrica, post, undefined, onProgress))
}

async function renderFiles(brand: Brand, rubrica: Rubrica, post: Post, only?: number, onProgress?: (msg: string) => void) {
  const pieces = await prepareAssets(brand, post)
  const c = makeCanvas(post)
  const ctx = c.getContext('2d')!
  const base = postBaseName(rubrica, post)
  const indexes = only != null ? [only] : post.slides.map((_, i) => i)
  const blobs: { name: string; blob: Blob }[] = []
  for (const i of indexes) {
    const name = `${base}_${String(i + 1).padStart(2, '0')}`
    if (only == null && !FORMATS[post.format].video && playRange(post.slides[i])) {
      const { scenes, total } = slideTimeline(post, i)
      const blob = await encodeVideo(brand, rubrica, post, pieces, scenes, total, (p) => onProgress?.(`Video slide ${i + 1}: ${Math.round(p * 100)}%`), postAudio(post, rubrica))
      blobs.push({ name: name + '.mp4', blob })
      continue
    }
    ctx.clearRect(0, 0, c.width, c.height)
    renderSlide(ctx, { brand, rubrica, post, slide: post.slides[i], index: i, pieces })
    blobs.push({ name: name + '.png', blob: await toBlob(c) })
  }
  return blobs
}

const CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42003e', 'avc1.640033']

/** Whole post as one video (reel/story), or a single video slide of a carousel when `slideIndex` is given. */
export async function exportVideo(brand: Brand, rubrica: Rubrica, post: Post, onProgress: (p: number) => void, slideIndex?: number) {
  const pieces = await prepareAssets(brand, post)
  const { scenes, total } = slideIndex != null ? slideTimeline(post, slideIndex) : buildTimeline(post)
  const blob = await encodeVideo(brand, rubrica, post, pieces, scenes, total, onProgress, postAudio(post, rubrica))
  const suffix = slideIndex != null ? `_${String(slideIndex + 1).padStart(2, '0')}` : ''
  download(blob, `${slug(rubrica.name)}_${slug(post.name)}${suffix}.mp4`)
}

async function encodeVideo(
  brand: Brand,
  rubrica: Rubrica,
  post: Post,
  pieces: PieceImages,
  scenes: Scene[],
  total: number,
  onProgress: (p: number) => void,
  audio?: PostAudio | null,
): Promise<Blob> {
  if (!('VideoEncoder' in window)) throw new Error('Questo browser non supporta WebCodecs: usa Chrome, Edge o Safari aggiornati.')
  const voice = tacticVoice(post)
  const track = audio || voice ? await prepareAudio(audio, total, voice) : null
  const c = makeCanvas(post)
  const ctx = c.getContext('2d')!
  const fps = 30
  const frames = Math.ceil(total * fps)

  let codec = ''
  for (const cand of CODECS) {
    const s = await VideoEncoder.isConfigSupported({ codec: cand, width: c.width, height: c.height, bitrate: 10_000_000, framerate: fps })
    if (s.supported) {
      codec = cand
      break
    }
  }
  if (!codec) throw new Error('Codifica H.264 non supportata da questo browser.')

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: c.width, height: c.height, frameRate: fps },
    audio: track ? { codec: track.codec, sampleRate: SAMPLE_RATE, numberOfChannels: 2 } : undefined,
    fastStart: 'in-memory',
  })
  if (track) await encodeAudio(track, muxer)
  let failure: unknown = null
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (failure = e),
  })
  encoder.configure({ codec, width: c.width, height: c.height, bitrate: 10_000_000, framerate: fps })

  for (let i = 0; i < frames; i++) {
    if (failure) throw failure
    const t = i / fps
    const { scene, state } = sceneAt(post, scenes, t)
    ctx.clearRect(0, 0, c.width, c.height)
    renderSlide(ctx, { brand, rubrica, post, slide: post.slides[scene.slideIndex], index: scene.slideIndex, pieces, scene: state })
    const vf = new VideoFrame(c, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) })
    encoder.encode(vf, { keyFrame: i % (fps * 2) === 0 })
    vf.close()
    while (encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 5))
    if (i % 10 === 0) {
      onProgress(i / frames)
      await new Promise((r) => setTimeout(r, 0))
    }
  }
  await encoder.flush()
  if (failure) throw failure
  muxer.finalize()
  onProgress(1)
  return new Blob([muxer.target.buffer], { type: 'video/mp4' })
}

// ---------- audio ----------

const SAMPLE_RATE = 48000
type MuxerT = Muxer<ArrayBufferTarget>

async function audioCodec(): Promise<{ codec: 'aac' | 'opus'; config: AudioEncoderConfig } | null> {
  if (!('AudioEncoder' in window)) return null
  const tries: { codec: 'aac' | 'opus'; config: AudioEncoderConfig }[] = [
    { codec: 'aac', config: { codec: 'mp4a.40.2', sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: 192_000 } },
    { codec: 'opus', config: { codec: 'opus', sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: 160_000 } },
  ]
  for (const t of tries) if ((await AudioEncoder.isConfigSupported(t.config)).supported) return t
  return null
}

/** Decodes the track and renders it looped to exactly `total` seconds, with a short fade-in and a fade-out. */
async function prepareAudio(audio: PostAudio | null | undefined, total: number, voice: string | null) {
  const enc = await audioCodec()
  if (!enc) throw new Error('Questo browser non sa codificare l’audio: usa Chrome o Edge aggiornati, oppure togli la musica dal post.')
  const length = Math.ceil(total * SAMPLE_RATE)
  const ctx = new OfflineAudioContext(2, length, SAMPLE_RATE)
  const decode = async (url: string) => {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Traccia audio non trovata: ${url}`)
    return ctx.decodeAudioData(await res.arrayBuffer())
  }
  if (audio) {
    const src = ctx.createBufferSource()
    src.buffer = await decode(audio.src)
    src.loop = true
    const gain = ctx.createGain()
    const v = audio.volume
    gain.gain.setValueAtTime(voice ? v * 0.18 : v, 0)
    if (voice) {
      gain.gain.setValueAtTime(v * 0.18, 4)
      gain.gain.linearRampToValueAtTime(v, 4.4)
    }
    gain.gain.setValueAtTime(v, Math.max(4.4, total - 1.5))
    gain.gain.linearRampToValueAtTime(0, total)
    src.connect(gain).connect(ctx.destination)
    src.start(0)
  }
  if (voice) {
    const src = ctx.createBufferSource()
    src.buffer = await decode(voice)
    src.connect(ctx.destination)
    src.start(0)
  }
  const pcm = await ctx.startRendering()
  return { ...enc, pcm }
}

async function encodeAudio(track: NonNullable<Awaited<ReturnType<typeof prepareAudio>>>, muxer: MuxerT) {
  let failure: unknown = null
  const encoder = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: (e) => (failure = e) })
  encoder.configure(track.config)
  const { pcm } = track
  const L = pcm.getChannelData(0)
  const R = pcm.getChannelData(1)
  const block = 4800 // 0.1 s
  for (let off = 0; off < pcm.length; off += block) {
    if (failure) throw failure
    const n = Math.min(block, pcm.length - off)
    const data = new Float32Array(n * 2)
    data.set(L.subarray(off, off + n), 0)
    data.set(R.subarray(off, off + n), n)
    const ad = new AudioData({ format: 'f32-planar', sampleRate: SAMPLE_RATE, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((off / SAMPLE_RATE) * 1e6), data })
    encoder.encode(ad)
    ad.close()
  }
  await encoder.flush()
  encoder.close()
  if (failure) throw failure
}
