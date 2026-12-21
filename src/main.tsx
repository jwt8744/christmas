import { createRoot } from 'react-dom/client'
import '@fontsource/libre-baskerville/latin-400.css'
import App from './App'
import './style.css'

const root = createRoot(document.getElementById('root')!)
function showGift() {
  root.render(<App key={location.hash} />)
}
showGift()
window.addEventListener('hashchange', showGift)
