const PIECES = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP']

export type PieceImages = Record<string, HTMLImageElement>

const sets = new Map<string, Promise<PieceImages>>()
const ready = new Map<string, PieceImages>()

export function loadPieceSet(name: string): Promise<PieceImages> {
  let p = sets.get(name)
  if (!p) {
    p = Promise.all(
      PIECES.map(
        (code) =>
          new Promise<[string, HTMLImageElement]>((resolve, reject) => {
            const img = new Image()
            img.onload = () => resolve([code, img])
            img.onerror = reject
            img.src = pieceUrl(name, code)
          }),
      ),
    ).then((entries) => {
      const imgs = Object.fromEntries(entries)
      ready.set(name, imgs)
      return imgs
    })
    sets.set(name, p)
  }
  return p
}

export const getPieceSet = (name: string): PieceImages | undefined => ready.get(name)

export const pieceUrl = (set: string, code: string) => `/pieces/${set}/${code}.${set === 'chesspace' ? 'webp' : 'svg'}`
