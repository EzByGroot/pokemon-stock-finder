import webpush from 'web-push';
import fs from 'node:fs';
import path from 'node:path';
import type { DB } from '../db/index.js';
import { nowIso } from '../db/index.js';
import { config } from '../config.js';
import { log } from '../lib/log.js';

/**
 * Notifications Web Push (standard W3C, VAPID) : fonctionnent sur Android, ordinateur
 * et iPhone (iOS 16.4+ quand l'app est ajoutée à l'écran d'accueil), sans service tiers.
 * Les clés VAPID sont générées au premier lancement et stockées dans data/vapid.json.
 */
let keys: { publicKey: string; privateKey: string } | null = null;

export function initPush(): { publicKey: string } {
  if (keys) return { publicKey: keys.publicKey };
  const file = path.join(config.dataDir, 'vapid.json');
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    keys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  } else if (fs.existsSync(file)) {
    keys = JSON.parse(fs.readFileSync(file, 'utf8'));
  } else {
    keys = webpush.generateVAPIDKeys();
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(keys, null, 2), { mode: 0o600 });
  }
  webpush.setVapidDetails(config.vapidSubject, keys!.publicKey, keys!.privateKey);
  return { publicKey: keys!.publicKey };
}

export function saveSubscription(db: DB, sub: webpush.PushSubscription) {
  db.prepare(
    'INSERT INTO push_subscriptions(endpoint, subscription, created_at) VALUES (?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET subscription = excluded.subscription',
  ).run(sub.endpoint, JSON.stringify(sub), nowIso());
}

export function removeSubscription(db: DB, endpoint: string) {
  db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
}

export async function sendPushToAll(db: DB, payload: { title: string; body: string; url?: string; tag?: string }) {
  if (!keys) return { sent: 0 };
  const subs = db.prepare('SELECT endpoint, subscription FROM push_subscriptions').all() as { endpoint: string; subscription: string }[];
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(JSON.parse(s.subscription), JSON.stringify(payload), { TTL: 3600 });
        sent++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) removeSubscription(db, s.endpoint); // abonnement expiré
        else log.warn('Push échoué :', (e as Error).message);
      }
    }),
  );
  return { sent };
}
