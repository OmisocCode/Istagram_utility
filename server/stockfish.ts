import { spawn } from 'node:child_process'
import { cpus } from 'node:os'
import { createInterface } from 'node:readline'
import { config, log } from './config.ts'

/**
 * Stockfish over UCI: evaluates a list of positions (FEN) for the "Analizza con Stockfish" import.
 * One engine process per request, MultiPV 2 (the 2nd line tells "only good move" apart), fixed time per position.
 * Scores are from the side to move's point of view.
 */

export interface EngineLine {
  cp?: number
  mate?: number // > 0: side to move mates in N; < 0: gets mated; 0: already mated
  pv: string[] // UCI moves
}

export interface PositionEval {
  lines: EngineLine[] // best first (max 2)
}

const THREADS = Math.max(1, Math.min(4, cpus().length - 1))

export async function analyzePositions(fens: string[], ms: number, onProgress: (done: number) => void): Promise<PositionEval[]> {
  const sf = spawn(config.stockfish.path, [], { stdio: ['pipe', 'pipe', 'ignore'] })
  const failed = new Promise<never>((_, reject) => sf.on('error', (e) => reject(new Error((e as NodeJS.ErrnoException).code === 'ENOENT' ? `Stockfish non trovato in ${config.stockfish.path}` : String(e)))))
  const rl = createInterface({ input: sf.stdout })
  let waiter: ((line: string) => void) | null = null
  rl.on('line', (l) => waiter?.(l))
  const send = (cmd: string) => sf.stdin.write(cmd + '\n')
  const until = (pred: (l: string) => boolean, onLine?: (l: string) => void) =>
    Promise.race([
      failed,
      new Promise<string>((resolve) => {
        waiter = (l) => {
          onLine?.(l)
          if (pred(l)) {
            waiter = null
            resolve(l)
          }
        }
      }),
    ])

  const t0 = Date.now()
  try {
    send('uci')
    await until((l) => l === 'uciok')
    send(`setoption name Threads value ${THREADS}`)
    send('setoption name Hash value 128')
    send('setoption name MultiPV value 2')
    send('isready')
    await until((l) => l === 'readyok')

    const out: PositionEval[] = []
    for (let i = 0; i < fens.length; i++) {
      const lines: EngineLine[] = []
      send(`position fen ${fens[i]}`)
      send(`go movetime ${ms}`)
      await until(
        (l) => l.startsWith('bestmove'),
        (l) => {
          // (no legal moves → "info depth 0 score mate 0" or "score cp 0" for stalemate, without multipv/pv)
          const s = l.match(/^info .*\bscore (cp|mate) (-?\d+)/)
          if (!s || /\b(lowerbound|upperbound)\b/.test(l)) return
          const k = Number(l.match(/\bmultipv (\d+)/)?.[1] ?? 1) - 1
          const pv = l.match(/ pv (.+)$/)?.[1].trim().split(' ') ?? []
          lines[k] = { ...(s[1] === 'cp' ? { cp: Number(s[2]) } : { mate: Number(s[2]) }), pv }
        },
      )
      out.push({ lines: lines.length ? lines.filter(Boolean) : [{ mate: 0, pv: [] }] })
      onProgress(i + 1)
    }
    log('stockfish.done', { positions: fens.length, ms: Date.now() - t0, threads: THREADS, msPerPosition: ms })
    return out
  } finally {
    send('quit')
    setTimeout(() => sf.kill('SIGKILL'), 1000).unref()
  }
}
