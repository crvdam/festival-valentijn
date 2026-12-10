// Gastenboek: berichten ophalen, plakken en (met wachtwoord) weghalen.
// Elk bericht is één blob in Netlify Blobs, zodat twee gasten die tegelijk plakken elkaar niet overschrijven.
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { Fout, json, leesFormulier, schoon, vangFouten } from '../lib/hulp.mjs';

const MAX_NAAM = 40, MAX_BERICHT = 240, MAX_BRIEFJES = 500;
const ID = /^\d{13}-[0-9a-f-]{36}$/;

const opslag = () => getStore({ name: 'gastenboek', consistency: 'strong' });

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
  const data = await leesFormulier(req);
  // Voor mensen onzichtbaar veld; alleen spambots vullen het in. Doe alsof het gelukt is.
  if (data.website) return json({ ok: true }, 201);

  const name = schoon(data.name), msg = schoon(data.msg);
  if (!name || !msg) throw new Fout('Vul je naam en een bericht in.');
  if ([...name].length > MAX_NAAM || [...msg].length > MAX_BERICHT) throw new Fout('Je naam of bericht is te lang.');

  const store = opslag();
  if ((await store.list()).blobs.length >= MAX_BRIEFJES) throw new Fout('Het prikbord is vol!', 409);

  const bericht = { name, msg };
  if (/^#[0-9a-f]{6}$/i.test(data.color)) bericht.color = data.color;
  const id = `${Date.now()}-${randomUUID()}`;
  await store.setJSON(id, bericht);
  return json({ id, ...bericht }, 201);
}

async function weghalen(req) {
  const geheim = process.env.GASTENBOEK_WACHTWOORD;
  if (!geheim) throw new Fout('Er is nog geen beheerwachtwoord ingesteld in Netlify.', 503);
  let gegeven = '';
  try { gegeven = decodeURIComponent(req.headers.get('x-beheer') || ''); } catch {}
  const hash = (v) => createHash('sha256').update(v).digest();
  if (!timingSafeEqual(hash(gegeven), hash(geheim))) throw new Fout('Het wachtwoord klopt niet.', 401);

  const id = new URL(req.url).searchParams.get('id') || '';
  if (!ID.test(id)) throw new Fout('Onbekend briefje.');
  await opslag().delete(id);
  return json({ ok: true });
}

export default vangFouten(async (req) => {
  if (req.method === 'GET') return ophalen();
  if (req.method === 'POST') return plakken(req);
  if (req.method === 'DELETE') return weghalen(req);
  throw new Fout('Niet toegestaan.', 405);
});

export const config = {
  path: '/api/gastenboek',
  // hooguit 60 verzoeken per minuut per bezoeker: remt spam en het raden van het wachtwoord
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
