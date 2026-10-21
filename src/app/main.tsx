import '@fontsource/barlow/400.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow/700.css'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import '../index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { ReposProvider } from '../data/ReposProvider'
import { App } from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ReposProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ReposProvider>
  </StrictMode>,
)
