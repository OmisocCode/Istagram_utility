import { useEffect } from 'react'
import { create } from 'zustand'
import { loadPieceSet, type PieceImages } from './chess/pieces'
import { ensureFonts } from './render/text'
import { preloadGraphics } from './graphics'
import { FONTS } from './defaults'

interface Assets {
  fontsVersion: number
  pieces: Record<string, PieceImages>
}

export const useAssets = create<Assets>(() => ({ fontsVersion: 0, pieces: {} }))

let fontsStarted = false
export function useFontsReady() {
  const v = useAssets((s) => s.fontsVersion)
  useEffect(() => {
    if (fontsStarted) return
    fontsStarted = true
    ensureFonts([...FONTS, 'JetBrains Mono']).then(() => useAssets.setState((s) => ({ fontsVersion: s.fontsVersion + 1 })))
    document.fonts?.addEventListener?.('loadingdone', () => useAssets.setState((s) => ({ fontsVersion: s.fontsVersion + 1 })))
  }, [])
  return v
}

export function usePieces(set: string): PieceImages | undefined {
  const p = useAssets((s) => s.pieces[set])
  useEffect(() => {
    if (p) return
    Promise.all([loadPieceSet(set), preloadGraphics()]).then(([imgs]) => useAssets.setState((s) => ({ pieces: { ...s.pieces, [set]: imgs } })))
  }, [set, p])
  return p
}
