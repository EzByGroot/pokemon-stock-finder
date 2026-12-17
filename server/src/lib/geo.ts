const R = 6371; // rayon terrestre en km

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

/** Boîte englobante d'un cercle (utilisée comme pré-filtre SQL avant le calcul exact). */
export function bboxAround(lat: number, lon: number, radiusKm: number): BBox {
  const dLat = radiusKm / 111.32;
  const dLon = radiusKm / (111.32 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  return { south: lat - dLat, north: lat + dLat, west: lon - dLon, east: lon + dLon };
}

export const TILE_DEG = 0.5;

/** Tuiles de 0,5° couvrant une boîte (clé « lat:lon » du coin sud-ouest). */
export function tilesForBBox(b: BBox): string[] {
  const tiles: string[] = [];
  const s = Math.floor(b.south / TILE_DEG);
  const n = Math.floor(b.north / TILE_DEG);
  const w = Math.floor(b.west / TILE_DEG);
  const e = Math.floor(b.east / TILE_DEG);
  for (let y = s; y <= n; y++) for (let x = w; x <= e; x++) tiles.push(`${(y * TILE_DEG).toFixed(1)}:${(x * TILE_DEG).toFixed(1)}`);
  return tiles;
}

export function tileBBox(tile: string): BBox {
  const [lat, lon] = tile.split(':').map(Number);
  return { south: lat, west: lon, north: lat + TILE_DEG, east: lon + TILE_DEG };
}

export function unionBBox(boxes: BBox[]): BBox {
  return boxes.reduce((a, b) => ({
    south: Math.min(a.south, b.south),
    west: Math.min(a.west, b.west),
    north: Math.max(a.north, b.north),
    east: Math.max(a.east, b.east),
  }));
}
