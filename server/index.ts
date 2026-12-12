import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { config, log, newsTelegram } from './config.ts'
import { listReady, putReady, removeReady } from './ready.ts'
import { notifyReady, startBot } from './telegram.ts'
import { getCuriosities, type GameInfo } from './curiosity.ts'
import { analyzePositions } from './stockfish.ts'
import { editionStatus, listEditions, startEdition } from './newsroom.ts'
import { newsPosts, newsPostSynced, setNewsBrand, startNewsBot } from './newsbot.ts'
import { listPlayers, playerImage, removePlayer, savePlayer } from './players.ts'

/**
 * Local API for ChesSpace Studio (reached by the site through the Vite proxy on /api):
 *   GET    /api/health            → which services are configured
 *   GET    /api/ready             → posts available on the Telegram bot
 *   PUT    /api/ready/:id         → upload the ZIP of a post marked "Pronto" (headers: x-post-name, x-rubrica, x-updated-at)
 *   DELETE /api/ready/:id         → remove a post from the bot (status no longer "Pronto")
 *   POST   /api/analyze           → Stockfish evaluation of positions ({ fens: string[], scale? }); NDJSON stream of progress + result
 *   GET    /api/giocatori         → players registry (censimento) for the "Sfidanti" cover
 *   GET    /api/giocatori/img/:f  → a player's medallion
 *   POST   /api/giocatori         → new player ({ nome, info, bianco?, nero? } images as dataURL)
 *   PUT    /api/giocatori/:id     → update (image: dataURL = replace, null = remove, missing = keep)
 *   DELETE /api/giocatori/:id     → remove
 *   POST   /api/edizione         → AItalia News: start today's edition ({ force? }; the giornalisti newsroom runs in background)
 *   GET    /api/edizione         → edition job status (progress, result)
 *   GET    /api/edizioni         → saved editions, newest first (the studio imports those made from Telegram)
 *   GET    /api/news/posts       → AItalia News posts on its Telegram bot
 *   PUT    /api/news/posts/:id   → upload a post's ZIP (headers: x-post-name, x-rubrica, x-updated-at, x-date, x-status)
 *   DELETE /api/news/posts/:id   → remove a post from the bot
 *   PUT    /api/news/brand       → brand used when the server renders an edition ({ name, handle, fontTitle, fontBody, logo })
 *   POST   /api/curiosities       → CURIOSITY (Claude Code agent) curiosities for a game ({ game: GameInfo, force?: boolean })
 */

const MAX_BODY = 60 * 1024 * 1024

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY) {
        reject(new Error('file troppo grande'))
        req.destroy()
      } else parts.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(parts)))
    req.on('error', reject)
  })
}

const send = (res: ServerResponse, status: number, data: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}

const header = (req: IncomingMessage, k: string) => decodeURIComponent(String(req.headers[k] ?? ''))

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const path = url.pathname
  try {
    if (req.method === 'GET' && path === '/api/health')
      return send(res, 200, { ok: true, telegram: !!config.telegram.token, partners: config.telegram.allowed.length, curiosity: true, stockfish: existsSync(config.stockfish.path), newsTelegram: !!newsTelegram.token, newsPartners: newsTelegram.allowed.length })

    if (path === '/api/edizione' && req.method === 'GET') return send(res, 200, editionStatus())
    if (path === '/api/edizione' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}') as { force?: boolean }
      return send(res, 200, startEdition(!!body.force))
    }

    if (path === '/api/edizioni' && req.method === 'GET') return send(res, 200, listEditions())

    if (path === '/api/news/brand' && req.method === 'PUT') {
      setNewsBrand(JSON.parse((await readBody(req)).toString('utf8') || '{}'))
      return send(res, 200, { ok: true })
    }
    if (path === '/api/news/posts' && req.method === 'GET') return send(res, 200, newsPosts.list().map(({ file: _file, ...p }) => p))
    const n = path.match(/^\/api\/news\/posts\/([\w-]+)$/)
    if (n && req.method === 'PUT') {
      const zip = await readBody(req)
      if (zip.length < 22 || zip.readUInt32LE(0) !== 0x04034b50) return send(res, 400, { error: 'non è uno ZIP' })
      const { post, isNew, previous } = newsPosts.put(
        {
          id: n[1],
          name: header(req, 'x-post-name') || n[1],
          rubrica: header(req, 'x-rubrica'),
          updatedAt: Number(req.headers['x-updated-at']) || Date.now(),
          date: header(req, 'x-date') || undefined,
          status: header(req, 'x-status') || undefined,
          source: 'studio',
        },
        zip,
      )
      log('news_posts.put', { id: post.id, name: post.name, status: post.status, size: post.size, isNew })
      newsPostSynced(post, previous)
      return send(res, 200, post)
    }
    if (n && req.method === 'DELETE') return send(res, 200, { removed: newsPosts.remove(n[1]) })

    if (req.method === 'GET' && path === '/api/ready') return send(res, 200, listReady().map(({ file: _file, ...p }) => p))

    const m = path.match(/^\/api\/ready\/([\w-]+)$/)
    if (m && req.method === 'PUT') {
      const zip = await readBody(req)
      if (zip.length < 22 || zip.readUInt32LE(0) !== 0x04034b50) return send(res, 400, { error: 'non è uno ZIP' })
      const { post, isNew } = putReady(
        { id: m[1], name: header(req, 'x-post-name') || m[1], rubrica: header(req, 'x-rubrica'), updatedAt: Number(req.headers['x-updated-at']) || Date.now() },
        zip,
      )
      log('ready.put', { id: post.id, name: post.name, size: post.size, isNew })
      if (isNew) notifyReady(post).catch(() => {})
      return send(res, 200, post)
    }
    if (m && req.method === 'DELETE') {
      const removed = removeReady(m[1])
      log('ready.delete', { id: m[1], removed })
      return send(res, 200, { removed })
    }

    if (req.method === 'POST' && path === '/api/analyze') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}') as { fens?: string[]; scale?: number }
      const fens = (body.fens ?? []).filter((f) => typeof f === 'string' && f.split(' ').length >= 4).slice(0, 1200)
      if (!fens.length) return send(res, 400, { error: 'nessuna posizione' })
      const ms = Math.min(5000, Math.max(50, config.stockfish.msPerPosition * (Number(body.scale) || 1))) // scale: deeper second look
      // NDJSON: {"done":n,"total":N} lines while it works, then {"result":[...]} (or {"error":...})
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache' })
      const line = (o: unknown) => res.write(JSON.stringify(o) + '\n')
      try {
        const result = await analyzePositions(fens, ms, (done) => line({ done, total: fens.length }))
        line({ result })
      } catch (e) {
        log('stockfish.error', { error: String(e) })
        line({ error: (e as Error).message })
      }
      return res.end()
    }

    if (req.method === 'POST' && path === '/api/curiosities') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}') as { game?: GameInfo; force?: boolean }
      if (!body.game) return send(res, 400, { error: 'manca game' })
      return send(res, 200, await getCuriosities(body.game, !!body.force))
    }

    if (path.startsWith('/api/giocatori')) {
      const img = path.match(/^\/api\/giocatori\/img\/([^/]+)$/)
      if (img && req.method === 'GET') {
        const f = playerImage(decodeURIComponent(img[1]))
        if (!f) return send(res, 404, { error: 'immagine non trovata' })
        res.writeHead(200, { 'Content-Type': f.mime, 'Cache-Control': 'no-cache' })
        return res.end(f.data)
      }
      if (path === '/api/giocatori' && req.method === 'GET') return send(res, 200, listPlayers())
      const one = path.match(/^\/api\/giocatori(?:\/([a-z0-9-]+))?$/)
      try {
        if (one && req.method === 'POST' && !one[1]) return send(res, 200, savePlayer(null, JSON.parse((await readBody(req)).toString('utf8') || '{}')))
        if (one?.[1] && req.method === 'PUT') return send(res, 200, savePlayer(one[1], JSON.parse((await readBody(req)).toString('utf8') || '{}')))
        if (one?.[1] && req.method === 'DELETE') return send(res, 200, { removed: removePlayer(one[1]) })
      } catch (e) {
        return send(res, 400, { error: (e as Error).message })
      }
    }

    send(res, 404, { error: 'not found' })
  } catch (e) {
    log('api.error', { path, error: String(e) })
    send(res, 500, { error: (e as Error).message })
  }
})

// a bug in one request must not take the whole studio down
process.on('unhandledRejection', (e) => log('server.unhandled', { error: String(e) }))
process.on('uncaughtException', (e) => log('server.uncaught', { error: String(e), stack: e.stack?.split('\n').slice(0, 3).join(' | ') }))

server.listen(config.port, '127.0.0.1', () => {
  log('server.started', { url: `http://127.0.0.1:${config.port}`, telegram: !!config.telegram.token })
  execFile(config.curiosity.bin, ['--version'], (e, out) =>
    log('curiosity.cli', e ? { ok: false, error: 'Claude Code non trovato: CURIOSITY non funzionerà' } : { ok: true, version: out.trim(), model: config.curiosity.model }),
  )
  startBot().catch((e) => log('telegram.fatal', { error: String(e) }))
  startNewsBot().catch((e) => log('newsbot.fatal', { error: String(e) }))
})
