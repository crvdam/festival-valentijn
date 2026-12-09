// Gastenboek: berichten ophalen, plakken en (met wachtwoord) weghalen.
// Elk bericht is één blob in Netlify Blobs, zodat twee gasten die tegelijk plakken elkaar niet overschrijven.
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { getStore } from '@netlify/blobs';

const MAX_NAAM = 40, MAX_BERICHT = 240, MAX_BRIEFJES = 500;
const ID = /^\d{13}-[0-9a-f-]{36}$/;

const opslag = () => getStore({ name: 'gastenboek', consistency: 'strong' });
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const fout = (tekst, status) => json({ fout: tekst }, status);

// Onzichtbare tekens eruit, witruimte opschonen
const schoon = (v) => (typeof v === 'string' ? v : '')
  .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
  .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*\n\s*/g, '\n').trim();

async function ophalen() {
  const store = opslag();
  const { blobs } = await store.list();
  const berichten = await Promise.all(blobs.map(async ({ key }) => {
    const b = await store.get(key, { type: 'json' });
    return b && { id: key, ...b };
  }));
  return json(berichten.filter(Boolean).sort((a, b) => (a.id < b.id ? -1 : 1)));
}

async function plakken(req) {
  // Alleen vanaf de eigen site
  const herkomst = req.headers.get('origin');
  if (herkomst) {
    let host = '';
    try { host = new URL(herkomst).host; } catch {}
    if (host !== new URL(req.url).host && host !== req.headers.get('host')) return fout('Niet toegestaan.', 403);
  }

  const tekst = await req.text();
  if (tekst.length > 4000) return fout('Je bericht is te lang.', 413);
  let data;
  try { data = JSON.parse(tekst); } catch { return fout('Ongeldig bericht.', 400); }

  // Voor mensen onzichtbaar veld; alleen spambots vullen het in. Doe alsof het gelukt is.
  if (data?.website) return json({ ok: true }, 201);

  const name = schoon(data?.name), msg = schoon(data?.msg);
  if (!name || !msg) return fout('Vul je naam en een bericht in.', 400);
  if ([...name].length > MAX_NAAM || [...msg].length > MAX_BERICHT) return fout('Je naam of bericht is te lang.', 400);

  const store = opslag();
  if ((await store.list()).blobs.length >= MAX_BRIEFJES) return fout('Het prikbord is vol!', 409);

  const bericht = { name, msg };
  if (/^#[0-9a-f]{6}$/i.test(data.color)) bericht.color = data.color;
  const id = `${Date.now()}-${randomUUID()}`;
  await store.setJSON(id, bericht);
  return json({ id, ...bericht }, 201);
}

async function weghalen(req) {
  const geheim = process.env.GASTENBOEK_WACHTWOORD;
  if (!geheim) return fout('Er is nog geen beheerwachtwoord ingesteld in Netlify.', 503);
  let gegeven = '';
  try { gegeven = decodeURIComponent(req.headers.get('x-beheer') || ''); } catch {}
  const hash = (v) => createHash('sha256').update(v).digest();
  if (!timingSafeEqual(hash(gegeven), hash(geheim))) return fout('Het wachtwoord klopt niet.', 401);

  const id = new URL(req.url).searchParams.get('id') || '';
  if (!ID.test(id)) return fout('Onbekend briefje.', 400);
  await opslag().delete(id);
  return json({ ok: true });
}

export default async (req) => {
  try {
    if (req.method === 'GET') return await ophalen();
    if (req.method === 'POST') return await plakken(req);
    if (req.method === 'DELETE') return await weghalen(req);
    return fout('Niet toegestaan.', 405);
  } catch (e) {
    console.error(e);
    return fout('Er ging iets mis. Probeer het zo nog eens.', 500);
  }
};

export const config = {
  path: '/api/gastenboek',
  // hooguit 60 verzoeken per minuut per bezoeker: remt spam en het raden van het wachtwoord
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
