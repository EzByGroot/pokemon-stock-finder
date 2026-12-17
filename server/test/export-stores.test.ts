import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportStores, ZONES } from '../src/export-stores.js';

const el = (id: number, lat: number, lon: number, tags: Record<string, string>) => ({ type: 'node', id, lat, lon, tags });

describe('magasins pré-calculés (GitHub Pages)', () => {
  it('découpe en carrés de 1°, saute les zones à jour et réessaie celles en échec', async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'psf-stores-'));
    const bodies: string[] = [];
    let fail = true;
    const fetchFn = (async (_url: string, init: RequestInit) => {
      const q = decodeURIComponent(String(init.body).slice(5));
      bodies.push(q);
      // Zone 41_2 (Castres, Toulouse) : un Micromania et une boutique de jeux ; les autres zones sont vides.
      if (q.includes('(43.0000,2.0000,45.0000,4.0000)')) {
        return Response.json({
          elements: [
            el(1, 43.6, 2.24, { shop: 'video_games', brand: 'Micromania', name: 'Micromania Castres', 'addr:city': 'Castres' }),
            el(2, 43.61, 2.25, { shop: 'games', name: 'Le Repaire du Joueur' }),
            el(3, 43.7, 2.9, { shop: 'bakery', name: 'Boulangerie' }), // pas pertinent : ignoré
          ],
        });
      }
      if (q.includes('(45.0000,-2.0000,47.0000,0.0000)') && fail) return new Response('busy', { status: 504 });
      return Response.json({ elements: [] });
    }) as typeof fetch;

    // Index d'un ancien découpage (zones 3° × 4°) : gardé tant que les nouvelles zones ne le couvrent pas.
    fs.mkdirSync(path.join(out, 'stores'));
    fs.writeFileSync(path.join(out, 'stores', 'index.json'), JSON.stringify({ v: 1, zones: { '44_-2': { box: [44, -2, 47, 2], at: '2026-12-17T09:00:00Z', count: 9 }, '41_2': { box: [41, 2, 44, 6], at: '2026-12-17T09:00:00Z', count: 9 } }, blocks: [] }));
    let t = Date.parse('2026-12-17T10:00:00Z');
    const now = () => t;
    const idx = await exportStores(out, { fetchFn, pauseMs: 0, now });
    // Une zone en échec ; l'ancienne zone qui la recouvre est gardée, l'autre est retirée.
    const ids = new Set(ZONES.map((z) => z.id));
    expect(Object.keys(idx.zones).filter((k) => ids.has(k)).length).toBe(ZONES.length - 1);
    expect(Object.keys(idx.zones).filter((k) => !ids.has(k))).toEqual(['44_-2']);
    expect(idx.blocks).toEqual(['43_2']);
    const rows = JSON.parse(fs.readFileSync(path.join(out, 'stores', '43_2.json'), 'utf8'));
    expect(rows.map((r: unknown[]) => r[2])).toEqual(['Micromania Castres', 'Le Repaire du Joueur']);
    expect(rows[0][1]).toBe('micromania');

    // Une heure plus tard : seule la zone en échec est redemandée (3 serveurs essayés au premier passage).
    bodies.length = 0;
    fail = false;
    t += 3600_000;
    const idx2 = await exportStores(out, { fetchFn, pauseMs: 0, now });
    expect(bodies.length).toBe(1);
    expect(bodies.length).toBe(1);
    const idx3 = await exportStores(out, { fetchFn, pauseMs: 0, now });
    expect(Object.keys(idx3.zones).sort()).toEqual(ZONES.map((z) => z.id).sort());
  });
});
