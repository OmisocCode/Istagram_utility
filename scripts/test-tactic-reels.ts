import assert from 'node:assert/strict'
import { chesSolveRubrica, newPost, defaultBrand } from '../src/defaults'
import { puzzleToPost } from '../src/chess/lichess'
import { buildTimeline, sceneAt } from '../src/render/timeline'
import { tacticVoice } from '../src/render/tactic'
import { renderSlide } from '../src/render/slide'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { writeFileSync } from 'node:fs'

// Use the vector glyph fallback in the headless renderer.
Object.assign(globalThis, { Image: class { complete = true; naturalWidth = 0; src = '' } })
const pieces = Object.fromEntries(await Promise.all(['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'].map(async (code) => [code, await loadImage(`public/pieces/chesspace/${code}.webp`)]))) as unknown as Record<string, HTMLImageElement>
const rubrica = chesSolveRubrica()
assert.equal(newPost(rubrica).format, 'reel')
for (const black of [false, true]) {
  const post = puzzleToPost(rubrica, {
    id: 'test', rating: 1849, themes: [],
    startFen: black ? 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1' : 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    moves: black ? ['e5', 'Nf3', 'Nc6'] : ['e4', 'e5', 'Nf3'],
  })
  // The solver is the side after the setup move.
  assert.equal(tacticVoice(post), `/audio/tactic-${black ? 'white' : 'black'}.wav`)
  assert.equal(post.format, 'reel'); assert.equal(post.slides.length, 1)
  const { scenes, total } = buildTimeline(post)
  assert.ok(Math.abs(total - 12.4) < 0.001)
  const initial = sceneAt(post, scenes, 0).state.fen
  for (const t of [4, 5, 6, 6.99]) {
    const state = sceneAt(post, scenes, t).state
    assert.equal(state.fen, initial); assert.equal(state.challengeTime, t)
  }
  const solution = sceneAt(post, scenes, 7.6).state
  assert.notEqual(solution.fen, initial); assert.equal(solution.note?.glyph, 'brilliant')
  assert.equal(sceneAt(post, scenes, 9.2).state.note?.glyph, undefined)
  if (!black) {
    const canvas = createCanvas(1080, 1920)
    const brand = defaultBrand(); brand.boardTheme.texture = undefined
    for (const t of [0, 4.5, 7.6]) {
      renderSlide(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, { brand, rubrica, post, pieces, slide: post.slides[0], index: 0, scene: sceneAt(post, scenes, t).state })
      writeFileSync(`/tmp/tactic-${t}.png`, canvas.toBuffer('image/png'))
    }
  }
}
console.log('Tactic reels: format, voice side, countdown positions and brilliant move passed.')
