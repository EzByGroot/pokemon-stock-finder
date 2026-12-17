import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { useAppData } from '../lib/appdata';
import { DemoBadge, Empty, ProductImage, Spinner, StatusBadge, Toggle } from '../components/ui';
import { AlertModal } from '../components/Modals';
import { RADIUS_STEPS, formatDateTime, timeAgo } from '../lib/format';
import type { AlertRule, NotificationItem } from '../lib/types';

export default function Alerts() {
  const { retailers, retailerById, version, bump, refreshUnread, notificationsEnabled } = useAppData();
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const notifs = useAsync(() => api.get<{ unread: number; items: NotificationItem[] }>('/api/notifications'), [version]);
  const rules = useAsync(() => api.get<{ rules: AlertRule[] }>('/api/alerts'), [version]);

  const patch = async (id: number, body: Partial<AlertRule>) => {
    await api.patch(`/api/alerts/${id}`, body);
    rules.reload();
  };
  const markAll = async () => {
    await api.post('/api/notifications/read');
    notifs.reload();
    refreshUnread();
  };

  return (
    <div className="page">
      <header className="page-head row-between">
        <div>
          <h1>Alertes</h1>
          <p className="muted hide-mobile">Recevez une notification quand un produit suivi revient en stock dans votre rayon.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setModal(true)}>
          + Nouvelle alerte
        </button>
      </header>
      {!notificationsEnabled && (
        <div className="notice notice-warn">
          Les notifications sont désactivées. <Link to="/parametres">Les activer</Link>
        </div>
      )}

      <section>
        <h2 className="section-title">Produits surveillés</h2>
        {rules.loading && !rules.data && <Spinner />}
        {rules.data?.rules.length === 0 && (
          <Empty title="Aucune alerte" icon="🔔">
            Créez une alerte depuis un produit ou avec le bouton « Nouvelle alerte ».
          </Empty>
        )}
        <div className="rules">
          {rules.data?.rules.map((r) => (
            <div key={r.id} className={`rule card ${r.enabled ? '' : 'disabled'}`}>
              <Link to={`/produit/${encodeURIComponent(r.productId)}`} className="rule-thumb">
                <ProductImage src={r.productImage ?? null} category="autre" alt={r.productName ?? ''} />
              </Link>
              <div className="grow">
                <Link to={`/produit/${encodeURIComponent(r.productId)}`}>
                  <strong>{r.productName}</strong>
                </Link>
                <div className="muted small">
                  ≤ {r.maxDistanceKm} km · {r.retailerIds.length ? r.retailerIds.map((id) => retailerById(id)?.name ?? id).join(', ') : 'toutes les enseignes'}
                  {r.includeOnline ? ' · en ligne inclus' : ''}
                </div>
                {editing === r.id && (
                  <div className="rule-edit">
                    <div className="seg wrap">
                      {RADIUS_STEPS.map((s) => (
                        <button key={s} className={r.maxDistanceKm === s ? 'active' : ''} onClick={() => patch(r.id, { maxDistanceKm: s })}>
                          {s} km
                        </button>
                      ))}
                    </div>
                    <div className="chips">
                      {retailers.map((ret) => (
                        <button
                          key={ret.id}
                          className={`chip ${r.retailerIds.includes(ret.id) ? 'active' : ''}`}
                          onClick={() => patch(r.id, { retailerIds: r.retailerIds.includes(ret.id) ? r.retailerIds.filter((x) => x !== ret.id) : [...r.retailerIds, ret.id] })}
                        >
                          <span className="retailer-dot" style={{ background: ret.color }} />
                          {ret.name}
                        </button>
                      ))}
                    </div>
                    <Toggle checked={r.includeOnline} onChange={(v) => patch(r.id, { includeOnline: v })} label="Inclure la vente en ligne" />
                  </div>
                )}
              </div>
              <div className="rule-actions">
                <Toggle checked={r.enabled} onChange={(v) => patch(r.id, { enabled: v })} label={r.enabled ? 'Active' : 'Inactive'} />
                <button className="btn btn-sm btn-ghost" onClick={() => setEditing(editing === r.id ? null : r.id)}>
                  {editing === r.id ? 'Terminer' : 'Modifier'}
                </button>
                <button
                  className="btn btn-sm btn-ghost danger"
                  onClick={async () => {
                    await api.del(`/api/alerts/${r.id}`);
                    rules.reload();
                  }}
                >
                  Supprimer
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2 className="section-title">Notifications {notifs.data && notifs.data.unread > 0 && <span className="badge-count">{notifs.data.unread}</span>}</h2>
          {notifs.data && notifs.data.items.length > 0 && (
            <button className="link" onClick={markAll}>
              Tout marquer comme lu
            </button>
          )}
        </div>
        {notifs.data?.items.length === 0 && (
          <Empty title="Aucune notification pour l'instant" icon="📭">
            Vous serez prévenu dès qu'un produit surveillé passe de « rupture » ou « inconnu » à « en stock ».
          </Empty>
        )}
        <div className="notifs">
          {notifs.data?.items.map((n) => (
            <Link key={n.id} to={`/produit/${encodeURIComponent(n.productId)}`} className={`notif ${n.readAt ? '' : 'unread'}`}>
              <ProductImage src={n.productImage} category="autre" alt="" className="notif-img" />
              <div className="grow">
                <strong>{n.title}</strong> {n.isDemo && <DemoBadge />}
                <div className="small">{n.body}</div>
                <div className="muted small" title={formatDateTime(n.createdAt)}>
                  {timeAgo(n.createdAt)}
                </div>
              </div>
              <StatusBadge status={n.status} small />
            </Link>
          ))}
        </div>
      </section>
      {modal && <AlertModal onClose={() => setModal(false)} onDone={bump} />}
    </div>
  );
}
