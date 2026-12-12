import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { Home } from './components/Home'
import { CURRENT } from './workspace'
import './styles.css'

// "/" and unknown paths → /Home; a page path in any case → its canonical spelling
if (!CURRENT && location.pathname !== '/Home') history.replaceState(null, '', '/Home')
else if (CURRENT && location.pathname !== CURRENT.path) history.replaceState(null, '', CURRENT.path)
document.title = CURRENT ? `${CURRENT.name} · Studio` : 'Studio · Pagine'

createRoot(document.getElementById('root')!).render(<StrictMode>{CURRENT ? <App /> : <Home />}</StrictMode>)
