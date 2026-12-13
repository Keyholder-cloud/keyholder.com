import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { detectServer } from './data/api';
import './styles/tokens.css';
import './styles/app.css';
import './styles/styles.css';
import './styles/landing.css';
import './styles/support.css';
import './styles/tools.css';

// A website page opened at its real address (keyholder.cloud/welcome/pricing, as search engines list it) is
// shown by the app's hash route (#/welcome/pricing); without this the home page would show instead.
if (/^\/welcome(\/|$)/.test(window.location.pathname) && !window.location.hash) {
  window.history.replaceState(null, '', `/#${window.location.pathname.replace(/\/+$/, '')}${window.location.search}`);
}


// Find out first whether a Keyholder server is behind this page (accounts on the server) or not
// (everything in this browser). It takes one quick request, or nothing in the Claude preview.
void detectServer().finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  // The loading screen (index.html) fades out once the first screen is drawn.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const boot = document.getElementById('kh-boot');
    if (!boot) return;
    boot.classList.add('done');
    setTimeout(() => boot.remove(), 400);
  }));
});
