import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, log } from './config.ts'

/**
 * Players registry ("censimento") for the "Sfidanti" cover: name, title/Elo and the two medallions
 * the user makes by hand (white frame for when the player has White, black frame for Black).
 *   giocatori/giocatori.json   list
 *   giocatori/<id>-bianco.png  medallion with the white frame (and -nero)
 */

export const DIR = join(ROOT, 'giocatori')
const LIST = join(DIR, 'giocatori.json')
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }

export type Variant = 'bianco' | 'nero'
export interface Player { id: string; nome: string; info: string; bianco: string | null; nero: string | null; updatedAt: number }

export const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

function read(): Player[] {
  if (!existsSync(LIST)) seed()
  try {
    return JSON.parse(readFileSync(LIST, 'utf8')) as Player[]
  } catch {
    return []
  }
}
const write = (list: Player[]) => writeFileSync(LIST, JSON.stringify(list.sort((a, b) => a.nome.localeCompare(b.nome)), null, 2))

/** First run: the medallions already made (output/medaglioni) become the first entries. */
function seed() {
  mkdirSync(DIR, { recursive: true })
  const src = join(ROOT, 'output', 'medaglioni')
  const known: [string, string][] = [['carlsen', 'Magnus Carlsen'], ['gukesh', 'Gukesh D'], ['nepomniachtchi', 'Ian Nepomniachtchi'], ['sindarov', 'Javokhir Sindarov']]
  const list: Player[] = []
  for (const [id, nome] of known) {
    const p: Player = { id, nome, info: '', bianco: null, nero: null, updatedAt: Date.now() }
    for (const [v, frame] of [['bianco', 'bianca'], ['nero', 'nera']] as const) {
      const f = join(src, `${id}-cornice-${frame}.png`)
      if (existsSync(f)) {
        copyFileSync(f, join(DIR, `${id}-${v}.png`))
        p[v] = `${id}-${v}.png`
      }
    }
    if (p.bianco || p.nero) list.push(p)
  }
  write(list)
  log('players.seeded', { count: list.length })
}

export const listPlayers = () => read()

export function playerImage(file: string): { data: Buffer; mime: string } | null {
  if (!/^[a-z0-9-]+-(bianco|nero)\.(png|jpg|webp)$/.test(file)) return null // no paths from outside the folder
  const f = join(DIR, file)
  return existsSync(f) ? { data: readFileSync(f), mime: MIME[file.split('.').pop()!] } : null
}

/** Image as dataURL → saved file name. */
function saveImage(id: string, v: Variant, dataUrl: string): string {
  const m = dataUrl.match(/^data:image\/(png|jpeg|webp);base64,(.+)$/)
  if (!m) throw new Error('immagine non valida (PNG, JPG o WebP)')
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1]
  for (const e of ['png', 'jpg', 'webp']) rmSync(join(DIR, `${id}-${v}.${e}`), { force: true })
  const file = `${id}-${v}.${ext}`
  writeFileSync(join(DIR, file), Buffer.from(m[2], 'base64'))
  return file
}

/** Create or update. Images: dataURL = replace, null = remove, undefined = keep. */
export function savePlayer(id: string | null, body: { nome?: string; info?: string; bianco?: string | null; nero?: string | null }): Player {
  const nome = String(body.nome ?? '').trim()
  if (!nome) throw new Error('manca il nome')
  const list = read()
  const newId = id ?? slug(nome)
  if (!newId) throw new Error('nome non valido')
  if (list.some((x) => x.id !== id && (x.id === newId || slug(x.nome) === slug(nome)))) throw new Error(`${nome} è già nel censimento`)
  let p = list.find((x) => x.id === newId)
  if (!p) {
    if (id) throw new Error('giocatore non trovato')
    p = { id: newId, nome, info: '', bianco: null, nero: null, updatedAt: 0 }
    list.push(p)
  }
  p.nome = nome
  p.info = String(body.info ?? p.info).trim()
  for (const v of ['bianco', 'nero'] as const) {
    if (body[v] === null) {
      if (p[v]) rmSync(join(DIR, p[v]!), { force: true })
      p[v] = null
    } else if (typeof body[v] === 'string') p[v] = saveImage(p.id, v, body[v] as string)
  }
  p.updatedAt = Date.now()
  write(list)
  log('players.saved', { id: p.id, bianco: !!p.bianco, nero: !!p.nero })
  return p
}

export function removePlayer(id: string): boolean {
  const list = read()
  const p = list.find((x) => x.id === id)
  if (!p) return false
  for (const f of [p.bianco, p.nero]) if (f) rmSync(join(DIR, f), { force: true })
  write(list.filter((x) => x !== p))
  log('players.removed', { id })
  return true
}
