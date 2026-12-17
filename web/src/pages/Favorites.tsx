import { Link } from 'react-router-dom';
import { api, qs } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { useLocation2 } from '../lib/location';
import { useAppData } from '../lib/appdata';
import { ProductCard } from '../components/ProductCard';
import { Empty, Spinner } from '../components/ui';
import { RadiusSlider } from '../components/RadiusSlider';
import type { AlertRule, Product } from '../lib/types';

export default function Favorites() {
  const { position, radiusKm, setRadiusKm } = useLocation2();
  const { favorites, version } = useAppData();
  const { data, loading } = useAsync(
    () =>
      Promise.all([
        api.get<{ products: Product[] }>(`/api/products${qs({ lat: position.lat, lon: position.lon, radius: radiusKm, sort: 'availability' })}`),
        api.get<{ rules: AlertRule[] }>('/api/alerts'),
      ]),
    [position.lat, position.lon, radiusKm, version, favorites.size],
  );
  const products = data?.[0].products.filter((p) => favorites.has(p.id)) ?? [];
  const alerted = new Set(data?.[1].rules.filter((r) => r.enabled).map((r) => r.productId));

  return (
    <div className="page">
      <header className="page-head">
        <h1>Favoris</h1>
        <p className="muted hide-mobile">Les produits que vous suivez, avec leur disponibilité dans votre rayon.</p>
      </header>
      <RadiusSlider value={radiusKm} onChange={setRadiusKm} compact />
      {loading && !data && <Spinner />}
      {data && products.length === 0 && (
        <Empty title="Aucun produit suivi" icon="☆">
          Ajoutez des produits avec l'étoile ☆ depuis la <Link to="/recherche">recherche</Link>.
        </Empty>
      )}
      <div className="grid">
        {products.map((p) => (
          <div key={p.id} className="fav-wrap">
            <ProductCard product={p} />
            <div className="fav-foot small">{alerted.has(p.id) ? <span className="txt-ok">🔔 Alerte active</span> : <Link to={`/produit/${encodeURIComponent(p.id)}`}>Créer une alerte →</Link>}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
