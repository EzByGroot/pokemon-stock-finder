import { useEffect, useMemo, useState } from 'react';
import { Modal, Notice, StatusBadge } from './ui';
import { api, qs, IS_STANDALONE } from '../lib/api';
import { useLocation2 } from '../lib/location';
import { useAppData } from '../lib/appdata';
import { RADIUS_STEPS, formatDistance } from '../lib/format';
import type { Product, Store, StockStatus } from '../lib/types';

const STATUSES: StockStatus[] = ['in_stock', 'limited', 'out_of_stock', 'unknown'];

function ProductPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => {
    api.get<{ products: Product[] }>('/api/products').then((r) => setProducts(r.products));
  }, []);
  const filtered = useMemo(() => {
    const n = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return products.filter((p) => p.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(n)).slice(0, 50);
  }, [products, q]);
  return (
    <div className="field">
      <label>Produit</label>
      <input placeholder="Filtrer les produits…" value={q} onChange={(e) => setQ(e.target.value)} />
      <select size={6} value={value} onChange={(e) => onChange(e.target.value)} className="listbox">
        {filtered.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Signalement de stock constaté en magasin (source « Signalement »). */
export function ReportModal({
  productId,
  storeId,
  fromSite,
  storeName,
  onClose,
  onDone,
}: {
  productId?: string;
  storeId?: string;
  /** Nom de l'enseigne si le stock a été vu sur son site (bouton « Vérifier sur le site »). */
  fromSite?: string;
  storeName?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { position } = useLocation2();
  const [pid, setPid] = useState(productId ?? '');
  const [sid, setSid] = useState(storeId ?? '');
  const [stores, setStores] = useState<Store[]>([]);
  const [storeFilter, setStoreFilter] = useState('');
  // Après une vérification sur le site, aucun statut n'est présélectionné : pas de « En stock » par erreur.
  const [status, setStatus] = useState<StockStatus | null>(fromSite ? null : 'in_stock');
  const [price, setPrice] = useState('');
  const [note, setNote] = useState(fromSite ? `Vu sur le site ${fromSite}` : '');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (storeId) return;
    api.get<{ stores: Store[] }>(`/api/stores${qs({ lat: position.lat, lon: position.lon, radius: 30 })}`).then((r) => setStores(r.stores)).catch((e) => setErr(e.message));
  }, [storeId, position.lat, position.lon]);

  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.post('/api/reports', { productId: pid, storeId: sid, status, price: price ? Number(price.replace(',', '.')) : null, note: note || null });
      onDone();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const shownStores = stores.filter((s) => `${s.name} ${s.address ?? ''}`.toLowerCase().includes(storeFilter.toLowerCase())).slice(0, 80);

  return (
    <Modal title={fromSite ? "Qu'avez-vous vu sur le site ?" : 'Signaler un stock en magasin'} onClose={onClose}>
      {fromSite ? (
        <Notice>
          Indiquez ce que le site <strong>{fromSite}</strong> affiche pour {storeName ? <strong>{storeName}</strong> : 'ce magasin'} (« disponible en magasin », « retrait
          possible », « indisponible »…). Le signalement est daté et marqué « vu sur le site ». Rien vu de clair ? Choisissez <strong>Inconnu</strong> ou fermez.
        </Notice>
      ) : (
        <Notice>
          Indiquez ce que vous avez <strong>constaté vous-même</strong> (en rayon, par téléphone…). Le signalement est daté et affiché comme tel.
        </Notice>
      )}
      {!productId && <ProductPicker value={pid} onChange={setPid} />}
      {!storeId && (
        <div className="field">
          <label>Magasin (30 km autour de vous)</label>
          <input placeholder="Filtrer les magasins…" value={storeFilter} onChange={(e) => setStoreFilter(e.target.value)} />
          <select size={6} value={sid} onChange={(e) => setSid(e.target.value)} className="listbox">
            {shownStores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} — {formatDistance(s.distanceKm)} {s.address ? `· ${s.address}` : ''}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="field">
        <label>Disponibilité constatée</label>
        <div className="seg wrap">
          {STATUSES.map((s) => (
            <button key={s} type="button" className={status === s ? 'active' : ''} onClick={() => setStatus(s)}>
              <StatusBadge status={s} small />
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Prix (€, facultatif)</label>
        <input inputMode="decimal" placeholder="ex : 54,99" value={price} onChange={(e) => setPrice(e.target.value)} />
      </div>
      <div className="field">
        <label>Note (facultatif)</label>
        <input maxLength={300} placeholder="ex : 3 restants en rayon jouets" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {err && <Notice kind="error">{err}</Notice>}
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Annuler
        </button>
        <button className="btn btn-primary" disabled={!pid || !sid || !status || busy} onClick={submit}>
          Enregistrer le signalement
        </button>
      </div>
    </Modal>
  );
}

/** Création d'une alerte de retour en stock. */
export function AlertModal({ productId, onClose, onDone }: { productId?: string; onClose: () => void; onDone: () => void }) {
  const { position, radiusKm } = useLocation2();
  const { retailers } = useAppData();
  const [pid, setPid] = useState(productId ?? '');
  const [dist, setDist] = useState(radiusKm);
  const [selected, setSelected] = useState<string[]>([]);
  const [online, setOnline] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    try {
      await api.post('/api/alerts', { productId: pid, maxDistanceKm: dist, lat: position.lat, lon: position.lon, retailerIds: selected, includeOnline: online });
      onDone();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Modal title="Créer une alerte de retour en stock" onClose={onClose}>
      {!productId && <ProductPicker value={pid} onChange={setPid} />}
      <div className="field">
        <label>
          Distance maximale autour de « {position.label} »
        </label>
        <div className="seg wrap">
          {RADIUS_STEPS.map((s) => (
            <button key={s} type="button" className={dist === s ? 'active' : ''} onClick={() => setDist(s)}>
              {s} km
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Magasins à surveiller {selected.length === 0 && <span className="muted">(toutes les enseignes)</span>}</label>
        <div className="chips">
          {retailers.map((r) => (
            <button
              key={r.id}
              type="button"
              className={`chip ${selected.includes(r.id) ? 'active' : ''}`}
              onClick={() => setSelected((s) => (s.includes(r.id) ? s.filter((x) => x !== r.id) : [...s, r.id]))}
            >
              <span className="retailer-dot" style={{ background: r.color }} />
              {r.name}
            </button>
          ))}
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} /> Inclure aussi la disponibilité en ligne des enseignes choisies
      </label>
      {err && <Notice kind="error">{err}</Notice>}
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Annuler
        </button>
        <button className="btn btn-primary" disabled={!pid} onClick={submit}>
          Créer l'alerte
        </button>
      </div>
    </Modal>
  );
}

/** Ajout d'une page produit d'enseigne à surveiller. */
export function AddLinkModal(props: { productId?: string; onClose: () => void; onDone: (productId: string) => void }) {
  return IS_STANDALONE ? <AddLinkGithub {...props} /> : <AddLinkServer {...props} />;
}

/** Version gratuite : les pages surveillées sont listées dans data/links.json du dépôt, vérifiées toutes les 30 min par GitHub Actions. */
function AddLinkGithub({ productId, onClose }: { productId?: string; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const repo = import.meta.env.VITE_GITHUB_REPO as string | undefined;
  const branch = (import.meta.env.VITE_GITHUB_BRANCH as string | undefined) || 'main';
  const ok = /^https?:\/\/\S+$/.test(url.trim());
  const line = JSON.stringify(productId ? { url: url.trim(), productId } : { url: url.trim() });
  return (
    <Modal title="Surveiller une page produit" onClose={onClose}>
      <Notice>
        Dans la version gratuite, les pages produits sont vérifiées <strong>toutes les 30 minutes par GitHub</strong> (prix et disponibilité publiés par l'enseigne). La liste se trouve dans le
        fichier <code>data/links.json</code> de votre dépôt.
      </Notice>
      <div className="field">
        <label>URL de la page produit</label>
        <input type="url" placeholder="https://www.exemple.fr/produit/…" value={url} onChange={(e) => setUrl(e.target.value)} />
      </div>
      {ok && (
        <>
          <div className="muted small">1. Copiez cette ligne :</div>
          <pre className="code-line">{line}</pre>
          <div className="muted small">
            2. Ouvrez <code>data/links.json</code> sur GitHub (crayon « Modifier »), ajoutez la ligne entre les crochets <code>[ ]</code> (séparée des autres par une virgule), puis
            « Commit changes ». La page apparaîtra ici après la prochaine vérification (quelques minutes).
          </div>
        </>
      )}
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Fermer
        </button>
        {ok && (
          <button
            className="btn"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(line);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? 'Copié ✔' : 'Copier'}
          </button>
        )}
        {repo && (
          <a className="btn btn-primary" href={`https://github.com/${repo}/edit/${branch}/data/links.json`} target="_blank" rel="noreferrer">
            Ouvrir sur GitHub
          </a>
        )}
      </div>
    </Modal>
  );
}

function AddLinkServer({ productId, onClose, onDone }: { productId?: string; onClose: () => void; onDone: (productId: string) => void }) {
  const [url, setUrl] = useState('');
  const [pid, setPid] = useState(productId ?? '');
  const [auto, setAuto] = useState(!productId);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await api.post<{ link: { productId: string }; check: { ok: boolean; status: StockStatus; error?: string; method?: string } }>('/api/links', {
        url: url.trim(),
        productId: auto ? undefined : pid,
      });
      setResult(
        r.check.ok
          ? { ok: true, text: `Page ajoutée ✔ — statut lu : ${r.check.status === 'unknown' ? 'inconnu (aucune donnée de disponibilité sur la page)' : r.check.status} (${r.check.method}). Elle sera revérifiée automatiquement.` }
          : { ok: false, text: `Page ajoutée, mais la vérification a échoué : ${r.check.error}. Statut affiché : « Stock inconnu ». Une nouvelle tentative aura lieu automatiquement.` },
      );
      onDone(r.link.productId);
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Surveiller une page produit" onClose={onClose}>
      <Notice>
        Collez l'adresse de la page du produit chez une enseigne (Fnac, Cultura, King Jouet, Smyths, boutique TCG…). L'application lit la disponibilité et le prix publiés dans la page (données
        structurées), en respectant robots.txt et avec un cache pour ne pas surcharger le site.
      </Notice>
      <div className="field">
        <label>URL de la page produit</label>
        <input type="url" placeholder="https://www.exemple.fr/produit/…" value={url} onChange={(e) => setUrl(e.target.value)} />
      </div>
      {!productId && (
        <label className="check">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Identifier le produit automatiquement depuis la page
        </label>
      )}
      {!productId && !auto && <ProductPicker value={pid} onChange={setPid} />}
      {result && <Notice kind={result.ok ? 'info' : 'warn'}>{result.text}</Notice>}
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Fermer
        </button>
        <button className="btn btn-primary" disabled={busy || !/^https?:\/\//.test(url.trim()) || (!auto && !pid)} onClick={submit}>
          {busy ? 'Vérification…' : 'Ajouter et vérifier'}
        </button>
      </div>
    </Modal>
  );
}

export function AddProductModal({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const { categories } = useAppData();
  const [sets, setSets] = useState<{ id: string; name: string }[]>([]);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('etb');
  const [setId, setSetId] = useState('');
  const [ean, setEan] = useState('');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.get<{ id: string; name: string }[]>('/api/sets').then(setSets).catch(() => {});
  }, []);
  const submit = async () => {
    try {
      const r = await api.post<{ product: { id: string } }>('/api/products', { name, category, setId: setId || null, ean: ean || null });
      onDone(r.product.id);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Modal title="Ajouter un produit au catalogue" onClose={onClose}>
      <div className="field">
        <label>Nom du produit</label>
        <input placeholder="ex : Coffret Dresseur d'Élite …" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="row">
        <div className="field grow">
          <label>Catégorie</label>
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field grow">
          <label>Extension</label>
          <select value={setId} onChange={(e) => setSetId(e.target.value)}>
            <option value="">—</option>
            {sets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.id})
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label>EAN / code-barres (facultatif)</label>
        <input inputMode="numeric" value={ean} onChange={(e) => setEan(e.target.value)} />
      </div>
      {err && <Notice kind="error">{err}</Notice>}
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Annuler
        </button>
        <button className="btn btn-primary" disabled={name.trim().length < 3} onClick={submit}>
          Ajouter
        </button>
      </div>
    </Modal>
  );
}

/** Boutique absente d'OpenStreetMap (souvent une petite boutique TCG) : ajout à la main. */
export function AddStoreModal({ center, onClose, onDone }: { center: { lat: number; lon: number }; onClose: () => void; onDone: (s: Store) => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'tcg' | 'independant'>('tcg');
  const [q, setQ] = useState('');
  const [results, setResults] = useState<{ label: string; lat: number; lon: number }[]>([]);
  const [place, setPlace] = useState<{ label: string; lat: number; lon: number } | null>(null);
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const search = async () => {
    setErr(null);
    try {
      const r = await api.get<{ results: { label: string; lat: number; lon: number }[] }>(`/api/geocode${qs({ q })}`);
      setResults(r.results);
      if (!r.results.length) setErr('Adresse introuvable : essayez « numéro rue, ville », ou placez la boutique au centre de la carte.');
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const url = website.trim() && !/^https?:\/\//i.test(website.trim()) ? `https://${website.trim()}` : website.trim();
      const r = await api.post<{ store: Store }>('/api/stores', {
        name,
        kind,
        lat: place!.lat,
        lon: place!.lon,
        address: place!.label.startsWith('Centre de la carte') ? null : place!.label.split(',').slice(0, 3).join(',').trim(),
        phone: phone || null,
        website: url || null,
      });
      onDone(r.store);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Ajouter une boutique" onClose={onClose}>
      <Notice>
        Une boutique TCG manque sur la carte ? Ajoutez-la : vous pourrez ensuite y signaler du stock et recevoir des alertes.
        {IS_STANDALONE && ' Elle est enregistrée sur cet appareil.'}
      </Notice>
      <div className="field">
        <label>Nom de la boutique</label>
        <input maxLength={120} placeholder="ex : Le Repaire du Joueur" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label>Type</label>
        <div className="seg wrap">
          <button type="button" className={kind === 'tcg' ? 'active' : ''} onClick={() => setKind('tcg')}>
            Boutique TCG / jeux de cartes
          </button>
          <button type="button" className={kind === 'independant' ? 'active' : ''} onClick={() => setKind('independant')}>
            Jouets, mangas, autre
          </button>
        </div>
      </div>
      <div className="field">
        <label>Emplacement</label>
        {place ? (
          <div className="row gap">
            <div className="grow small">📍 {place.label}</div>
            <button className="btn btn-sm btn-ghost" onClick={() => setPlace(null)}>
              Changer
            </button>
          </div>
        ) : (
          <>
            <div className="row gap">
              <input className="grow" placeholder="Adresse : 12 rue …, Castres" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && q.trim() && search()} />
              <button className="btn btn-sm" disabled={!q.trim()} onClick={search}>
                Chercher
              </button>
            </div>
            {results.length > 0 && (
              <div className="geo-results">
                {results.map((r, i) => (
                  <button key={i} className="geo-result" onClick={() => (setPlace(r), setResults([]))}>
                    {r.label}
                  </button>
                ))}
              </div>
            )}
            <button className="btn btn-sm btn-ghost" onClick={() => setPlace({ label: 'Centre de la carte (déplacez la carte avant d’ouvrir cette fenêtre)', ...center })}>
              Placer au centre de la carte
            </button>
          </>
        )}
      </div>
      <div className="field">
        <label>Téléphone (facultatif, pour appeler la boutique)</label>
        <input inputMode="tel" maxLength={40} placeholder="05 63 …" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <div className="field">
        <label>Site web (facultatif)</label>
        <input inputMode="url" maxLength={300} placeholder="www.exemple.fr" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>
      {place && (
        <p className="muted small">
          Pour qu'elle apparaisse aussi pour tout le monde, vous pouvez la signaler sur{' '}
          <a href={`https://www.openstreetmap.org/note/new#map=18/${place.lat}/${place.lon}`} target="_blank" rel="noreferrer">
            OpenStreetMap
          </a>
          .
        </p>
      )}
      {err && <Notice kind="error">{err}</Notice>}
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Annuler
        </button>
        <button className="btn btn-primary" disabled={name.trim().length < 2 || !place || busy} onClick={submit}>
          Ajouter la boutique
        </button>
      </div>
    </Modal>
  );
}
