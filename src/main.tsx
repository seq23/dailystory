import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { loadScriptFonts } from './fonts'
import './index.css'

import i18n from './i18n/config'
import './services/simpleAudioCoordinator'
// Import enhanced error suppression FIRST to catch all errors early
import './utils/errorSuppressionManager'
// Initialize debug logger service
import './services/DebugLogger'
// Keep a ?billing= link from the trial-ending email across sign-in (src/lib/billingIntent.ts).
import './lib/billingIntent'

// GLOBAL AUDIO SERVICE EXPOSURE - For AudioPlaybackTester and debugging
import { charlotteVoiceService } from './services/CharlotteVoiceService';
import { SmartElevenLabsTTS } from './services/smartElevenLabsTTS';

// Expose unified Charlotte audio service globally for testing and debugging
if (typeof window !== 'undefined') {
  (window as any).__CharlotteVoiceService = charlotteVoiceService;
  (window as any).SmartElevenLabsTTS = SmartElevenLabsTTS;
}

i18n.on('languageChanged', loadScriptFonts);
loadScriptFonts(i18n.resolvedLanguage || i18n.language || 'en');

// A screen's code is fetched when it is first opened. After a new publish an open tab can ask
// for a file that is gone; reload once to get the new build (never in a loop).
// Vite docs, "Building for Production": Load Error Handling.
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('t2r_chunk_reload') || 0);
  if (Date.now() - last < 60_000) return;
  sessionStorage.setItem('t2r_chunk_reload', String(Date.now()));
  event.preventDefault();
  window.location.reload();
});

// Tells the start-up watchdog in index.html that the app is running, so it never shows
// "Something stopped Time-2-Read from loading" over a working page.
function Booted() {
  useEffect(() => {
    (window as any).__t2rBooted = true;
    const banner = document.getElementById('t2r-boot-banner');
    if (banner) { banner.hidden = true; banner.style.display = 'none'; }
  }, []);
  return null;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Booted />
    <App />
  </StrictMode>
);
