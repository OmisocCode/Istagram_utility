import { newSlide } from './defaults'
import type { Slide } from './types'

import { NEWS_ACTIONS, NEWS_CLOSING_BODY } from './render/news.ts'
export { NEWS_ACTIONS, NEWS_CLOSING_BODY } // defined next to the renderer, which the server shares

/** Frame the existing editorial content without rewriting headlines, sources or body. */
export function frameNewsSlides(slides: Slide[]): Slide[] {
  return [
    { ...newSlide('cover'), title: 'Le notizie.\nTre prospettive.', subtitle: 'COME LEGGERE IL POST',
      body: 'Ogni notizia con la lettura di entrambe le parti: chi è di destra non sente solo la destra, chi è di sinistra non sente solo la sinistra. Informazione equilibrata, senza bolle.',
      items: ['Verde · Un tema in primo piano a sinistra', 'Bianco · Un fatto, senza schieramenti', 'Rosso · Un tema in primo piano a destra'], showBoard: false },
    ...slides,
    { ...newSlide('cta'), title: 'Il confronto\ncontinua con te.', subtitle: 'RESTA NEL CONFRONTO',
      body: NEWS_CLOSING_BODY,
      items: [...NEWS_ACTIONS], showBoard: false },
  ]
}
