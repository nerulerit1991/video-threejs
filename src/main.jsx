import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import Studio from './Studio.jsx'
import Sculpt from './Sculpt.jsx'
import './index.css'

// Chibi Studio is the main page. #sculpt = sculpted head prototype.
const PAGES = { '#sculpt': Sculpt }
const Page = PAGES[window.location.hash] || Studio
window.addEventListener('hashchange', () => window.location.reload())

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Page />
  </StrictMode>,
)
