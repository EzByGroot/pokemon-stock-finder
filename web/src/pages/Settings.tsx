import { useEffect, useState } from 'react';
import { api, IS_STANDALONE } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { useLocation2 } from '../lib/location';
import { useAppData } from '../lib/appdata';
import { LocationBar } from '../components/LocationBar';
import { RadiusSlider } from '../components/RadiusSlider';
import { Notice, Toggle } from '../components/ui';
import { notificationsActive, disablePush, enablePush, pushSupported } from '../lib/push';
import { formatDateTime } from '../lib/format';

interface ConnectorsResponse {
  connectors: { id: string; name: string; kind: string; status: string; description: string }[];
  runs: { id: number; connector_id: string; started_at: string; ok: number; checked: number; errors: number; message: string | null }[];
  stats: { links: { n: number; enabled: number | null; errors: number | null }; stores: { n: number }; reports: { n: number }; tcgdexLastSync: string | null };
  config: { checkIntervalMin: number; perHostDelaySec: number; httpCacheTtlMin: number };
}

export default function Settings() {
  const { position, radiusKm, setRadiusKm } = useLocation2();
  const { retailers, demoMode, notificationsEnabled, refreshSettings, bump } = useAppData();
  const [pushOn, setPushOn] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'info' | 'warn' | 'error'; text: string } | null>(null);
  const conn = useAsync(() => api.get<ConnectorsResponse>('/api/connectors'), []);

  useEffect(() => {
    notificationsActive().then(setPushOn);
  }, []);

  const togglePush = async (v: boolean) => {
    setMsg(null);
    try {
      if (v) {
        const r = await enablePush();
        setPushOn(r.ok);
        setMsg({ kind: r.ok ? 'info' : 'warn', text: r.message });
      } else {
        await disablePush();
        setPushOn(false);
      }
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>Paramètres</h1>
      </header>

      <section className="card settings-section">
        <h2>Localisation et distance</h2>
        <LocationBar showRadius={false} />
        <RadiusSlider value={radiusKm} onChange={setRadiusKm} />
        <div className="muted small">
          Position utilisée : {position.lat.toFixed(4)}, {position.lon.toFixed(4)} — stockée uniquement dans ce navigateur (et dans vos alertes, pour calculer les distances).
        </div>
      </section>

      <section className="card settings-section">
        <h2>Notifications</h2>
        <Toggle
          checked={notificationsEnabled}
          onChange={async (v) => {
            await api.patch('/api/settings', { notificationsEnabled: v });
            refreshSettings();
          }}
          label="Envoyer des notifications de retour en stock"
        />
        <Toggle checked={pushOn} onChange={togglePush} label={`Notifications push sur cet appareil${pushSupported() ? '' : ' (non supporté par ce navigateur)'}`} />
        {pushOn && (
          <button
            className="btn btn-sm"
            onClick={async () => {
              if (IS_STANDALONE) {
                const reg = await navigator.serviceWorker?.getRegistration();
                if (reg) await reg.showNotification('Pokémon Stock Finder', { body: 'Notification de test', icon: 'icon.svg' });
                else new Notification('Pokémon Stock Finder', { body: 'Notification de test' });
                setMsg({ kind: 'info', text: 'Notification de test affichée.' });
                return;
              }
              const r = await api.post<{ sent: number }>('/api/push/test');
              setMsg({ kind: 'info', text: `Notification de test envoyée à ${r.sent} appareil(s).` });
            }}
          >
            Envoyer une notification de test
          </button>
        )}
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        <div className="muted small">Sur iPhone, ajoutez d'abord l'application à l'écran d'accueil (Partager → « Sur l'écran d'accueil ») pour recevoir les notifications push.</div>
        {IS_STANDALONE && (
          <div className="muted small">
            Version gratuite : les alertes sont vérifiées par l'application elle-même, quand elle est ouverte ou en arrière-plan récent. Elles ne peuvent pas vous réveiller si l'app est fermée
            depuis longtemps.
          </div>
        )}
      </section>

      {!IS_STANDALONE && (
      <section className="card settings-section">
        <h2>Mode démonstration</h2>
        <p className="muted">
          Charge des magasins, prix et stocks <strong>fictifs</strong> autour de votre position pour découvrir l'interface. Tout est marqué « DÉMO » et peut être supprimé d'un clic. Les vraies
          données ne sont jamais mélangées à la démo.
        </p>
        <div className="row gap">
          <button
            className="btn"
            onClick={async () => {
              await api.post('/api/demo', { lat: position.lat, lon: position.lon });
              await refreshSettings();
              bump();
            }}
          >
            Charger la démo ici
          </button>
          <button
            className="btn btn-ghost danger"
            disabled={!demoMode}
            onClick={async () => {
              await api.del('/api/demo');
              await refreshSettings();
              bump();
            }}
          >
            Supprimer les données de démo
          </button>
        </div>
      </section>
      )}

      <section className="card settings-section">
        <h2>Sources de données</h2>
        {conn.data && (
          <>
            <div className="muted small">
              {conn.data.stats.stores.n} magasins OpenStreetMap en cache · {conn.data.stats.links.n} page(s) produit surveillée(s)
              {conn.data.stats.links.errors ? ` dont ${conn.data.stats.links.errors} en erreur` : ''} · {conn.data.stats.reports.n} signalement(s) · vérification toutes les{' '}
              {conn.data.config.checkIntervalMin} min, {conn.data.config.perHostDelaySec} s minimum entre deux requêtes vers un même site, cache {conn.data.config.httpCacheTtlMin} min
            </div>
            <div className="sources">
              {conn.data.connectors.map((c) => (
                <div key={c.id} className="source">
                  <div className="row-between">
                    <strong>{c.name}</strong>
                    <span className={`tag ${c.status === 'active' ? 'tag-ok' : ''}`}>{c.status === 'active' ? 'actif' : c.status}</span>
                  </div>
                  <div className="muted small">{c.description}</div>
                </div>
              ))}
            </div>
            {conn.data.runs.length > 0 && (
              <details>
                <summary>Dernières exécutions</summary>
                <table className="table small">
                  <tbody>
                    {conn.data.runs.map((r) => (
                      <tr key={r.id}>
                        <td>{formatDateTime(r.started_at)}</td>
                        <td>{r.connector_id}</td>
                        <td>{r.checked} vérifiée(s)</td>
                        <td className={r.errors ? 'txt-out' : 'txt-ok'}>{r.errors} erreur(s)</td>
                        <td className="muted">{r.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )}
          </>
        )}
        <h3>Enseignes</h3>
        <div className="retailer-table">
          {retailers.map((r) => (
            <div key={r.id} className="retailer-row">
              <span className="retailer-dot big" style={{ background: r.color }} />
              <div className="grow">
                <strong>{r.name}</strong>
                <div className="small">
                  <span className="tag">{r.physicalStores ? 'Magasins (OSM)' : 'En ligne uniquement'}</span>{' '}
                  <span className={`tag ${r.stock.online === 'product-page' ? 'tag-ok' : ''}`}>Stock en ligne : {r.stock.online === 'product-page' ? 'page produit' : 'non'}</span>{' '}
                  <span className={`tag ${r.hasStoreConnector ? 'tag-ok' : ''}`}>Stock magasin : {r.hasStoreConnector ? 'automatique' : 'signalements'}</span>
                </div>
                <div className="muted small">{r.stock.notes}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="card settings-section">
        <h2>À propos</h2>
        <p className="muted small">
          Pokémon Stock Finder n'invente jamais de stock : une disponibilité n'est affichée que si elle provient d'une source identifiée (page produit de l'enseigne, signalement daté). Sinon, le
          statut est « Stock inconnu ». Application non officielle, sans lien avec Nintendo, The Pokémon Company, Creatures, GAME FREAK ou les enseignes citées. Données cartographiques ©
          contributeurs OpenStreetMap (ODbL), fond de carte © OpenStreetMap, extensions © TCGdex.
        </p>
      </section>
    </div>
  );
}
