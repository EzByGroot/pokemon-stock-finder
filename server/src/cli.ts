import { openDb } from './db/index.js';
import { seedCatalog } from './catalog/seed.js';
import { loadDemo, clearDemo } from './demo/seed.js';
import { ensureCoverage } from './stores/service.js';
import { exportStatic } from './export-static.js';
import { exportStores } from './export-stores.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [cmd, ...args] = process.argv.slice(2);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

if (cmd === 'export:stores') {
  await exportStores(args[0] ?? path.join(root, 'web', 'public'));
  process.exit(0);
}

if (cmd === 'export:static') {
  await exportStatic(args[0] ?? path.join(root, 'data', 'links.json'), args[1] ?? path.join(root, 'web', 'public', 'stock.json'));
  process.exit(0);
}

const db = openDb();
seedCatalog(db);

if (cmd === 'demo:load') {
  const [lat, lon] = args.map(Number);
  const r = loadDemo(db, Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : undefined);
  console.log(`Démo chargée : ${r.stores} magasins fictifs, ${r.products} produits. (données FICTIVES, badge DÉMO)`);
} else if (cmd === 'demo:clear') {
  clearDemo(db);
  console.log('Données de démonstration supprimées.');
} else if (cmd === 'sync:stores') {
  const [lat, lon, radius] = args.map(Number);
  if (![lat, lon].every(Number.isFinite)) {
    console.log('Usage : npm run sync:stores -- <lat> <lon> [rayon_km]');
    process.exit(1);
  }
  const r = await ensureCoverage(db, lat, lon, Number.isFinite(radius) ? radius : 50);
  console.log(r);
} else {
  console.log('Commandes : export:stores [dossier] | export:static [links.json] [stock.json] | demo:load [lat lon] | demo:clear | sync:stores <lat> <lon> [rayon]');
}
db.close();
