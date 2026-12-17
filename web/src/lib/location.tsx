import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, qs, IS_PREVIEW } from './api';

export interface Position {
  lat: number;
  lon: number;
  label: string;
  source: 'gps' | 'manual' | 'default';
  accuracy?: number;
}

type GeoStatus = 'idle' | 'locating' | 'ok' | 'denied' | 'unavailable' | 'error';

interface LocationCtx {
  position: Position;
  radiusKm: number;
  setRadiusKm: (r: number) => void;
  status: GeoStatus;
  error: string | null;
  locate: () => void;
  setManual: (lat: number, lon: number, label?: string) => void;
}

const DEFAULT: Position = { lat: 48.8566, lon: 2.3522, label: 'Paris (position par défaut)', source: 'default' };
const Ctx = createContext<LocationCtx | null>(null);

function load<T>(key: string, def: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : def;
  } catch {
    return def;
  }
}

function store(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* stockage indisponible (navigation privée, cadre isolé) */
  }
}

export function LocationProvider({ children }: { children: ReactNode }) {
  const [position, setPosition] = useState<Position>(() => load('psf.position', DEFAULT));
  const [radiusKm, setRadius] = useState<number>(() => load('psf.radius', 20));
  const [status, setStatus] = useState<GeoStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => store('psf.position', position), [position]);
  useEffect(() => store('psf.radius', radiusKm), [radiusKm]);

  const resolveLabel = useCallback(async (lat: number, lon: number, fallback: string) => {
    try {
      const r = await api.get<{ label: string | null }>(`/api/reverse${qs({ lat, lon })}`);
      if (r.label) setPosition((p) => (p.lat === lat && p.lon === lon ? { ...p, label: r.label! } : p));
    } catch {
      setPosition((p) => (p.lat === lat && p.lon === lon ? { ...p, label: fallback } : p));
    }
  }, []);

  const locate = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setStatus('unavailable');
      setError("La géolocalisation n'est pas disponible sur cet appareil.");
      return;
    }
    setStatus('locating');
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 1e5) / 1e5;
        const lon = Math.round(pos.coords.longitude * 1e5) / 1e5;
        setPosition({ lat, lon, label: 'Ma position', source: 'gps', accuracy: pos.coords.accuracy });
        setStatus('ok');
        resolveLabel(lat, lon, 'Ma position');
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setStatus('denied');
          setError(
            IS_PREVIEW
              ? "La localisation n'est pas disponible dans l'aperçu : choisissez une ville (ex. Lyon, Lille, Bordeaux)."
              : 'Accès à la localisation refusé. Autorisez-le dans les réglages du navigateur, ou choisissez une ville.',
          );
        } else {
          setStatus('error');
          setError('Impossible de vous localiser pour le moment. Choisissez une ville ou réessayez.');
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5 * 60_000 },
    );
  }, [resolveLabel]);

  // Première visite : on demande la localisation automatiquement.
  useEffect(() => {
    if (!IS_PREVIEW && position.source === 'default' && !load('psf.askedGeo', false)) {
      store('psf.askedGeo', true);
      locate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setManual = useCallback(
    (lat: number, lon: number, label?: string) => {
      setPosition({ lat, lon, label: label ?? 'Zone choisie sur la carte', source: 'manual' });
      setError(null);
      setStatus('idle');
      if (!label) resolveLabel(lat, lon, 'Zone choisie sur la carte');
    },
    [resolveLabel],
  );

  const value = useMemo(
    () => ({ position, radiusKm, setRadiusKm: setRadius, status, error, locate, setManual }),
    [position, radiusKm, status, error, locate, setManual],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLocation2() {
  const c = useContext(Ctx);
  if (!c) throw new Error('LocationProvider manquant');
  return c;
}
