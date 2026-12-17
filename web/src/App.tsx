import { NavLink, Route, Routes } from 'react-router-dom';
import { useAppData } from './lib/appdata';
import Home from './pages/Home';
import MapPage from './pages/MapPage';
import Search from './pages/Search';
import Favorites from './pages/Favorites';
import Alerts from './pages/Alerts';
import Settings from './pages/Settings';
import ProductPage from './pages/ProductPage';

const NAV = [
  { to: '/', label: 'Accueil', icon: '⌂' },
  { to: '/carte', label: 'Carte', icon: '🗺' },
  { to: '/recherche', label: 'Recherche', icon: '⌕' },
  { to: '/favoris', label: 'Favoris', icon: '★' },
  { to: '/alertes', label: 'Alertes', icon: '🔔' },
  { to: '/parametres', label: 'Paramètres', icon: '⚙' },
];

export default function App() {
  const { unread, demoMode } = useAppData();
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <img src="/icon.svg" alt="" width={36} height={36} />
          <div>
            <div className="brand-name">Pokémon Stock Finder</div>
            <div className="brand-sub">Stocks TCG près de chez vous</div>
          </div>
        </div>
        <nav>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              <span className="nav-icon">{n.icon}</span>
              <span className="nav-label">{n.label}</span>
              {n.to === '/alertes' && unread > 0 && <span className="badge-count">{unread > 99 ? '99+' : unread}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot muted small">
          Application non officielle, non affiliée à Nintendo, The Pokémon Company ou aux enseignes citées. Données magasins © contributeurs OpenStreetMap.
        </div>
      </aside>
      <main className="content">
        {demoMode && (
          <div className="demo-banner">
            <strong>MODE DÉMONSTRATION</strong> — les éléments marqués <span className="demo-badge">DÉMO</span> sont fictifs (magasins, prix et stocks inventés). Désactivez-le dans
            Paramètres.
          </div>
        )}
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/carte" element={<MapPage />} />
          <Route path="/recherche" element={<Search />} />
          <Route path="/favoris" element={<Favorites />} />
          <Route path="/alertes" element={<Alerts />} />
          <Route path="/parametres" element={<Settings />} />
          <Route path="/produit/:id" element={<ProductPage />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </main>
    </div>
  );
}
