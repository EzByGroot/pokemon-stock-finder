import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, qs } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { useLocation2 } from '../lib/location';
import { useAppData } from '../lib/appdata';
import { DemoBadge, Empty, Notice, OfferRow, ProductImage, Spinner, StatusBadge } from '../components/ui';
import { AddLinkModal, AlertModal, ReportModal } from '../components/Modals';
import { RadiusSlider } from '../components/RadiusSlider';
import type { Product, ProductLink, StockItem, Store, Summary } from '../lib/types';
import { ProductVerifyList, VerifyBanner } from '../components/Verify';
import { useVerify } from '../lib/verify';
import { formatDateTime, formatPrice, timeAgo } from '../lib/format';

export default function ProductPage() {
  const { id = '' } = useParams();
  const { position, radiusKm, setRadiusKm } = useLocation2();
  const { favorites, toggleFavorite, categoryLabel, retailers, version, bump } = useAppData();
  const [modal, setModal] = useState<'alert' | 'link' | 'report' | null>(null);
  const [reportStore, setReportStore] = useState<string | undefined>();
  const [busyLink, setBusyLink] = useState<number | null>(null);
  const [seenOnSite, setSeenOnSite] = useState<{ retailer: string; storeName: string } | undefined>();
  const verify = useVerify((p) => {
    setReportStore(p.storeId);
    setSeenOnSite({ retailer: p.retailerName, storeName: p.storeName });
    setModal('report');
  });
  const nearby = useAsync(
    () => api.get<{ stores: Store[] }>(`/api/stores${qs({ lat: position.lat, lon: position.lon, radius: radiusKm })}`),
    [position.lat, position.lon, radiusKm, version],
  );
  const { data, loading, error, reload } = useAsync(
    () => api.get<{ product: Product; items: StockItem[]; summary: Summary | null; links: ProductLink[] }>(`/api/products/${encodeURIComponent(id)}${qs({ lat: position.lat, lon: position.lon, radius: radiusKm })}`),
    [id, position.lat, position.lon, radiusKm, version],
  );

  if (loading && !data) return <Spinner />;
  if (error) return <Notice kind="error">{error}</Notice>;
  if (!data) return null;
  const { product, items, summary, links } = data;
  const fav = favorites.has(product.id);
  const storeItems = items.filter((i) => i.scope === 'store');
  const onlineItems = items.filter((i) => i.scope === 'online');

  const recheck = async (linkId: number) => {
    setBusyLink(linkId);
    try {
      await api.post(`/api/links/${linkId}/check`);
    } finally {
      setBusyLink(null);
      reload();
    }
  };

  return (
    <div className="page page-product">
      <Link to="/recherche" className="link back">
        ← Recherche
      </Link>
      <section className="product-hero card">
        <ProductImage src={product.imageUrl} category={product.category} alt={product.name} className="hero-img" />
        <div className="product-hero-body">
          <div className="tags">
            <span className={`tag cat-${product.category}`}>{categoryLabel(product.category)}</span>
            {product.setName && <span className="tag tag-ghost">{product.setName}</span>}
            {product.isDemo && <DemoBadge />}
          </div>
          <h1>{product.name}</h1>
          {product.ean && <div className="muted small">EAN : {product.ean}</div>}
          <div className="hero-summary">
            <StatusBadge status={summary?.best ?? 'unknown'} />
            {summary?.minPrice != null && <span className="price big">dès {formatPrice(summary.minPrice)}</span>}
            <span className="muted small">dans {radiusKm} km + en ligne · {summary ? `vérifié ${timeAgo(summary.lastCheckedAt)}` : 'aucune donnée'}</span>
          </div>
          <div className="row gap wrap hide-mobile">
            <button className={`btn ${fav ? 'btn-primary' : ''}`} onClick={() => toggleFavorite(product.id)}>
              {fav ? '★ Suivi' : '☆ Suivre'}
            </button>
            <button className="btn btn-primary" onClick={() => setModal('alert')}>
              🔔 M'alerter du retour en stock
            </button>
            <button className="btn" onClick={() => setModal('link')}>
              + Page produit à surveiller
            </button>
            <button className="btn btn-ghost" onClick={() => (setReportStore(undefined), setSeenOnSite(undefined), setModal('report'))}>
              + Signaler un stock en magasin
            </button>
          </div>
        </div>
      </section>

      <RadiusSlider value={radiusKm} onChange={setRadiusKm} compact />

      <section>
        <h2 className="section-title">En magasin autour de « {position.label} »</h2>
        {storeItems.length ? (
          <div className="offers">
            {storeItems.map((it, i) => (
              <OfferRow key={i} item={it} showProduct={false} onReport={(item) => (setReportStore(item.store!.id), setSeenOnSite(undefined), setModal('report'))} />
            ))}
          </div>
        ) : (
          <Empty title="Stock en magasin inconnu" icon="⚪">
            Aucune enseigne ne publie le stock de ses magasins pour ce produit dans ce rayon. Vérifiez-le sur leurs sites ci-dessous : ce que vous indiquez apparaîtra ici.
          </Empty>
        )}
        {nearby.data && <ProductVerifyList stores={nearby.data.stores} product={product} v={verify} />}
      </section>

      <section>
        <h2 className="section-title">En ligne (pages produits surveillées)</h2>
        {onlineItems.length ? (
          <div className="offers">{onlineItems.map((it, i) => <OfferRow key={i} item={it} showProduct={false} />)}</div>
        ) : (
          <div className="muted">Aucune page produit surveillée pour l'instant.</div>
        )}
        {links.length > 0 && (
          <div className="card links">
            <h3>Pages surveillées</h3>
            {links.map((l) => (
              <div key={l.id} className="link-row">
                <div className="grow">
                  <strong>{l.retailerName}</strong> {l.isDemo && <DemoBadge />}
                  <div className="small ellipsis">
                    <a href={l.url} target="_blank" rel="noreferrer">
                      {l.url}
                    </a>
                  </div>
                  <div className="muted small">
                    Dernière vérification : {formatDateTime(l.lastCheckedAt)}
                    {l.lastError && <span className="txt-out"> · {l.lastError}</span>}
                  </div>
                </div>
                {l.lastStatus && <StatusBadge status={l.lastStatus} small />}
                <button className="btn btn-sm" disabled={busyLink === l.id} onClick={() => recheck(l.id)}>
                  {busyLink === l.id ? '…' : 'Vérifier'}
                </button>
                <button
                  className="btn btn-sm btn-ghost"
                  onClick={async () => {
                    await api.del(`/api/links/${l.id}`);
                    reload();
                  }}
                >
                  Retirer
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="card">
          <h3>Chercher ce produit chez une enseigne</h3>
          <p className="muted small">Ouvrez la recherche du site, puis copiez l'adresse de la page produit dans « Page produit à surveiller ».</p>
          <div className="chips">
            {retailers
              .filter((r) => r.searchUrl)
              .map((r) => (
                <a key={r.id} className="chip" target="_blank" rel="noreferrer" href={r.searchUrl!.replace(encodeURIComponent('Pokémon'), encodeURIComponent(product.name))}>
                  <span className="retailer-dot" style={{ background: r.color }} />
                  {r.name} ↗
                </a>
              ))}
          </div>
        </div>
      </section>

      <div className="action-bar show-mobile-flex">
        <button className={`ab-btn ${fav ? 'on' : ''}`} onClick={() => toggleFavorite(product.id)}>
          <span>{fav ? '★' : '☆'}</span>
          {fav ? 'Suivi' : 'Suivre'}
        </button>
        <button className="ab-btn primary" onClick={() => setModal('alert')}>
          <span>🔔</span>
          Alerte stock
        </button>
        <button className="ab-btn" onClick={() => (setReportStore(undefined), setSeenOnSite(undefined), setModal('report'))}>
          <span>＋</span>
          Signaler
        </button>
        <button className="ab-btn" onClick={() => setModal('link')}>
          <span>🔗</span>
          Page web
        </button>
      </div>

      {modal === 'alert' && <AlertModal productId={product.id} onClose={() => setModal(null)} onDone={bump} />}
      {modal === 'link' && <AddLinkModal productId={product.id} onClose={() => setModal(null)} onDone={() => reload()} />}
      {modal === 'report' && (
        <ReportModal
          productId={product.id}
          storeId={reportStore}
          fromSite={seenOnSite?.retailer}
          storeName={seenOnSite?.storeName}
          onClose={() => setModal(null)}
          onDone={bump}
        />
      )}
      <VerifyBanner v={verify} />
    </div>
  );
}
