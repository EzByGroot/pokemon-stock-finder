import { useEffect, useRef, useState, type ReactNode } from 'react';

export type SheetSnap = 'peek' | 'half' | 'full';

function useViewportHeight() {
  const [h, setH] = useState(() => window.visualViewport?.height ?? window.innerHeight);
  useEffect(() => {
    const f = () => setH(window.visualViewport?.height ?? window.innerHeight);
    window.addEventListener('resize', f);
    window.visualViewport?.addEventListener('resize', f);
    return () => {
      window.removeEventListener('resize', f);
      window.visualViewport?.removeEventListener('resize', f);
    };
  }, []);
  return h;
}

/**
 * Panneau coulissant façon application de cartographie :
 * on le tire vers le haut ou le bas, ou on touche la poignée pour changer de hauteur.
 */
export function BottomSheet({ snap, onSnap, header, children, fab }: { snap: SheetSnap; onSnap: (s: SheetSnap) => void; header: ReactNode; children: ReactNode; fab?: ReactNode }) {
  const vh = useViewportHeight();
  const heights: Record<SheetSnap, number> = { peek: 118, half: Math.round(vh * 0.48), full: Math.round(vh * 0.82) };
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ y: number; h: number; moved: boolean } | null>(null);
  const height = drag ?? heights[snap];

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, a, input, select')) return;
    start.current = { y: e.clientY, h: height, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!start.current) return;
    const dy = start.current.y - e.clientY;
    if (Math.abs(dy) > 6) start.current.moved = true;
    if (start.current.moved) setDrag(Math.max(80, Math.min(heights.full, start.current.h + dy)));
  };
  const onUp = () => {
    const s = start.current;
    start.current = null;
    if (!s) return;
    if (!s.moved) {
      onSnap(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'half');
    } else if (drag != null) {
      const nearest = (Object.keys(heights) as SheetSnap[]).reduce((a, b) => (Math.abs(heights[b] - drag) < Math.abs(heights[a] - drag) ? b : a));
      onSnap(nearest);
    }
    setDrag(null);
  };

  return (
    <div className={`sheet ${drag != null ? 'dragging' : ''}`} style={{ height }} data-snap={snap}>
      {fab && <div className="sheet-fab">{fab}</div>}
      <div className="sheet-head" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <div className="sheet-grip" />
        {header}
      </div>
      <div className="sheet-body">{children}</div>
    </div>
  );
}
