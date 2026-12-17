import { Link } from 'react-router-dom';
import type { Product } from '../lib/types';
import { ProductImage, StatusBadge, DemoBadge } from './ui';
import { formatPrice, formatDistance, timeAgo } from '../lib/format';
import { useAppData } from '../lib/appdata';

export function ProductCard({ product }: { product: Product }) {
  const { favorites, toggleFavorite, categoryLabel } = useAppData();
  const s = product.summary;
  const fav = favorites.has(product.id);
  const available = s ? s.inStock + s.limited : 0;
  return (
    <article className={`product-card ${s && available ? 'has-stock' : ''}`}>
      <button
        className={`fav-btn ${fav ? 'active' : ''}`}
        onClick={() => toggleFavorite(product.id)}
        aria-label={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
        title={fav ? 'Retirer des favoris' : 'Suivre ce produit'}
      >
        {fav ? '★' : '☆'}
      </button>
      <Link to={`/produit/${encodeURIComponent(product.id)}`} className="product-card-link">
        <ProductImage src={product.imageUrl} category={product.category} alt={product.name} className="card-img" />
        <div className="product-card-body">
          <div className="tags">
            <span className={`tag cat-${product.category}`}>{categoryLabel(product.category).split(' (')[0]}</span>
            {product.setName && <span className="tag tag-ghost">{product.setName}</span>}
            {product.isDemo && <DemoBadge />}
          </div>
          <h3>{product.name}</h3>
          <div className="product-card-foot">
            <StatusBadge status={s?.best ?? 'unknown'} small />
            {s?.minPrice != null && <span className="price">dès {formatPrice(s.minPrice)}</span>}
          </div>
          <div className="muted small">
            {s
              ? available
                ? `${available} offre${available > 1 ? 's' : ''} disponible${available > 1 ? 's' : ''}${s.nearestKm != null ? ` · la plus proche à ${formatDistance(s.nearestKm)}` : ''}`
                : `Aucune offre disponible · vérifié ${timeAgo(s.lastCheckedAt)}`
              : 'Aucune donnée de stock dans la zone'}
          </div>
        </div>
      </Link>
    </article>
  );
}
