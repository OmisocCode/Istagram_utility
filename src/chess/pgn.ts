import { Chess } from 'chess.js'
import type { GlyphId, LineData, PlyNote } from '../types'
import { START_FEN } from '../defaults'

/** PGN parser that keeps variations, comments and annotation symbols (chess.js drops variations). */

interface PNode {
  san: string
  glyph?: GlyphId
  comment: string
  vars: PNode[][]
}

const NAG: Record<number, GlyphId> = { 1: 'great', 2: 'mistake', 3: 'brilliant', 4: 'blunder', 5: 'interesting', 6: 'inaccuracy', 7: 'forced', 8: 'forced' }
const SUFFIX: Record<string, GlyphId> = { '!': 'great', '?': 'mistake', '!!': 'brilliant', '??': 'blunder', '!?': 'interesting', '?!': 'inaccuracy' }

const TOKEN = /\[[^\]]*\]|\{[^}]*\}|;[^\n]*|\$\d+|\(|\)|1-0|0-1|1\/2-1\/2|\*|[^\s{}();[\]$]+/g

const cleanComment = (c: string) =>
  c
    .replace(/\[%[^\]]*\]/g, '') // lichess/chess.com [%clk ...] [%eval ...] [%csl ...]
    .replace(/\s+/g, ' ')
    .trim()

export interface ParsedGame {
  startFen: string
  line: LineData
  headers: Record<string, string>
  /** moves that could not be played (illegal / unreadable) */
  skipped: number
  /** first move that could not be read, e.g. "12. Cxe5" (main line) */
  firstError?: string
}

export function parseGame(pgn: string): ParsedGame {
  const headers: Record<string, string> = {}
  const tokens = pgn.match(TOKEN) ?? []
  let i = 0

  const parseLine = (): { nodes: PNode[]; pre: string } => {
    const nodes: PNode[] = []
    let pre = ''
    while (i < tokens.length) {
      const t = tokens[i++]
      if (t === ')') return { nodes, pre }
      if (t === '(') {
        const v = parseLine()
        if (v.pre && v.nodes[0]) v.nodes[0].comment = (v.pre + ' ' + v.nodes[0].comment).trim()
        if (nodes.length && v.nodes.length) nodes[nodes.length - 1].vars.push(v.nodes)
        continue
      }
      if (t.startsWith('[')) {
        const m = t.match(/^\[\s*(\w+)\s+"(.*)"\s*\]$/)
        if (m) headers[m[1]] = m[2]
        continue
      }
      if (t.startsWith('{') || t.startsWith(';')) {
        const c = cleanComment(t.startsWith('{') ? t.slice(1, -1) : t.slice(1))
        if (!c) continue
        if (nodes.length) nodes[nodes.length - 1].comment = (nodes[nodes.length - 1].comment + ' ' + c).trim()
        else pre = (pre + ' ' + c).trim()
        continue
      }
      if (t.startsWith('$')) {
        const g = NAG[Number(t.slice(1))]
        if (g && nodes.length) nodes[nodes.length - 1].glyph = g
        continue
      }
      if (t === '1-0' || t === '0-1' || t === '1/2-1/2' || t === '*') {
        // end of the (first) game at top level
        if (!nodes.length) continue
        return { nodes, pre }
      }
      let san = t.replace(/^\d+\.+/, '').replace(/^\.+/, '')
      if (!san) continue
      const suf = san.match(/[!?]+$/)?.[0]
      if (suf) san = san.slice(0, -suf.length)
      san = san.replace(/^0-0-0/, 'O-O-O').replace(/^0-0/, 'O-O')
      if (!san) continue
      nodes.push({ san, glyph: suf ? SUFFIX[suf] : undefined, comment: '', vars: [] })
    }
    return { nodes, pre }
  }

  const main = parseLine()
  // Italian notation (C = cavallo, A = alfiere, T = torre, D = donna, R = re): C/A/T/D never start an English SAN,
  // so if any of them appears the whole game is Italian (and R means king, not rook).
  const italian = usesItalian(main.nodes)
  let startFen = headers.FEN || START_FEN
  try {
    new Chess(startFen)
  } catch {
    startFen = START_FEN
  }
  let skipped = 0
  let firstError: string | undefined

  const build = (nodes: PNode[], fen: string, pre = ''): LineData => {
    const chess = new Chess(fen)
    const line: LineData = { moves: [], notes: {} }
    if (pre) line.notes[0] = { arrows: [], highlights: [], comment: pre }
    for (let k = 0; k < nodes.length; k++) {
      const n = nodes[k]
      const before = chess.fen()
      for (const v of n.vars) {
        const vl = build(v, before)
        if (vl.moves.length) ((line.variations ??= {})[k] ??= []).push(vl)
      }
      let san: string
      try {
        san = chess.move(italian ? italianToSan(n.san) : n.san, { strict: false }).san
      } catch {
        if (!firstError && fen === startFen && nodes === main.nodes) {
          const parts = before.split(' ')
          firstError = `${parts[5]}${parts[1] === 'w' ? '.' : '…'} ${n.san}`
        }
        skipped += nodes.length - k
        break
      }
      line.moves.push(san)
      if (n.comment || n.glyph) {
        const note: PlyNote = { arrows: [], highlights: [], comment: n.comment }
        if (n.glyph) note.glyph = n.glyph
        line.notes[k + 1] = note
      }
    }
    return line
  }

  const line = build(main.nodes, startFen, main.pre)
  return { startFen, line, headers, skipped, firstError }
}

/** "Carlsen – Nepomniachtchi, Dubai 2021" from PGN headers ('' if unknown). */
export function gameTitle(h: Record<string, string>) {
  const known = (v?: string) => (v && v !== '?' && !v.startsWith('?') ? v : '')
  const players = [known(h.White), known(h.Black)].filter(Boolean).join(' – ')
  const year = known(h.Date)?.slice(0, 4)
  const where = [known(h.Event) || known(h.Site), year && !/\?/.test(year) ? year : ''].filter(Boolean).join(' ')
  return { players, where }
}

export const countVariations = (l: LineData): number =>
  Object.values(l.variations ?? {}).reduce((a, vs) => a + vs.reduce((b, v) => b + 1 + countVariations(v), 0), 0)

const IT_TO_EN: Record<string, string> = { C: 'N', A: 'B', T: 'R', D: 'Q', R: 'K', P: 'P' }

/** "Cxe5" → "Nxe5", "Rh1" → "Kh1", "e8=D" → "e8=Q". */
export const italianToSan = (san: string) =>
  san.replace(/^[CATDRP]/, (c) => IT_TO_EN[c]).replace(/=([CATD])/, (_, c: string) => '=' + IT_TO_EN[c])

function usesItalian(nodes: PNode[]): boolean {
  return nodes.some((n) => /^[CATD][a-h1-8x]/.test(n.san) || /=[CATD]/.test(n.san) || n.vars.some(usesItalian))
}
