// تحميل أسماء أماكن منطقة الإطلاق مرة واحدة في `map_places`.
//
// البيانات في `supabase/data/map_places.csv`، مستخرجة مرة واحدة من OSM
// (Overpass، استعلام واحد) — تنزيل مش وقت التشغيل. بعد التحميل، البحث في
// التطبيق بيحصل في الداتابيز، ومفيش أي طلب خارجي وقت الاستخدام.
//
// الاستخدام:
//   node scripts/import-map-places.mjs            (يمسح القديم ويحمّل من جديد)
//   SUPABASE_DB_URL=postgres://... node scripts/import-map-places.mjs
//
// الأعمدة: name,name_en,kind,lat,lon — و`search_key` بيتحسب بـ`map_norm` هنا،
// يعني نفس التوحيد اللي البحث بيستخدمه.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Client } = require('pg');

const url = process.env.SUPABASE_DB_URL;
if (!url) {
  console.error('لازم SUPABASE_DB_URL (سلسلة اتصال قاعدة البيانات، مش مفتاح anon).');
  process.exit(1);
}

const csvPath = process.env.MAP_PLACES_CSV ?? path.join('supabase', 'data', 'map_places.csv');
const raw = await readFile(csvPath, 'utf8');

// CSV بسيط بعلامات تنصيص: الحقول اللي فيها فاصلة أو علامة تنصيص متلفوفة.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') field += ch;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((entry) => entry.length >= 5 && entry.some((cell) => cell.trim()));
}

const [header, ...lines] = parseCsv(raw);
if (!header) {
  console.error('الملف فاضي.');
  process.exit(1);
}
const idx = Object.fromEntries(header.map((name, i) => [name.trim(), i]));
for (const needed of ['name', 'lat', 'lon']) {
  if (idx[needed] === undefined) {
    console.error(`العمود ${needed} مش موجود في الترويسة.`);
    process.exit(1);
  }
}

const rows = lines
  .map((line) => ({
    name: (line[idx.name] ?? '').trim(),
    name_en: idx.name_en === undefined ? '' : (line[idx.name_en] ?? '').trim(),
    kind: idx.kind === undefined ? 'other' : (line[idx.kind] ?? 'other').trim(),
    lat: Number(line[idx.lat]),
    lon: Number(line[idx.lon]),
  }))
  .filter((row) => row.name && Number.isFinite(row.lat) && Number.isFinite(row.lon));

if (rows.length === 0) {
  console.error('مفيش صفوف صالحة في الملف.');
  process.exit(1);
}

const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  await client.query('begin');
  await client.query('delete from public.map_places');
  const batch = 500;
  let done = 0;
  for (let i = 0; i < rows.length; i += batch) {
    const chunk = rows.slice(i, i + batch);
    const values = [];
    const params = [];
    chunk.forEach((row, n) => {
      const base = n * 5;
      // مفتاح البحث بيجمع العربي والإنجليزي، فاللي بيكتب «El Marg» بيلاقي «المرج».
      values.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, public.map_norm($${base + 1} || ' ' || coalesce($${base + 2}, '')))`,
      );
      params.push(row.name, row.name_en || null, row.kind || 'other', row.lat, row.lon);
    });
    await client.query(
      `insert into public.map_places (name, name_en, kind, lat, lon, search_key) values ${values.join(',')}`,
      params,
    );
    done += chunk.length;
  }
  await client.query('commit');
  console.log(JSON.stringify({ imported: done, csv: csvPath }));
} catch (error) {
  await client.query('rollback').catch(() => undefined);
  console.error(`فشل التحميل: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
