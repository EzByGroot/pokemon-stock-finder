import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs, IS_STANDALONE } from '../lib/api';
import { useAsync, useDebounced } from '../lib/useAsync';
import { useLocation2 } from '../lib/location';
import { useAppData } from '../lib/appdata';
import { LocationBar } from '../components/LocationBar';
import { ProductCard } from '../components/ProductCard';
import { Empty, Modal, Notice, OfferRow, Spinner, Toggle } from '../components/ui';
import { useIsMobile } from '../lib/useMedia';
import { IconFilter, IconSearch } from '../components/Icons';
import { AddLinkModal, AddProductModal } from '../components/Modals';
import type { Product, StockItem } from '../lib/types';

export default function Search() {
  const { position, radiusKm } = useLocation2();
  const { categories, retailers, version, bump } = useAppData();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [modal, setModal] = useState<'link' | 'product' | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const isMobile = useIsMobile();

  const view = params.get('view') === 'offers' ? 'offers' : 'products';
  const q = params.get('q') ?? '';
  const category = (params.get('category') ?? '').split(',').filter(Boolean);
  const retailerIds = (params.get('retailers') ?? '').split(',').filter(Boolean);
  const minPrice = params.get('minPrice') ?? '';
  const maxPrice = params.get('maxPrice') ?? '';
  const onlyAvailable = params.get('onlyAvailable') === '1';
  const sort = params.get('sort') ?? (view === 'offers' ? 'distance' : '');
  const includeOnline = params.get('online') !== '0';

  const [qInput, setQInput] = useState(q);
  const dq = useDebounced(qInput, 300);
  // synchronise la recherche texte dans l'URL (partageable)
  useEffect(() => {
    if (dq !== q) set('q', dq || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dq]);

  function set(key: string, value: string | null) {
    const p = new URLSearchParams(params);
    if (value) p.set(key, value);
    else p.delete(key);
    setParams(p, { replace: true });
  }
  const toggleIn = (key: string, list: string[], id: string) => set(key, (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]).join(',') || null);

  const common = {
    lat: position.lat,
    lon: position.lon,
    radius: radiusKm,
    q,
    category,
    retailers: retailerIds,
    minPrice: minPrice || undefined,
    maxPrice: maxPrice || undefined,
    onlyAvailable,
    sort: sort || undefined,
  };
  const products = useAsync(
    () => (view === 'products' ? api.get<{ products: Product[] }>(`/api/products${qs(common)}`) : Promise.resolve(null)),
    [view, JSON.stringify(common), version],
  );
  const offers = useAsync(
    () => (view === 'offers' ? api.get<{ items: StockItem[] }>(`/api/stock${qs({ ...common, includeOnline })}`) : Promise.resolve(null)),
    [view, JSON.stringify(common), includeOnline, version],
  );

  const activeFilters = category.length + retailerIds.length + (minPrice ? 1 : 0) + (maxPrice ? 1 : 0) + (onlyAvailable ? 1 : 0);

  const searchBox = (
    <div className="search-input">
      <IconSearch size={18} />
      <input
        type="search"
        enterKeyHint="search"
        value={qInput}
        onChange={(e) => setQInput(e.target.value)}
        placeholder="ETB 151, display, Dracaufeu…"
        aria-label="Rechercher un produit"
      />
    </div>
  );

  const viewSeg = (
    <div className="seg">
      <button className={view === 'products' ? 'active' : ''} onClick={() => set('view', null)}>
        Produits
      </button>
      <button className={view === 'offers' ? 'active' : ''} onClick={() => set('view', 'offers')}>
        Offres par magasin
      </button>
    </div>
  );

  const filterControls = (
    <>
      <div className="filter-group">
        {isMobile && <div className="filter-label">Catégorie</div>}
        <div className="chips">
          {categories.map((c) => (
            <button key={c.id} className={`chip ${category.includes(c.id) ? 'active' : ''}`} onClick={() => toggleIn('category', category, c.id)}>
              {c.label.split(' (')[0]}
            </button>
          ))}
        </div>
      </div>
      <details className="more-filters" open={isMobile}>
        <summary>Filtrer par magasin {retailerIds.length > 0 && `(${retailerIds.length})`}</summary>
        <div className="chips">
          {retailers.map((r) => (
            <button key={r.id} className={`chip ${retailerIds.includes(r.id) ? 'active' : ''}`} onClick={() => toggleIn('retailers', retailerIds, r.id)}>
              <span className="retailer-dot" style={{ background: r.color }} />
              {r.name}
            </button>
          ))}
        </div>
      </details>
      <div className="filter-row">
        <div className="price-range">
          <label>Prix</label>
          <input inputMode="decimal" placeholder="min €" value={minPrice} onChange={(e) => set('minPrice', e.target.value)} />
          <span>–</span>
          <input inputMode="decimal" placeholder="max €" value={maxPrice} onChange={(e) => set('maxPrice', e.target.value)} />
        </div>
        <Toggle checked={onlyAvailable} onChange={(v) => set('onlyAvailable', v ? '1' : null)} label="Disponibles uniquement" />
        {view === 'offers' && <Toggle checked={includeOnline} onChange={(v) => set('online', v ? null : '0')} label="Inclure la vente en ligne" />}
        <label className="sort">
          Trier par
          <select value={sort} onChange={(e) => set('sort', e.target.value || null)}>
            {view === 'products' && <option value="">Nouveautés</option>}
            <option value="distance">Distance</option>
            <option value="price">Prix</option>
            <option value="availability">Disponibilité</option>
            {view === 'offers' && <option value="recent">Vérification la plus récente</option>}
          </select>
        </label>
      </div>
    </>
  );

  return (
    <div className="page">
      <header className="page-head row-between">
        <div>
          <h1>Recherche</h1>
          <p className="muted hide-mobile">Catalogue des produits Pokémon TCG et offres disponibles autour de vous.</p>
        </div>
        <div className="row gap head-actions">
          <button className="btn" onClick={() => setModal('link')}>
            + {isMobile ? 'Page produit' : 'Surveiller une page produit'}
          </button>
          {!IS_STANDALONE && (
            <button className="btn btn-ghost" onClick={() => setModal('product')}>
              + {isMobile ? 'Produit' : 'Ajouter un produit'}
            </button>
          )}
        </div>
      </header>
      <LocationBar />

      {isMobile ? (
        <div className="m-search-bar">
          {searchBox}
          <div className="m-search-row">
            <button className={`btn btn-sm ${activeFilters ? 'btn-active' : ''}`} onClick={() => setFiltersOpen(true)}>
              <IconFilter size={16} /> Filtres{activeFilters ? ` · ${activeFilters}` : ''}
            </button>
            {viewSeg}
          </div>
        </div>
      ) : (
        <div className="card filters">
          {searchBox}
          {filterControls}
          {viewSeg}
        </div>
      )}
      {isMobile && filtersOpen && (
        <Modal title="Filtres et tri" onClose={() => setFiltersOpen(false)}>
          <div className="filters">{filterControls}</div>
          <div className="modal-actions sticky-actions">
            <button
              className="btn btn-ghost"
              onClick={() => {
                const p = new URLSearchParams();
                if (view === 'offers') p.set('view', 'offers');
                setParams(p, { replace: true });
                setQInput('');
              }}
            >
              Réinitialiser
            </button>
            <button className="btn btn-primary" onClick={() => setFiltersOpen(false)}>
              Voir les résultats
            </button>
          </div>
        </Modal>
      )}

      {view === 'products' && (
        <>
          {products.loading && !products.data && <Spinner />}
          {products.error && <Notice kind="error">{products.error}</Notice>}
          {products.data && (
            <>
              <div className="muted small">{products.data.products.length} produit(s)</div>
              {products.data.products.length === 0 ? (
                <Empty title="Aucun produit ne correspond">
                  Modifiez les filtres, ou ajoutez le produit au catalogue.
                </Empty>
              ) : (
                <div className="grid">{products.data.products.map((p) => <ProductCard key={p.id} product={p} />)}</div>
              )}
            </>
          )}
        </>
      )}
      {view === 'offers' && (
        <>
          {offers.loading && !offers.data && <Spinner />}
          {offers.error && <Notice kind="error">{offers.error}</Notice>}
          {offers.data &&
            (offers.data.items.length === 0 ? (
              <Empty title="Aucune offre connue avec ces critères" icon="⚪">
                Sans donnée, le stock est considéré comme inconnu : l'application n'invente jamais de disponibilité.
              </Empty>
            ) : (
              <div className="offers">{offers.data.items.map((it, i) => <OfferRow key={i} item={it} />)}</div>
            ))}
        </>
      )}

      {modal === 'link' && <AddLinkModal onClose={() => setModal(null)} onDone={() => bump()} />}
      {modal === 'product' && <AddProductModal onClose={() => setModal(null)} onDone={(id) => (bump(), navigate(`/produit/${encodeURIComponent(id)}`))} />}
    </div>
  );
}
