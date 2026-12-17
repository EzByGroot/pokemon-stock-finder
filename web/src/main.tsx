import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import App from './App';
import { LocationProvider } from './lib/location';
import { AppDataProvider } from './lib/appdata';
import { registerSW } from './lib/push';
import { IS_PREVIEW } from './lib/api';

// L'aperçu tourne dans un cadre isolé : navigation en mémoire, pas de service worker.
const Router = IS_PREVIEW ? MemoryRouter : BrowserRouter;

if (!IS_PREVIEW) registerSW().catch(() => {});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Router>
      <AppDataProvider>
        <LocationProvider>
          <App />
        </LocationProvider>
      </AppDataProvider>
    </Router>
  </React.StrictMode>,
);
