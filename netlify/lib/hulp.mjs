// Gedeelde hulpjes voor de functies (gastenboek en aanmelden).

export class Fout extends Error {
  constructor(tekst, status = 400) { super(tekst); this.status = status; }
}

export const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

// Voert een functie uit en maakt van elke fout een net antwoord
export const vangFouten = (fn) => async (req, context) => {
  try {
    return await fn(req, context);
  } catch (e) {
    if (e instanceof Fout) return json({ fout: e.message }, e.status);
    console.error(e);
    return json({ fout: 'Er ging iets mis. Probeer het zo nog eens.' }, 500);
  }
};

// Onzichtbare tekens eruit, witruimte opschonen
export const schoon = (v) => (typeof v === 'string' ? v : '')
  .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
  .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*\n\s*/g, '\n').trim();

// Leest een verstuurd formulier; alleen vanaf de eigen site en niet groter dan max tekens
export async function leesFormulier(req, max = 4000) {
  const herkomst = req.headers.get('origin');
  if (herkomst) {
    let host = '';
    try { host = new URL(herkomst).host; } catch {}
    if (host !== new URL(req.url).host && host !== req.headers.get('host')) throw new Fout('Niet toegestaan.', 403);
  }
  const tekst = await req.text();
  if (tekst.length > max) throw new Fout('Je bericht is te lang.', 413);
  let data;
  try { data = JSON.parse(tekst); } catch {}
  if (!data || typeof data !== 'object') throw new Fout('Ongeldig bericht.');
  return data;
}
