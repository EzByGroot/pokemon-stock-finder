import { createPortal } from 'react-dom';
import { useEffect, useState, type ReactNode } from 'react';
import { STATUS_META, formatDistance, formatPrice, formatDateTime, timeAgo, sourceLabel } from '../lib/format';
import type { StockItem, StockStatus } from '../lib/types';
import { Link } from 'react-router-dom';

export function StatusBadge({ status, small }: { status: StockStatus; small?: boolean }) {
  const m = STATUS_META[status];
  return (
    <span className={`status status-${m.cls} ${small ? 'small' : ''}`} title={m.label}>
      <span className="dot" aria-hidden />
      {m.label}
    </span>
  );
}

export function DemoBadge() {
  return (
    <span className="demo-badge" title="Donnée fictive de démonstration">
      DÉMO
    </span>
  );
}

const CAT_ICON: Record<string, string> = {
  etb: 'ETB',
  display: 'DSP',
  booster: 'BST',
  bundle: 'BDL',
  coffret: 'BOX',
  premium: 'PRM',
  upc: 'UPC',
  pokebox: 'TIN',
  collection: 'COL',
  autre: 'TCG',
};

export function ProductImage({ src, category, alt, className }: { src: string | null; category: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed)
    return (
      <div className={`product-img placeholder ${className ?? ''}`} aria-label={alt}>
        <span>{CAT_ICON[category] ?? 'TCG'}</span>
      </div>
    );
  return (
    <div className={`product-img ${className ?? ''}`}>
      <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="spinner-wrap" role="status">
      <div className="spinner" />
      {label && <span>{label}</span>}
    </div>
  );
}

export function Empty({ title, children, icon = '🔎' }: { title: string; children?: ReactNode; icon?: string }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {children && <div className="muted">{children}</div>}
    </div>
  );
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'warn' | 'error' | 'demo'; children: ReactNode }) {
  return <div className={`notice notice-${kind}`}>{children}</div>;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  // Rendue directement dans <body> : une fenêtre ouverte depuis la carte (bloc fixe) passe ainsi devant la barre d'onglets.
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fermer">
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Ligne d'offre : magasin, adresse, distance, produit, photo, prix, disponibilité, date, lien. */
export function OfferRow({ item, showProduct = true, onReport }: { item: StockItem; showProduct?: boolean; onReport?: (item: StockItem) => void }) {
  const where = item.store ? item.store.name : `${item.retailer.name} — en ligne`;
  return (
    <div className={`offer ${item.isDemo ? 'is-demo' : ''}`}>
      {showProduct && (
        <Link to={`/produit/${encodeURIComponent(item.product.id)}`} className="offer-thumb">
          <ProductImage src={item.product.imageUrl} category={item.product.category} alt={item.product.name} />
        </Link>
      )}
      <div className="offer-main">
        {showProduct && (
          <Link to={`/produit/${encodeURIComponent(item.product.id)}`} className="offer-product">
            {item.product.name}
          </Link>
        )}
        <div className="offer-store">
          <span className="retailer-dot" style={{ background: item.retailer.color }} />
          <strong>{where}</strong>
          {item.isDemo && <DemoBadge />}
          {item.scope === 'online' && <span className="tag">En ligne</span>}
        </div>
        {item.store?.address && <div className="muted small">{item.store.address}</div>}
        <div className="offer-meta small muted">
          <span title={formatDateTime(item.checkedAt)}>Vérifié {timeAgo(item.checkedAt)} · {formatDateTime(item.checkedAt)}</span>
          <span>· {sourceLabel(item.source)}</span>
          {item.note && <span>· {item.note}</span>}
        </div>
      </div>
      <div className="offer-side">
        <StatusBadge status={item.status} />
        <div className="price">{formatPrice(item.price, item.currency)}</div>
        {item.distanceKm != null && <div className="distance">📍 {formatDistance(item.distanceKm)}</div>}
        <div className="offer-actions">
          {item.url && (
            <a className="btn btn-sm" href={item.url} target="_blank" rel="noreferrer noopener">
              Voir ↗
            </a>
          )}
          {item.store && (
            <a className="btn btn-sm btn-ghost" href={`https://www.google.com/maps/dir/?api=1&destination=${item.store.lat},${item.store.lon}`} target="_blank" rel="noreferrer noopener">
              Itinéraire
            </a>
          )}
          {onReport && item.store && (
            <button className="btn btn-sm btn-ghost" onClick={() => onReport(item)}>
              Mettre à jour
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="track">
        <span className="thumb" />
      </span>
      <span>{label}</span>
    </label>
  );
}
