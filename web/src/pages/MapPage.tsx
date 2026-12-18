import L from 'leaflet';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MapContainer, TileLayer, CircleMarker, Circle, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { api, qs } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { useLocation2 } from '../lib/location';
import { useAppData } from '../lib/appdata';
import { useIsMobile } from '../lib/useMedia';
import { LocationBar } from '../components/LocationBar';
import { BottomSheet, type SheetSnap } from '../components/BottomSheet';
import { DemoBadge, Empty, Notice, OfferRow, Spinner, Toggle } from '../components/ui';
import { AddStoreModal, ReportModal } from '../components/Modals';
import { StoreVerifyCard, VerifyBanner } from '../components/Verify';
import { useVerify } from '../lib/verify';
import { IconLocate } from '../components/Icons';
import { STATUS_COLOR, formatDistance, timeAgo } from '../lib/format';
import type { Coverage, StockItem, StockStatus, Store } from '../lib/types';

function storeStatus(s: Store): StockStatus {
  if (!s.stock) return 'unknown';
  if (s.stock.inStock) return 'in_stock';
  if (s.stock.limited) return 'limited';
  if (s.stock.outOfStock) return 'out_of_stock';
  return 'unknown';
}

function zoomForRadius(km: number) {
  return km <= 5 ? 13 : km <= 10 ? 12 : km <= 20 ? 11 : km <= 50 ? 10 : km <= 100 ? 9 : 8;
}

/** Cadre la carte sur le cercle de recherche, quelle que soit la taille de l'écran. */
function Recenter({ lat, lon, radiusKm, bottomPad = 0 }: { lat: number; lon: number; radiusKm: number; bottomPad?: number }) {
  const map = useMap();
  useEffect(() => {
    map.invalidateSize();
    map.fitBounds(L.latLng(lat, lon).toBounds(radiusKm * 2000), { paddingTopLeft: [12, 12], paddingBottomRight: [12, 12 + bottomPad], animate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lon, radiusKm, map]);
  return null;
}

/** Recalcule la taille de la carte quand son cadre change (panneau, rotation, barre d'adresse mobile). */
function KeepSized() {
  const map = useMap();
  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map]);
  return null;
}

function FlyTo({ target, offsetY = 0 }: { target: { lat: number; lon: number; n: number } | null; offsetY?: number }) {
  const map = useMap();
  useEffect(() => {
    if (!target) return;
    const zoom = Math.max(map.getZoom(), 13);
    // Décale le centre pour que le magasin reste visible au-dessus du panneau coulissant.
    const pt = map.project([target.lat, target.lon], zoom).add([0, offsetY]);
    map.flyTo(map.unproject(pt, zoom), zoom, { duration: 0.5 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, map]);
  return null;
}

/** Signale uniquement les déplacements faits par l'utilisateur (glisser la carte), pas les recadrages automatiques. */
function CenterWatcher({ onMove }: { onMove: (lat: number, lon: number) => void }) {
  useMapEvents({
    dragend: (e) => {
      const c = e.target.getCenter();
      onMove(c.lat, c.lng);
    },
  });
  return null;
}

function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x));
}

function Legend() {
  return (
    <div className="legend">
      {(['in_stock', 'limited', 'out_of_stock', 'unknown'] as StockStatus[]).map((s) => (
        <span key={s}>
          <span className="legend-dot" style={{ background: STATUS_COLOR[s] }} />
          {s === 'in_stock' ? 'En stock' : s === 'limited' ? 'Limité' : s === 'out_of_stock' ? 'Rupture' : 'Inconnu'}
        </span>
      ))}
    </div>
  );
}

function StoreList({
  stores,
  loading,
  onPick,
  hiddenByStock = 0,
  onShowAll,
  onAdd,
}: {
  stores: Store[];
  loading: boolean;
  onPick: (s: Store) => void;
  /** Magasins masqués par le filtre « Avec stock ». */
  hiddenByStock?: number;
  onShowAll?: () => void;
  onAdd?: () => void;
}) {
  const addFooter = onAdd && !loading && (
    <div className="add-store">
      <div className="muted small">Une boutique TCG manque sur la carte ?</div>
      <button className="btn btn-sm" onClick={onAdd}>
        + Ajouter une boutique
      </button>
    </div>
  );
  if (!loading && stores.length === 0 && hiddenByStock > 0)
    return (
      <Empty title="Aucun stock connu pour l'instant" icon="⚪">
        Il y a bien {hiddenByStock} magasin{hiddenByStock > 1 ? 's' : ''} dans ce rayon, mais le filtre « Avec stock » ne montre que ceux où un stock a été signalé, et
        personne n'en a encore signalé ici. Les enseignes ne publient pas leurs stocks magasin : touchez un magasin puis « Vérifier sur le site ».
        <div style={{ marginTop: '0.8rem' }}>
          <button className="btn btn-primary" onClick={onShowAll}>
            Voir les {hiddenByStock} magasins
          </button>
        </div>
      </Empty>
    );
  if (!loading && stores.length === 0)
    return (
      <>
        <Empty title="Aucun magasin trouvé" icon="🏪">
          Élargissez le rayon ou changez de zone.
        </Empty>
        {addFooter}
      </>
    );
  return (
    <div className="store-list">
      {stores.slice(0, 300).map((s) => {
        const st = storeStatus(s);
        return (
          <button key={s.id} className="store-item" onClick={() => onPick(s)}>
            <span className="legend-dot" style={{ background: STATUS_COLOR[st], boxShadow: `0 0 0 2px ${s.retailerColor}` }} />
            <span className="store-item-main">
              <strong>
                {s.name} {s.isDemo && <DemoBadge />}
              </strong>
              <span className="muted small ellipsis">{s.address ?? s.retailerName}</span>
              {s.stock && (
                <span className="small">
                  {s.stock.inStock > 0 && <span className="txt-ok">{s.stock.inStock} en stock </span>}
                  {s.stock.limited > 0 && <span className="txt-limited">{s.stock.limited} limité </span>}
                  {s.stock.outOfStock > 0 && <span className="txt-out">{s.stock.outOfStock} en rupture </span>}
                  <span className="muted">· {timeAgo(s.stock.lastCheckedAt)}</span>
                </span>
              )}
            </span>
            <span className="distance">{formatDistance(s.distanceKm)}</span>
          </button>
        );
      })}
      {addFooter}
    </div>
  );
}

function StoreDetail({
  store,
  positionLabel,
  items,
  loading,
  onBack,
  onReport,
  verify,
  onDelete,
}: {
  store: Store;
  positionLabel: string;
  items: StockItem[] | null;
  loading: boolean;
  onBack: () => void;
  onReport: (productId?: string) => void;
  verify: ReturnType<typeof useVerify>;
  onDelete?: () => void;
}) {
  return (
    <div className="store-detail">
      <button className="link back" onClick={onBack}>
        ← Tous les magasins
      </button>
      <div className="store-title">
        <span className="retailer-dot big" style={{ background: store.retailerColor }} />
        <div>
          <h2>
            {store.name} {store.isDemo && <DemoBadge />}
          </h2>
          <div className="muted small">{store.retailerName}</div>
        </div>
      </div>
      {store.address && <div>{store.address}</div>}
      <div className="muted small">
        {store.distanceKm != null && `📍 ${formatDistance(store.distanceKm)} de « ${positionLabel} »`}
        {store.openingHours ? `${store.distanceKm != null ? ' · ' : ''}Horaires : ${store.openingHours}` : ''}
      </div>
      <div className="store-actions">
        <a className="btn btn-sm" href={`https://www.google.com/maps/dir/?api=1&destination=${store.lat},${store.lon}`} target="_blank" rel="noreferrer">
          Itinéraire
        </a>
        {store.phone && (
          <a className="btn btn-sm" href={`tel:${store.phone}`}>
            Appeler
          </a>
        )}
        {store.website && (
          <a className="btn btn-sm btn-ghost" href={store.website} target="_blank" rel="noreferrer">
            Site ↗
          </a>
        )}
        <button className="btn btn-sm btn-primary" onClick={() => onReport()}>
          + Signaler un stock
        </button>
        {store.source === 'user' && onDelete && (
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => window.confirm(`Supprimer « ${store.name} » et ses signalements ?`) && onDelete()}
          >
            Supprimer
          </button>
        )}
      </div>
      {store.source === 'user' && <div className="muted small">Boutique ajoutée à la main.</div>}
      <StoreVerifyCard store={store} v={verify} />
      <h3 className="section-title">Stocks connus dans ce magasin</h3>
      {loading && <Spinner />}
      {items && items.length === 0 && (
        <Empty title="Stock inconnu" icon="⚪">
          Aucune source ne publie le stock de ce magasin. Vérifiez-le sur le site de l'enseigne (ci-dessus), appelez, ou passez-y, puis signalez ce que vous constatez.
        </Empty>
      )}
      <div className="offers">
        {items?.map((it, i) => (
          <OfferRow key={i} item={it} showProduct onReport={(item) => onReport(item.product.id)} />
        ))}
      </div>
    </div>
  );
}

export default function MapPage() {
  const { position, radiusKm, setManual, locate, status } = useLocation2();
  const { retailers, version, bump } = useAppData();
  const isMobile = useIsMobile();
  const [params, setParams] = useSearchParams();
  const selectedRetailers = useMemo(() => (params.get('retailers') ?? '').split(',').filter(Boolean), [params]);
  const [onlyWithStock, setOnlyWithStock] = useState(false);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lon: number } | null>(null);
  const [selected, setSelected] = useState<Store | null>(null);
  const [flyTarget, setFlyTarget] = useState<{ lat: number; lon: number; n: number } | null>(null);
  const [report, setReport] = useState<{ storeId: string; productId?: string; fromSite?: string; storeName?: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const verify = useVerify((p) => setReport({ storeId: p.storeId, productId: p.productId, fromSite: p.retailerName, storeName: p.storeName }));
  const [snap, setSnap] = useState<SheetSnap>('peek');

  const { data, loading, error } = useAsync(
    () => api.get<{ coverage: Coverage; count: number; stores: Store[] }>(`/api/stores${qs({ lat: position.lat, lon: position.lon, radius: radiusKm, retailers: selectedRetailers })}`),
    [position.lat, position.lon, radiusKm, selectedRetailers.join(','), version],
  );
  const storeDetail = useAsync(
    () => (selected ? api.get<{ items: StockItem[] }>(`/api/stores/${encodeURIComponent(selected.id)}${qs({ lat: position.lat, lon: position.lon })}`) : Promise.resolve(null)),
    [selected?.id, version],
  );

  const stores = (data?.stores ?? []).filter((s) => !onlyWithStock || (s.stock && (s.stock.inStock || s.stock.limited)));
  // Nouvelle position (GPS, ville, « rechercher ici ») : on oublie le déplacement manuel.
  useEffect(() => setMapCenter(null), [position.lat, position.lon]);
  const movedAway = mapCenter && distanceKm(mapCenter, position) > Math.max(1, radiusKm * 0.25);
  const withStockCount = (data?.stores ?? []).filter((s) => s.stock && (s.stock.inStock || s.stock.limited)).length;
  const hiddenByStock = onlyWithStock ? (data?.stores.length ?? 0) - stores.length : 0;

  const toggleRetailer = (id: string) => {
    const next = selectedRetailers.includes(id) ? selectedRetailers.filter((x) => x !== id) : [...selectedRetailers, id];
    if (next.length) params.set('retailers', next.join(','));
    else params.delete('retailers');
    setParams(params, { replace: true });
  };
  const pickStore = (s: Store, fly = true) => {
    setSelected(s);
    if (fly) setFlyTarget({ lat: s.lat, lon: s.lon, n: Date.now() });
    if (isMobile) setSnap('half');
  };
  const searchHere = () => {
    setManual(mapCenter!.lat, mapCenter!.lon);
    setSelected(null);
  };

  // Boutiques TCG en premier : ce sont elles qui reçoivent souvent les produits Pokémon en premier.
  const physical = retailers.filter((r) => r.physicalStores).sort((a, b) => Number(b.id === 'tcg') - Number(a.id === 'tcg'));

  const map = (
    <MapContainer center={[position.lat, position.lon]} zoom={zoomForRadius(radiusKm)} preferCanvas zoomControl={!isMobile} className="map">
      {/* Fond de carte OpenStreetMap (gratuit, sans clé), assombri en CSS pour le thème sombre. */}
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        className="tiles-dark"
        maxZoom={19}
      />
      <KeepSized />
      <Recenter lat={position.lat} lon={position.lon} radiusKm={radiusKm} bottomPad={isMobile ? Math.round(window.innerHeight * 0.18) : 0} />
      <FlyTo target={flyTarget} offsetY={isMobile ? Math.round(window.innerHeight * 0.2) : 0} />
      <CenterWatcher onMove={(lat, lon) => setMapCenter({ lat, lon })} />
      <Circle center={[position.lat, position.lon]} radius={radiusKm * 1000} pathOptions={{ color: '#ffcb05', weight: 1.5, fillOpacity: 0.04, dashArray: '6 6' }} />
      <CircleMarker center={[position.lat, position.lon]} radius={7} pathOptions={{ color: '#fff', weight: 3, fillColor: '#3b82f6', fillOpacity: 1 }}>
        {!isMobile && <Tooltip>{position.label}</Tooltip>}
      </CircleMarker>
      {stores.map((s) => {
        const st = storeStatus(s);
        return (
          <CircleMarker
            key={s.id}
            center={[s.lat, s.lon]}
            // Cibles plus grosses au doigt
            radius={(selected?.id === s.id ? 12 : st === 'unknown' ? 6 : 8) + (isMobile ? 2 : 0)}
            pathOptions={{ color: s.retailerColor, weight: 3, fillColor: STATUS_COLOR[st], fillOpacity: 0.95 }}
            eventHandlers={{ click: () => pickStore(s, isMobile) }}
          >
            {!isMobile && (
              <Tooltip>
                {s.name} · {formatDistance(s.distanceKm)}
              </Tooltip>
            )}
          </CircleMarker>
        );
      })}
    </MapContainer>
  );

  const detail = selected && (
    <StoreDetail
      store={selected}
      positionLabel={position.label}
      items={storeDetail.data?.items ?? null}
      loading={storeDetail.loading}
      onBack={() => setSelected(null)}
      onReport={(productId) => setReport({ storeId: selected.id, productId })}
      verify={verify}
      onDelete={async () => {
        await api.del(`/api/stores/${encodeURIComponent(selected.id)}`);
        setSelected(null);
        bump();
      }}
    />
  );

  const reportModal = (
    <>
      <VerifyBanner v={verify} />
      {adding && (
        <AddStoreModal
          center={mapCenter ?? position}
          onClose={() => setAdding(false)}
          onDone={(s) => {
            bump();
            pickStore({ ...s, distanceKm: distanceKm(position, s) });
          }}
        />
      )}
      {report && (
        <ReportModal
          storeId={report.storeId}
          productId={report.productId}
          fromSite={report.fromSite}
          storeName={report.storeName}
          onClose={() => setReport(null)}
          onDone={bump}
        />
      )}
    </>
  );

  if (isMobile) {
    return (
      <div className="mmap">
        {map}
        <div className="mmap-top">
          <LocationBar overlay />
          <div className="chips scroll-x mmap-chips">
            <button className={`chip ${onlyWithStock ? 'active' : ''}`} onClick={() => setOnlyWithStock((v) => !v)}>
              <span className="legend-dot" style={{ background: STATUS_COLOR.in_stock, margin: 0 }} />
              Avec stock{withStockCount ? ` (${withStockCount})` : ''}
            </button>
            {physical.map((r) => (
              <button key={r.id} className={`chip ${selectedRetailers.includes(r.id) ? 'active' : ''}`} onClick={() => toggleRetailer(r.id)}>
                <span className="retailer-dot" style={{ background: r.color }} />
                {r.name}
              </button>
            ))}
          </div>
          {movedAway && (
            <button className="btn btn-primary search-here-m" onClick={searchHere}>
              ⟳ Rechercher dans cette zone
            </button>
          )}
          {data?.coverage.status === 'error' && <div className="mmap-warn">Magasins OpenStreetMap indisponibles pour l'instant : nouvel essai automatique</div>}
          {data?.coverage.status === 'loading' && <div className="mmap-warn mmap-info">Chargement des magasins plus lointains…</div>}
          {error && <div className="mmap-warn">{error}</div>}
        </div>
        <BottomSheet
          snap={snap}
          onSnap={setSnap}
          fab={
            <button className={`fab ${status === 'locating' ? 'busy' : ''}`} onClick={locate} aria-label="Me localiser">
              <IconLocate />
            </button>
          }
          header={
            selected ? (
              <div className="sheet-title">
                <span className="retailer-dot big" style={{ background: selected.retailerColor }} />
                <strong className="ellipsis">{selected.name}</strong>
                <span className="distance">{formatDistance(selected.distanceKm)}</span>
                <button className="icon-btn sheet-close" onClick={() => (setSelected(null), setSnap('peek'))} aria-label="Fermer la fiche du magasin">
                  ✕
                </button>
              </div>
            ) : (
              <div className="sheet-title column">
                <strong>
                  {loading ? 'Recherche des magasins…' : onlyWithStock ? `${stores.length} magasin${stores.length > 1 ? 's' : ''} avec stock sur ${data?.stores.length ?? 0}` : `${stores.length} magasin${stores.length > 1 ? 's' : ''} dans ${radiusKm} km`}
                </strong>
                <Legend />
              </div>
            )
          }
        >
          {selected ? detail : <StoreList stores={stores} loading={loading} onPick={(s) => pickStore(s)} hiddenByStock={hiddenByStock} onShowAll={() => setOnlyWithStock(false)} onAdd={() => setAdding(true)} />}
        </BottomSheet>
        {reportModal}
      </div>
    );
  }

  return (
    <div className="page page-map">
      <header className="page-head">
        <h1>Carte des magasins</h1>
        <p className="muted">Déplacez la carte pour chercher dans une autre ville, puis « Rechercher dans cette zone ».</p>
      </header>
      <LocationBar />
      <div className="chips scroll-x">
        {physical.map((r) => (
          <button key={r.id} className={`chip ${selectedRetailers.includes(r.id) ? 'active' : ''}`} onClick={() => toggleRetailer(r.id)}>
            <span className="retailer-dot" style={{ background: r.color }} />
            {r.name}
          </button>
        ))}
      </div>
      <div className="map-toolbar">
        <Toggle checked={onlyWithStock} onChange={setOnlyWithStock} label="Uniquement les magasins avec du stock" />
        <Legend />
      </div>
      {data?.coverage.status === 'error' && <Notice kind="warn">{data.coverage.message}</Notice>}
      {data?.coverage.status === 'loading' && <Notice>{data.coverage.message}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}

      <div className="map-layout">
        <div className="map-wrap card">
          {map}
          {movedAway && (
            <button className="btn btn-primary search-here" onClick={searchHere}>
              ⟳ Rechercher dans cette zone
            </button>
          )}
          {loading && <div className="map-loading">Chargement des magasins…</div>}
        </div>
        <aside className="map-side card">
          {selected ? (
            detail
          ) : (
            <>
              <h2 className="section-title">
                {stores.length} magasin{stores.length > 1 ? 's' : ''} dans {radiusKm} km
              </h2>
              <StoreList stores={stores} loading={loading} onPick={(s) => pickStore(s)} hiddenByStock={hiddenByStock} onShowAll={() => setOnlyWithStock(false)} onAdd={() => setAdding(true)} />
            </>
          )}
        </aside>
      </div>
      {reportModal}
    </div>
  );
}
