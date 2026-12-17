import { api, IS_STANDALONE } from './api';

function urlBase64ToUint8Array(base64: string) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function registerSW() {
  if (!('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
}

/** Indique si les notifications sont actives sur cet appareil. */
export async function notificationsActive(): Promise<boolean> {
  if (IS_STANDALONE) return typeof Notification !== 'undefined' && Notification.permission === 'granted' && localStorage.getItem('psf.notif') === '1';
  return !!(await currentSubscription());
}

export async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Demande l'autorisation, abonne le navigateur et enregistre l'abonnement côté serveur. */
export async function enablePush(): Promise<{ ok: boolean; message: string }> {
  if (IS_STANDALONE) {
    if (typeof Notification === 'undefined')
      return { ok: false, message: "Ce navigateur ne gère pas les notifications (sur iPhone : ajoutez d'abord l'app à l'écran d'accueil)." };
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return { ok: false, message: 'Notifications refusées dans le navigateur.' };
    localStorage.setItem('psf.notif', '1');
    return { ok: true, message: "Notifications activées sur cet appareil. Elles s'affichent quand l'app est ouverte ou en arrière-plan récent." };
  }
  if (!pushSupported())
    return { ok: false, message: "Ce navigateur ne gère pas les notifications push (sur iPhone : ajoutez d'abord l'app à l'écran d'accueil)." };
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, message: 'Notifications refusées dans le navigateur.' };
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await registerSW());
  if (!reg) return { ok: false, message: 'Service worker indisponible.' };
  await navigator.serviceWorker.ready;
  const { publicKey } = await api.get<{ publicKey: string }>('/api/push/public-key');
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }));
  await api.post('/api/push/subscribe', sub.toJSON());
  return { ok: true, message: 'Notifications activées sur cet appareil.' };
}

export async function disablePush() {
  if (IS_STANDALONE) {
    localStorage.removeItem('psf.notif');
    return;
  }
  const sub = await currentSubscription();
  if (sub) {
    await api.post('/api/push/unsubscribe', { endpoint: sub.endpoint });
    await sub.unsubscribe();
  }
}
