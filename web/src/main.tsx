import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import App from './App';
import { LocationProvider } from './lib/location';
import { AppDataProvider } from './lib/appdata';
import { registerSW } from './lib/push';

registerSW().catch(() => {});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AppDataProvider>
        <LocationProvider>
          <App />
        </LocationProvider>
      </AppDataProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
