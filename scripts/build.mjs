import { parseGroups } from '../server/repository.js';
import { renderTodayClass } from './learning-catalog.mjs';
import { cp, mkdir, rm, access, readFile, writeFile } from 'node:fs/promises';
const folders = ['admin', 'assignments', 'ap-cs-principles', 'comp-apps', 'games', 'makerspace', 'resources', 'sellos'];
await rm('dist', { recursive: true, force: true });
await mkdir('dist');
for (const name of ['index.html', '_routes.json', '_headers', 'publication.json', ...folders]) {
  try { await access(name); } catch { continue; }
  await cp(name, `dist/${name}`, { recursive: true });
}
const groups = parseGroups(await readFile('index.html', 'utf8'));
await writeFile('dist/resources/today-class.html', renderTodayClass(await readFile('resources/today-class.html', 'utf8'), groups));
console.log('Hub listo en dist/ · Today’s Class shares the project catalogue with PLC');

const plannerDir = 'dist/admin/room-planner';
for (const [pkg, asset] of [
  ['exceljs','dist/exceljs.min.js'],
  ['jszip','dist/jszip.min.js'],
  ['pdfjs-dist','build/pdf.min.mjs'],
  ['pdfjs-dist','build/pdf.worker.min.mjs'],
  ['lucide','dist/umd/lucide.min.js'],
  ['@fontsource-variable/manrope','files/manrope-latin-wght-normal.woff2'],
]) {
  await cp('node_modules/' + pkg + '/' + asset, plannerDir + '/' + asset.split('/').at(-1));
  await cp('node_modules/' + pkg + (pkg==='jszip'?'/LICENSE.markdown':'/LICENSE'), plannerDir + '/' + pkg.split('/').at(-1) + '-license.txt');
}
