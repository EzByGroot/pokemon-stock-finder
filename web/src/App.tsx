import { NavLink, Route, Routes } from 'react-router-dom';
import { useAppData } from './lib/appdata';
import { IS_PREVIEW } from './lib/api';
import { IconBell, IconHome, IconMap, IconSearch, IconSettings, IconStar } from './components/Icons';
import Home from './pages/Home';
import MapPage from './pages/MapPage';
import Search from './pages/Search';
import Favorites from './pages/Favorites';
import Alerts from './pages/Alerts';
import Settings from './pages/Settings';
import ProductPage from './pages/ProductPage';

const NAV = [
  { to: '/', label: 'Accueil', Icon: IconHome },
  { to: '/carte', label: 'Carte', Icon: IconMap },
  { to: '/recherche', label: 'Recherche', Icon: IconSearch },
  { to: '/favoris', label: 'Favoris', Icon: IconStar },
  { to: '/alertes', label: 'Alertes', Icon: IconBell },
  { to: '/parametres', label: 'Réglages', Icon: IconSettings },
];

export default function App() {
  const { unread, demoMode } = useAppData();
  return (
    <div className={`app ${demoMode ? 'with-demo' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={36} height={36} />
          <div>
            <div className="brand-name">Pokémon Stock Finder</div>
            <div className="brand-sub">Stocks TCG près de chez vous</div>
          </div>
        </div>
        <nav>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              <span className="nav-icon">
                <n.Icon />
              </span>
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
        {IS_PREVIEW ? (
          <div className="demo-banner">
            <strong>APERÇU DÉMO</strong>
            <span className="hide-mobile"> — magasins, prix et stocks fictifs, simulés dans le navigateur. Les vraies sources (magasins OpenStreetMap, pages produits, notifications push) nécessitent le serveur.</span>
            <span className="show-mobile"> · données fictives, sans serveur</span>
          </div>
        ) : demoMode && (
          <div className="demo-banner">
            <strong>MODE DÉMO</strong> <span className="hide-mobile">— les éléments marqués <span className="demo-badge">DÉMO</span> sont fictifs (magasins, prix et stocks inventés). Désactivez-le dans
            Paramètres.</span><span className="show-mobile"> · données fictives, à désactiver dans Réglages</span>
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
