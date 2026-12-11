// Aanmeldingen voor het festival en voor acts.
// Elke aanmelding wordt eerst veilig bewaard in Netlify Blobs en daarna doorgestuurd naar Google Sheets.
// Lukt dat doorsturen niet (of is de sheet nog niet gekoppeld), dan blijft hij in de wachtrij staan
// en gaat hij bij de volgende aanmelding alsnog mee. Er raakt dus niets kwijt.
import { randomUUID } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { Fout, json, leesFormulier, schoon, vangFouten } from '../lib/hulp.mjs';

const opslag = () => getStore({ name: 'aanmeldingen', consistency: 'strong' });

// ---------- Controle van de velden ----------
const DAGEN = ['vrijdag', 'zaterdag'];
const tekst = (v, max, verplicht) => {
  const t = schoon(v);
  if (verplicht && !t) throw new Fout(verplicht);
  if ([...t].length > max) throw new Fout('Een van je antwoorden is te lang.');
  return t;
};
const keuze = (v, opties, melding) => { if (!opties.includes(v)) throw new Fout(melding); return v; };
const contact = (d) => {
  const email = tekst(d.email, 200), telefoon = tekst(d.telefoon, 30);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Fout('Vul een geldig e-mailadres in.');
  if (telefoon && (!/^[+\d\s().\/-]+$/.test(telefoon) || telefoon.replace(/\D/g, '').length < 6)) throw new Fout('Vul een geldig telefoonnummer in.');
  return { email, telefoon };
};
const dagen = (v) => DAGEN.filter((d) => Array.isArray(v) && v.includes(d));

const SOORTEN = {
  aanwezig: (d) => {
    const personen = Number(d.personen);
    if (!Number.isInteger(personen) || personen < 1 || personen > 20) throw new Fout('Vul in met hoeveel personen jullie komen (1 tot 20).');
    const op = dagen(d.dagen);
    if (!op.length) throw new Fout('Kies op welke dag je komt.');
    return {
      naam: tekst(d.naam, 120, 'Vul je naam in.'),
      ...contact(d),
      personen,
      dagen: op,
      kamperen: keuze(d.kamperen, ['ja', 'nee', 'weet nog niet'], 'Geef aan of je blijft kamperen.'),
      opmerking: tekst(d.opmerking, 600),
    };
  },
  act: (d) => ({
    naam: tekst(d.naam, 120, 'Vul je naam in.'),
    ...contact(d),
    omschrijving: tekst(d.omschrijving, 1500, 'Vertel wat je wilt doen.'),
    duur: keuze(d.duur, ['weet nog niet', '15 minuten', '30 minuten', '45 minuten', '1 uur', 'langer'], 'Kies hoe lang het duurt.'),
    dagen: dagen(d.dagen),
    nodig: tekst(d.nodig, 600),
  }),
};

// ---------- Doorsturen naar Google Sheets ----------
async function stuurDoor() {
  const { SHEETS_URL, SHEETS_GEHEIM } = process.env;
  if (!SHEETS_URL || !SHEETS_GEHEIM) return;
  try {
    const store = opslag();
    const wachtrij = (await store.list({ prefix: 'wacht/' })).blobs.slice(0, 25).map((b) => b.key);
    const items = (await Promise.all(wachtrij.map((k) => store.get(k, { type: 'json' })))).filter(Boolean);
    if (!items.length) return;
    const antwoord = await fetch(SHEETS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ geheim: SHEETS_GEHEIM, items }),
      signal: AbortSignal.timeout(20000),
    });
    const uitslag = await antwoord.json();   // Google stuurt bij problemen een webpagina in plaats van JSON
    if (!uitslag.ok) throw new Error(uitslag.fout || 'onbekende fout');
    await Promise.all(wachtrij.map((k) => store.delete(k)));
  } catch (e) {
    console.error('Doorsturen naar Google Sheets lukte niet, aanmelding blijft in de wachtrij:', e.message);
  }
}

export default vangFouten(async (req, context) => {
  if (req.method !== 'POST') throw new Fout('Niet toegestaan.', 405);
  const data = await leesFormulier(req, 8000);
  if (data.website) return json({ ok: true }, 201);   // lokveld voor spambots

  if (!Object.hasOwn(SOORTEN, data.type)) throw new Fout('Ongeldig formulier.');
  const item = { id: `${Date.now()}-${randomUUID()}`, type: data.type, ts: Date.now(), ...SOORTEN[data.type](data) };

  const store = opslag();
  await store.setJSON(`${item.type}/${item.id}`, item);   // blijvende kopie
  await store.setJSON(`wacht/${item.id}`, item);          // wachtrij voor Google Sheets

  // De gast hoeft niet op Google te wachten
  const klaar = stuurDoor();
  if (context?.waitUntil) context.waitUntil(klaar); else await klaar;
  return json({ ok: true }, 201);
});

export const config = {
  path: '/api/aanmelden',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
