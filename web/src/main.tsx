import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/features.css'
import './styles/campaigns.css'
import './styles/account.css'
import './styles/creator-form.css'
import './styles/brands.css'
import './styles/mobile.css'
import App from './App.tsx'
import './styles/v3.css'
import './styles/v5.css'
import './styles/v6.css'
import './styles/match.css'
import './styles/bulkbar.css'
import './styles/autopilot.css'
import './styles/popups.css'
import './styles/channels.css'
import './styles/people.css'
import './styles/road.css'
import './styles/brandReport.css'
import './styles/sauce.css'
import './styles/phone.css'
import './styles/audience.css'
import './styles/bench.css'
import './styles/mail.css'
import './styles/country.css'
import { startFaviconAnimation } from './lib/favicon'
import { installSauceFx } from './lib/sauceFx'
import { bootUpdateCheck } from './lib/appUpdate'

// Drop the old login-lock store (replaced by .v2 with fair decay).
try { localStorage.removeItem('influenceflow.login-attempts') } catch { /* ignore */ }

startFaviconAnimation()
installSauceFx()
bootUpdateCheck()

// Drop the ?v=<build> cache-buster an update reload adds, keeping URLs clean.
try {
  const url = new URL(window.location.href)
  if (url.searchParams.has('v')) {
    url.searchParams.delete('v')
    window.history.replaceState(window.history.state, '', url.toString())
  }
} catch { /* ignore */ }

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Quick returns: the app's fixed files from a local cache (public/sw.js). Never data, never the page itself.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}) })
}
