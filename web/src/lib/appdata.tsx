import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';
import type { Category, Retailer } from './types';

interface AppData {
  retailers: Retailer[];
  categories: Category[];
  retailerById: (id: string) => Retailer | undefined;
  categoryLabel: (id: string) => string;
  demoMode: boolean;
  notificationsEnabled: boolean;
  unread: number;
  refreshSettings: () => Promise<void>;
  refreshUnread: () => Promise<void>;
  favorites: Set<string>;
  toggleFavorite: (id: string) => Promise<void>;
  /** Compteur incrémenté à chaque modification de données (pour recharger les pages). */
  version: number;
  bump: () => void;
}

const Ctx = createContext<AppData | null>(null);

export function AppDataProvider({ children }: { children: ReactNode }) {
  const [retailers, setRetailers] = useState<Retailer[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [demoMode, setDemo] = useState(false);
  const [notificationsEnabled, setNotif] = useState(true);
  const [unread, setUnread] = useState(0);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  // Version gratuite : les magasins lointains arrivent en arrière-plan → rafraîchir les pages.
  useEffect(() => {
    window.addEventListener('psf:stores', bump);
    return () => window.removeEventListener('psf:stores', bump);
  }, [bump]);

  const refreshSettings = useCallback(async () => {
    const s = await api.get<{ demoMode: boolean; notificationsEnabled: boolean }>('/api/settings');
    setDemo(s.demoMode);
    setNotif(s.notificationsEnabled);
  }, []);
  const refreshUnread = useCallback(async () => {
    try {
      const n = await api.get<{ unread: number }>('/api/notifications');
      setUnread(n.unread);
    } catch {
      /* serveur indisponible */
    }
  }, []);

  useEffect(() => {
    api.get<Retailer[]>('/api/retailers').then(setRetailers).catch(() => {});
    api.get<Category[]>('/api/categories').then(setCategories).catch(() => {});
    api.get<{ productIds: string[] }>('/api/favorites').then((f) => setFavorites(new Set(f.productIds))).catch(() => {});
    refreshSettings().catch(() => {});
    refreshUnread();
    const t = setInterval(refreshUnread, 60_000);
    return () => clearInterval(t);
  }, [refreshSettings, refreshUnread]);

  const toggleFavorite = useCallback(
    async (id: string) => {
      const isFav = favorites.has(id);
      await (isFav ? api.del(`/api/favorites/${encodeURIComponent(id)}`) : api.put(`/api/favorites/${encodeURIComponent(id)}`));
      setFavorites((prev) => {
        const n = new Set(prev);
        if (isFav) n.delete(id);
        else n.add(id);
        return n;
      });
    },
    [favorites],
  );

  const value = useMemo<AppData>(
    () => ({
      retailers,
      categories,
      retailerById: (id) => retailers.find((r) => r.id === id),
      categoryLabel: (id) => categories.find((c) => c.id === id)?.label ?? id,
      demoMode,
      notificationsEnabled,
      unread,
      refreshSettings,
      refreshUnread,
      favorites,
      toggleFavorite,
      version,
      bump,
    }),
    [retailers, categories, demoMode, notificationsEnabled, unread, refreshSettings, refreshUnread, favorites, toggleFavorite, version, bump],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppData() {
  const c = useContext(Ctx);
  if (!c) throw new Error('AppDataProvider manquant');
  return c;
}
