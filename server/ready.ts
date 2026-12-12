import { mkdirSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { config } from './config.ts'

/**
 * Posts stored as ready-to-download ZIP files for a Telegram bot.
 *   server/data/ready/       ChesSpace: posts marked "Pronto"
 *   server/data/news-posts/  AItalia News: every post of the page (any status) + editions made by /day_news
 */
export interface ReadyPost {
  id: string
  name: string
  rubrica: string
  updatedAt: number // post.updatedAt when the ZIP was built
  uploadedAt: number
  size: number
  file: string
  date?: string // planned date yyyy-mm-dd (AItalia News)
  status?: string // post status in the studio (AItalia News)
  source?: 'studio' | 'bot' // AItalia News: made in the studio or by /day_news
}
export type ReadyMeta = Omit<ReadyPost, 'file' | 'uploadedAt' | 'size'>

const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)

export function createZipStore(sub: string) {
  const dir = join(config.dataDir, sub)
  const indexFile = join(dir, 'index.json')
  mkdirSync(dir, { recursive: true })

  const load = (): Record<string, ReadyPost> => (existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : {})
  const save = (idx: Record<string, ReadyPost>) => writeFileSync(indexFile, JSON.stringify(idx, null, 1))

  return {
    list: (): ReadyPost[] => Object.values(load()).sort((a, b) => b.uploadedAt - a.uploadedAt),

    get(id: string): (ReadyPost & { path: string }) | null {
      const p = load()[safeId(id)]
      if (!p) return null
      const path = join(dir, p.file)
      return existsSync(path) ? { ...p, path } : null
    },

    /** isNew = the post was not on the list before; previous = the entry it replaced. */
    put(meta: ReadyMeta, zip: Buffer): { post: ReadyPost; isNew: boolean; previous?: ReadyPost } {
      const idx = load()
      const id = safeId(meta.id)
      if (!id) throw new Error('id non valido')
      const previous = idx[id]
      const file = `${id}.zip`
      writeFileSync(join(dir, file), zip)
      idx[id] = { ...meta, id, file, uploadedAt: Date.now(), size: zip.length }
      save(idx)
      return { post: idx[id], isNew: !previous, previous }
    },

    remove(id: string) {
      const idx = load()
      const p = idx[safeId(id)]
      if (!p) return false
      rmSync(join(dir, p.file), { force: true })
      delete idx[p.id]
      save(idx)
      return true
    },
  }
}

// ChesSpace (unchanged API)
const ready = createZipStore('ready')
export const listReady = ready.list
export const getReady = ready.get
export const removeReady = ready.remove
export const putReady = (meta: ReadyMeta, zip: Buffer) => ready.put(meta, zip)
