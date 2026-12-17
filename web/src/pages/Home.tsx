import { Link } from 'react-router-dom';
import { api, qs } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { useLocation2 } from '../lib/location';
import { useAppData } from '../lib/appdata';
import { LocationBar } from '../components/LocationBar';
import { Empty, Notice, OfferRow, Spinner } from '../components/ui';
import type { Coverage, StockItem } from '../lib/types';
import { timeAgo } from '../lib/format';

interface SummaryResponse {
  coverage: Coverage;
  storesCount: number;
  retailersNearby: { id: string; count: number }[];
  productsAvailable: number;
  offersAvailable: number;
  storesWithStock: number;
  latestAvailable: StockItem[];
  nearestAvailable: StockItem[];
  demoMode: boolean;
  lastCheckAt: string | null;
}

export default function Home() {
  const { position, radiusKm } = useLocation2();
  const { retailerById, version } = useAppData();
  const { data, loading, error } = useAsync(
    () => api.get<SummaryResponse>(`/api/summary${qs({ lat: position.lat, lon: position.lon, radius: radiusKm })}`),
    [position.lat, position.lon, radiusKm, version],
  );

  return (
    <div className="page">
      <header className="page-head hero">
        <div>
          <h1>
            Les stocks Pokémon <span className="grad">autour de vous</span>
          </h1>
          <p className="muted hide-mobile">ETB, displays, boosters, coffrets, UPC… repérez les magasins qui ont du stock, puis allez l'acheter sur place.</p>
        </div>
      </header>
      <LocationBar />
      {loading && !data && <Spinner label="Recherche des magasins autour de vous…" />}
      {error && <Notice kind="error">Serveur injoignable : {error}</Notice>}
      {data && (
        <>
          {data.coverage.status === 'error' && <Notice kind="warn">{data.coverage.message} Les magasins déjà chargés restent affichés.</Notice>}
          {data.coverage.status === 'loading' && <Notice>{data.coverage.message}</Notice>}
          <section className="stats">
            <div className="stat">
              <div className="stat-value">{data.storesCount}</div>
              <div className="stat-label">magasins dans {radiusKm} km</div>
            </div>
            <div className="stat ok">
              <div className="stat-value">{data.productsAvailable}</div>
              <div className="stat-label">produits disponibles</div>
            </div>
            <div className="stat">
              <div className="stat-value">{data.storesWithStock}</div>
              <div className="stat-label">magasins avec du stock signalé</div>
            </div>
            <div className="stat">
              <div className="stat-value small-value">{timeAgo(data.lastCheckAt)}</div>
              <div className="stat-label">dernière vérification</div>
            </div>
          </section>

          {data.retailersNearby.length > 0 && (
            <section className="card">
              <h2 className="section-title">Enseignes à proximité</h2>
              <div className="chips">
                {data.retailersNearby.map((r) => {
                  const ret = retailerById(r.id);
                  return (
                    <Link key={r.id} to={`/carte?retailers=${r.id}`} className="chip">
                      <span className="retailer-dot" style={{ background: ret?.color }} />
                      {ret?.name ?? r.id} <span className="muted">· {r.count}</span>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          <section>
            <div className="section-head">
              <h2 className="section-title">Disponible au plus près</h2>
              <Link to="/recherche?view=offers&onlyAvailable=1" className="link">
                Tout voir →
              </Link>
            </div>
            {data.nearestAvailable.length ? (
              <div className="offers">{data.nearestAvailable.map((it, i) => <OfferRow key={i} item={it} />)}</div>
            ) : (
              <Empty title="Aucun stock en magasin connu dans ce rayon" icon="⚪">
                La plupart des enseignes ne publient pas leurs stocks magasin. Ajoutez des <Link to="/recherche">pages produits à surveiller</Link>, signalez un stock vu en
                magasin depuis la <Link to="/carte">carte</Link>, ou élargissez le rayon.
              </Empty>
            )}
          </section>

          {data.latestAvailable.some((i) => i.scope === 'online') && (
            <section>
              <h2 className="section-title">Derniers produits disponibles (magasins et en ligne)</h2>
              <div className="offers">{data.latestAvailable.map((it, i) => <OfferRow key={i} item={it} />)}</div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
