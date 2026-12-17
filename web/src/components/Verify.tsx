import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../lib/api';
import { useAppData } from '../lib/appdata';
import { formatDistance } from '../lib/format';
import { verifyUrl, type useVerify } from '../lib/verify';
import type { Product, Store } from '../lib/types';

type Verify = ReturnType<typeof useVerify>;

/** Bandeau affiché pendant une vérification : au retour, un appui ouvre « Qu'avez-vous vu ? ». */
export function VerifyBanner({ v }: { v: Verify }) {
  if (!v.pending) return null;
  return createPortal(
    <div className="verify-banner">
      <div className="grow small">
        Vérification en cours : <strong>{v.pending.storeName}</strong> sur le site {v.pending.retailerName}
      </div>
      <button className="btn btn-sm btn-primary" onClick={v.answer}>
        Qu'avez-vous vu ?
      </button>
      <button className="btn btn-sm btn-ghost" aria-label="Annuler" onClick={v.cancel}>
        ✕
      </button>
    </div>,
    document.body,
  );
}

/** Fiche magasin : comment connaître son stock. */
export function StoreVerifyCard({ store, v }: { store: Store; v: Verify }) {
  const { retailerById, favorites } = useAppData();
  const retailer = retailerById(store.retailerId);
  const url = verifyUrl(retailer);
  const [followed, setFollowed] = useState<Product[]>([]);
  useEffect(() => {
    if (!url || !favorites.size) return setFollowed([]);
    api
      .get<{ products: Product[] }>('/api/products')
      .then((r) => setFollowed(r.products.filter((p) => favorites.has(p.id)).slice(0, 6)))
      .catch(() => {});
  }, [url, favorites]);
  const start = (productId?: string) => v.start({ storeId: store.id, storeName: store.name, retailerName: retailer?.name ?? store.retailerName, productId });

  if (!url) {
    return (
      <div className="card verify-card">
        <h3>Connaître le stock de ce magasin</h3>
        <p className="muted small">
          {store.retailerName} n'affiche pas le stock de ses magasins en ligne.{' '}
          {store.phone ? 'Le plus simple : appelez la boutique.' : store.website ? 'Regardez son site ou passez en boutique.' : 'Passez en boutique.'} Puis signalez ce que vous
          avez constaté.
        </p>
        <div className="store-actions">
          {store.phone && (
            <a className="btn btn-sm btn-primary" href={`tel:${store.phone}`}>
              📞 Appeler {store.phone}
            </a>
          )}
          {store.website && (
            <a className="btn btn-sm" href={store.website} target="_blank" rel="noreferrer">
              Site de la boutique ↗
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="card verify-card">
      <h3>Vérifier le stock sur le site {retailer?.name}</h3>
      <ol className="steps small">
        <li>
          Sur le site, <strong>choisissez ce magasin</strong>
          {store.address ? ` (${store.address})` : ''} comme magasin de retrait.
        </li>
        <li>Regardez la mention « disponible en magasin », « retrait possible » ou « drive ».</li>
        <li>Revenez ici : l'app vous demande ce que vous avez vu.</li>
      </ol>
      <div className="store-actions">
        <a className="btn btn-sm btn-primary" href={url} target="_blank" rel="noreferrer" onClick={() => start()}>
          Vérifier sur {retailer?.name} ↗
        </a>
        {store.website && (
          <a className="btn btn-sm btn-ghost" href={store.website} target="_blank" rel="noreferrer">
            Page du magasin ↗
          </a>
        )}
      </div>
      {followed.length > 0 && (
        <>
          <div className="muted small">Vos produits suivis :</div>
          <div className="chips">
            {followed.map((p) => (
              <a key={p.id} className="chip" href={verifyUrl(retailer, p.name)!} target="_blank" rel="noreferrer" onClick={() => start(p.id)}>
                {p.name} ↗
              </a>
            ))}
          </div>
        </>
      )}
      <p className="muted small">Le site ne montre pas toujours le rayon jouets : en cas de doute, appelez le magasin{store.phone ? ` (${store.phone})` : ''}.</p>
    </div>
  );
}

/** Fiche produit : les magasins proches où vérifier ce produit. */
export function ProductVerifyList({ stores, product, v }: { stores: Store[]; product: Product; v: Verify }) {
  const { retailerById } = useAppData();
  const rows = stores
    .map((s) => ({ s, r: retailerById(s.retailerId) }))
    .filter(({ r }) => r?.physicalStores && verifyUrl(r))
    .slice(0, 8);
  if (!rows.length) return null;
  return (
    <div className="card verify-card">
      <h3>Vérifier dans les magasins proches</h3>
      <p className="muted small">
        Ouvrez le site de l'enseigne, choisissez le magasin, regardez s'il est « disponible en magasin », puis revenez ici pour indiquer ce que vous avez vu.
      </p>
      <div className="verify-rows">
        {rows.map(({ s, r }) => (
          <div key={s.id} className="verify-row">
            <span className="retailer-dot" style={{ background: s.retailerColor }} />
            <div className="grow">
              <div className="ellipsis">
                <strong>{s.name}</strong>
              </div>
              <div className="muted small ellipsis">
                {formatDistance(s.distanceKm)}
                {s.address ? ` · ${s.address}` : ''}
              </div>
            </div>
            <a
              className="btn btn-sm"
              href={verifyUrl(r, product.name)!}
              target="_blank"
              rel="noreferrer"
              onClick={() => v.start({ storeId: s.id, storeName: s.name, retailerName: r!.name, productId: product.id })}
            >
              Vérifier ↗
            </a>
          </div>
        ))}
      </div>
    </div>
  );
}
