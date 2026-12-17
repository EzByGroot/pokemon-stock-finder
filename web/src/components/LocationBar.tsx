import { useEffect, useRef, useState } from 'react';
import { useLocation2 } from '../lib/location';
import { api, qs } from '../lib/api';
import { useDebounced } from '../lib/useAsync';
import { RadiusSlider } from './RadiusSlider';

interface GeoResult {
  label: string;
  lat: number;
  lon: number;
}

export function CitySearch({ onPick }: { onPick?: () => void }) {
  const { setManual } = useLocation2();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<GeoResult[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const dq = useDebounced(q, 450);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (dq.trim().length < 3) {
      setResults([]);
      return;
    }
    let alive = true;
    api
      .get<{ results: GeoResult[] }>(`/api/geocode${qs({ q: dq })}`)
      .then((r) => alive && (setResults(r.results), setErr(null), setOpen(true)))
      .catch((e) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [dq]);

  useEffect(() => {
    const h = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  return (
    <div className="city-search" ref={box}>
      <input value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setOpen(true)} placeholder="Chercher une ville, une adresse…" aria-label="Chercher une ville" />
      {open && (results.length > 0 || err) && (
        <div className="dropdown">
          {err && <div className="dropdown-item muted">{err}</div>}
          {results.map((r) => (
            <button
              key={`${r.lat},${r.lon}`}
              className="dropdown-item"
              onClick={() => {
                setManual(r.lat, r.lon, r.label.split(',').slice(0, 2).join(','));
                setQ('');
                setOpen(false);
                onPick?.();
              }}
            >
              {r.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function LocationBar({ showRadius = true }: { showRadius?: boolean }) {
  const { position, radiusKm, setRadiusKm, status, error, locate } = useLocation2();
  return (
    <div className="location-bar card">
      <div className="loc-row">
        <div className="loc-current">
          <span className="loc-pin">{position.source === 'gps' ? '📍' : position.source === 'manual' ? '🗺️' : '📌'}</span>
          <div>
            <div className="loc-label">{position.label}</div>
            <div className="muted small">
              {position.source === 'gps' ? `Localisé par GPS${position.accuracy ? ` (±${Math.round(position.accuracy)} m)` : ''}` : position.source === 'manual' ? 'Zone choisie manuellement' : 'Activez la localisation pour des résultats autour de vous'}
            </div>
          </div>
        </div>
        <button className="btn btn-primary" onClick={locate} disabled={status === 'locating'}>
          {status === 'locating' ? 'Localisation…' : '◎ Me localiser'}
        </button>
        <CitySearch />
      </div>
      {error && <div className="notice notice-warn small">{error}</div>}
      {showRadius && <RadiusSlider value={radiusKm} onChange={setRadiusKm} compact />}
    </div>
  );
}
