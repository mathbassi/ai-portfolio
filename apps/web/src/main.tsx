import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App';
import { parseRoute } from './routes';
import { warmVoices } from './services/speech';
import './styles/index.css';

const root = document.getElementById('root')!;
const app = (
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
);
// Filters live in the query, which the pre-rendered HTML knows nothing about, and every
// unknown address gets the same 404 page. Hydrating those would be a mismatch.
const matches =
  root.firstElementChild && !location.search && parseRoute(location.pathname).page !== 'not-found';
if (matches) hydrateRoot(root, app);
else createRoot(root).render(app);
warmVoices();
