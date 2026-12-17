import { RADIUS_STEPS } from '../lib/format';

export function RadiusSlider({ value, onChange, compact }: { value: number; onChange: (km: number) => void; compact?: boolean }) {
  const idx = Math.max(0, RADIUS_STEPS.findIndex((s) => s >= value));
  return (
    <div className={`radius ${compact ? 'compact' : ''}`}>
      <div className="radius-head">
        <span>Rayon de recherche</span>
        <strong>{RADIUS_STEPS[idx]} km</strong>
      </div>
      <input
        type="range"
        min={0}
        max={RADIUS_STEPS.length - 1}
        step={1}
        value={idx}
        onChange={(e) => onChange(RADIUS_STEPS[Number(e.target.value)])}
        aria-label="Rayon de recherche en kilomètres"
        style={{ ['--pct' as string]: `${(idx / (RADIUS_STEPS.length - 1)) * 100}%` }}
      />
      {!compact && (
        <div className="radius-ticks">
          {RADIUS_STEPS.map((s, i) => (
            <button key={s} className={i === idx ? 'active' : ''} onClick={() => onChange(s)} type="button">
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
