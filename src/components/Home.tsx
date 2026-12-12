import { PAGES } from '../workspace'

/** /Home: choose the Instagram page to work on. */
export function Home() {
  return (
    <div className="home">
      <h1>Su quale pagina lavoriamo?</h1>
      <div className="home-pages">
        {Object.values(PAGES).map((p) => (
          <a key={p.id} className="home-page" href={p.path}>
            {p.news ? <img src="/graphics/aitalia-news-logo.png" alt="" /> : p.images ? <img src="/graphics/emblem.webp" alt="" /> : <span className="home-initial">{p.name[0]}</span>}
            <b>{p.name}</b>
            <small>{p.description}</small>
          </a>
        ))}
      </div>
    </div>
  )
}
