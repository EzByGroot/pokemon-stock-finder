import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MapContainer, TileLayer, CircleMarker, Circle, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { api, qs } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { useLocation2 } from '../lib/location';
import { useAppData } from '../lib/appdata';
import { LocationBar } from '../components/LocationBar';
import { DemoBadge, Empty, Notice, OfferRow, Spinner, Toggle } from '../components/ui';
import { ReportModal } from '../components/Modals';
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

function Recenter({ lat, lon, radiusKm }: { lat: number; lon: number; radiusKm: number }) {
  const map = useMap();
  useEffect(() => {
    map.flyTo([lat, lon], zoomForRadius(radiusKm), { duration: 0.6 });
  }, [lat, lon, radiusKm, map]);
  return null;
}

function FlyTo({ target }: { target: { lat: number; lon: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (target) map.flyTo([target.lat, target.lon], Math.max(map.getZoom(), 13), { duration: 0.5 });
  }, [target, map]);
  return null;
}

function CenterWatcher({ onMove }: { onMove: (lat: number, lon: number) => void }) {
  useMapEvents({
    moveend: (e) => {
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

export default function MapPage() {
  const { position, radiusKm, setManual } = useLocation2();
  const { retailers, version, bump } = useAppData();
  const [params, setParams] = useSearchParams();
  const selectedRetailers = useMemo(() => (params.get('retailers') ?? '').split(',').filter(Boolean), [params]);
  const [onlyWithStock, setOnlyWithStock] = useState(false);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lon: number } | null>(null);
  const [selected, setSelected] = useState<Store | null>(null);
  const [flyTarget, setFlyTarget] = useState<{ lat: number; lon: number } | null>(null);
  const [report, setReport] = useState<{ storeId: string; productId?: string } | null>(null);

  const { data, loading, error } = useAsync(
    () => api.get<{ coverage: Coverage; count: number; stores: Store[] }>(`/api/stores${qs({ lat: position.lat, lon: position.lon, radius: radiusKm, retailers: selectedRetailers })}`),
    [position.lat, position.lon, radiusKm, selectedRetailers.join(','), version],
  );
  const storeDetail = useAsync(
    () => (selected ? api.get<{ items: StockItem[] }>(`/api/stores/${encodeURIComponent(selected.id)}${qs({ lat: position.lat, lon: position.lon })}`) : Promise.resolve(null)),
    [selected?.id, version],
  );

  const stores = (data?.stores ?? []).filter((s) => !onlyWithStock || (s.stock && (s.stock.inStock || s.stock.limited)));
  const movedAway = mapCenter && distanceKm(mapCenter, position) > Math.max(1, radiusKm * 0.15);

  const toggleRetailer = (id: string) => {
    const next = selectedRetailers.includes(id) ? selectedRetailers.filter((x) => x !== id) : [...selectedRetailers, id];
    if (next.length) params.set('retailers', next.join(','));
    else params.delete('retailers');
    setParams(params, { replace: true });
  };

  const physical = retailers.filter((r) => r.physicalStores);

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
        <div className="legend">
          {(['in_stock', 'limited', 'out_of_stock', 'unknown'] as StockStatus[]).map((s) => (
            <span key={s}>
              <span className="legend-dot" style={{ background: STATUS_COLOR[s] }} />
              {s === 'in_stock' ? 'En stock' : s === 'limited' ? 'Limité' : s === 'out_of_stock' ? 'Rupture' : 'Inconnu'}
            </span>
          ))}
        </div>
      </div>
      {data?.coverage.status === 'error' && <Notice kind="warn">{data.coverage.message}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}

      <div className="map-layout">
        <div className="map-wrap card">
          <MapContainer center={[position.lat, position.lon]} zoom={zoomForRadius(radiusKm)} preferCanvas className="map">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
              url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
              subdomains="abcd"
              maxZoom={19}
            />
            <Recenter lat={position.lat} lon={position.lon} radiusKm={radiusKm} />
            <FlyTo target={flyTarget} />
            <CenterWatcher onMove={(lat, lon) => setMapCenter({ lat, lon })} />
            <Circle center={[position.lat, position.lon]} radius={radiusKm * 1000} pathOptions={{ color: '#ffcb05', weight: 1.5, fillOpacity: 0.04, dashArray: '6 6' }} />
            <CircleMarker center={[position.lat, position.lon]} radius={7} pathOptions={{ color: '#fff', weight: 3, fillColor: '#3b82f6', fillOpacity: 1 }}>
              <Tooltip>{position.label}</Tooltip>
            </CircleMarker>
            {stores.map((s) => {
              const st = storeStatus(s);
              return (
                <CircleMarker
                  key={s.id}
                  center={[s.lat, s.lon]}
                  radius={selected?.id === s.id ? 11 : st === 'unknown' ? 6 : 8}
                  pathOptions={{ color: s.retailerColor, weight: 3, fillColor: STATUS_COLOR[st], fillOpacity: 0.95 }}
                  eventHandlers={{ click: () => setSelected(s) }}
                >
                  <Tooltip>
                    {s.name} · {formatDistance(s.distanceKm)}
                  </Tooltip>
                </CircleMarker>
              );
            })}
          </MapContainer>
          {movedAway && (
            <button
              className="btn btn-primary search-here"
              onClick={() => {
                setManual(mapCenter!.lat, mapCenter!.lon);
                setSelected(null);
              }}
            >
              ⟳ Rechercher dans cette zone
            </button>
          )}
          {loading && <div className="map-loading">Chargement des magasins…</div>}
        </div>

        <aside className="map-side card">
          {selected ? (
            <div className="store-detail">
              <button className="link back" onClick={() => setSelected(null)}>
                ← Tous les magasins
              </button>
              <div className="store-title">
                <span className="retailer-dot big" style={{ background: selected.retailerColor }} />
                <div>
                  <h2>
                    {selected.name} {selected.isDemo && <DemoBadge />}
                  </h2>
                  <div className="muted small">{selected.retailerName}</div>
                </div>
              </div>
              {selected.address && <div>{selected.address}</div>}
              <div className="muted small">
                📍 {formatDistance(selected.distanceKm)} de « {position.label} »{selected.openingHours ? ` · Horaires : ${selected.openingHours}` : ''}
              </div>
              <div className="row gap">
                <a className="btn btn-sm" href={`https://www.google.com/maps/dir/?api=1&destination=${selected.lat},${selected.lon}`} target="_blank" rel="noreferrer">
                  Itinéraire
                </a>
                {selected.website && (
                  <a className="btn btn-sm btn-ghost" href={selected.website} target="_blank" rel="noreferrer">
                    Site du magasin ↗
                  </a>
                )}
                {selected.phone && (
                  <a className="btn btn-sm btn-ghost" href={`tel:${selected.phone}`}>
                    Appeler
                  </a>
                )}
                <button className="btn btn-sm btn-primary" onClick={() => setReport({ storeId: selected.id })}>
                  + Signaler un stock
                </button>
              </div>
              <h3 className="section-title">Stocks connus dans ce magasin</h3>
              {storeDetail.loading && <Spinner />}
              {storeDetail.data && storeDetail.data.items.length === 0 && (
                <Empty title="Stock inconnu" icon="⚪">
                  Aucune source ne fournit le stock de ce magasin pour l'instant. Si vous y passez ou appelez, signalez ce que vous constatez.
                </Empty>
              )}
              <div className="offers">
                {storeDetail.data?.items.map((it, i) => (
                  <OfferRow key={i} item={it} onReport={(item) => setReport({ storeId: selected.id, productId: item.product.id })} />
                ))}
              </div>
            </div>
          ) : (
            <>
              <h2 className="section-title">
                {stores.length} magasin{stores.length > 1 ? 's' : ''} dans {radiusKm} km
              </h2>
              {!loading && stores.length === 0 && (
                <Empty title="Aucun magasin trouvé" icon="🏪">
                  Élargissez le rayon ou changez de zone.
                </Empty>
              )}
              <div className="store-list">
                {stores.slice(0, 300).map((s) => {
                  const st = storeStatus(s);
                  return (
                    <button
                      key={s.id}
                      className="store-item"
                      onClick={() => {
                        setSelected(s);
                        setFlyTarget({ lat: s.lat, lon: s.lon });
                      }}
                    >
                      <span className="legend-dot" style={{ background: STATUS_COLOR[st], boxShadow: `0 0 0 2px ${s.retailerColor}` }} />
                      <span className="store-item-main">
                        <strong>
                          {s.name} {s.isDemo && <DemoBadge />}
                        </strong>
                        <span className="muted small">{s.address ?? s.retailerName}</span>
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
              </div>
            </>
          )}
        </aside>
      </div>
      {report && (
        <ReportModal
          storeId={report.storeId}
          productId={report.productId}
          onClose={() => setReport(null)}
          onDone={() => {
            bump();
          }}
        />
      )}
    </div>
  );
}
