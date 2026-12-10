// Synchronizacja dziennika treningowego: telefon (PWA) i Donna (CLI).
// KV na planie Free ma 1000 zapisów i 1000 list dziennie, więc zamiast klucza na wpis
// jest jeden klucz na miesiąc ("m:RRRR-MM", mapa id -> wpis) i "indeks" (miesiąc -> ostatni
// zapis). POST to 1 odczyt indeksu, odczyt i zapis każdego dotkniętego miesiąca, zapis indeksu.

const LIMIT_BODY = 256 * 1024;
const MAX_WPISOW = 500;
const TYPY = ['posilek', 'trening', 'waga'];

const tekst = (v, max = 200) => typeof v === 'string' && v.length > 0 && v.length <= max;
const liczba = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
// aplikacja trzyma wartości z pól formularza jako tekst ("72.5"), więc liczba w tekście też przechodzi
const naLiczbe = (v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v);

function rownyStalyCzas(a, b) {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let roznica = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) roznica |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return roznica === 0;
}

function poprawnaData(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function opcjonalna(w, pole, min, max) {
  if (w[pole] === undefined || w[pole] === null) return true;
  w[pole] = naLiczbe(w[pole]);
  return liczba(w[pole], min, max);
}

// Zwraca oczyszczony wpis albo tekst błędu. Nieznane pola odpadają, żeby KV nie puchło.
export function waliduj(w, teraz) {
  if (!w || typeof w !== 'object' || Array.isArray(w)) return 'wpis nie jest obiektem';
  if (!tekst(w.id, 64) || !/^[A-Za-z0-9-]+$/.test(w.id)) return 'zle id';
  if (!TYPY.includes(w.typ)) return 'zly typ';
  if (!poprawnaData(w.data)) return 'zla data';
  if (!liczba(w.zmieniono, 0, teraz + 24 * 3600 * 1000)) return 'zle zmieniono';
  const baza = { id: w.id, typ: w.typ, data: w.data, zmieniono: w.zmieniono };
  if (w.usuniety === true) return { ...baza, usuniety: true };

  if (w.typ === 'posilek') {
    const p = { ...baza, nazwa: w.nazwa, kcal: naLiczbe(w.kcal), bialko: naLiczbe(w.bialko), zrodlo: w.zrodlo };
    for (const k of ['tluszcz', 'wegle', 'g']) if (w[k] !== undefined && w[k] !== null) p[k] = w[k];
    if (!tekst(p.nazwa)) return 'zla nazwa';
    if (!liczba(p.kcal, 0, 20000) || !liczba(p.bialko, 0, 2000)) return 'zle kcal albo bialko';
    if (!opcjonalna(p, 'tluszcz', 0, 2000) || !opcjonalna(p, 'wegle', 0, 5000) || !opcjonalna(p, 'g', 0, 10000)) return 'zle makro';
    if (!['donna', 'telefon'].includes(p.zrodlo)) return 'zle zrodlo';
    return p;
  }
  if (w.typ === 'waga') {
    const kg = naLiczbe(w.kg);
    return liczba(kg, 20, 400) ? { ...baza, kg } : 'zla waga';
  }
  // trening
  const t = { ...baza, cwiczenia: [] };
  if (w.nazwa !== undefined) {
    if (!tekst(w.nazwa)) return 'zla nazwa treningu';
    t.nazwa = w.nazwa;
  }
  if (!Array.isArray(w.cwiczenia) || w.cwiczenia.length > 40) return 'zle cwiczenia';
  for (const c of w.cwiczenia) {
    if (!c || !tekst(c.nazwa) || !Array.isArray(c.serie) || c.serie.length > 30) return 'zle cwiczenie';
    const serie = [];
    for (const s of c.serie) {
      const kg = naLiczbe(s?.kg), powt = naLiczbe(s?.powt);
      if (!liczba(kg, 0, 1000) || !liczba(powt, 0, 1000)) return 'zla seria';
      serie.push({ kg, powt });
    }
    t.cwiczenia.push({ nazwa: c.nazwa, serie });
  }
  if (w.bieg !== undefined && w.bieg !== null) {
    const km = naLiczbe(w.bieg?.km), min = naLiczbe(w.bieg?.min);
    if (!liczba(km, 0, 500) || !liczba(min, 0, 2000)) return 'zly bieg';
    t.bieg = { km, min };
  }
  return t;
}

function naglowkiCors(env, origin) {
  const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (origin) {
    h['Access-Control-Allow-Origin'] = env.ALLOWED_ORIGIN;
    h['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}

async function wczytajJson(env, klucz, domyslnie) {
  return (await env.DANE.get(klucz, 'json')) || domyslnie;
}

// KV jest spójne ostatecznie (do ~60 s między lokalizacjami), więc "teraz" cofamy o margines:
// następna synchronizacja dostanie część wpisów drugi raz, ale żaden nie przepadnie.
// Duplikat jest nieszkodliwy, bo klient robi upsert po id.
async function pobierz(env, od) {
  const teraz = Date.now() - Number(env.MARGINES_MS ?? 60000);
  const indeks = await wczytajJson(env, 'indeks', {});
  const wpisy = [];
  for (const [miesiac, ostatni] of Object.entries(indeks)) {
    if (ostatni <= od) continue;
    const mapa = await wczytajJson(env, 'm:' + miesiac, {});
    for (const w of Object.values(mapa)) if (w.odebrano > od) wpisy.push(w);
  }
  wpisy.sort((a, b) => a.odebrano - b.odebrano);
  return { wpisy, teraz };
}

async function zapiszWpisy(env, nowe) {
  // "odebrano" to czas serwera: GET ?od= filtruje po nim, a nie po zegarze telefonu,
  // więc wpis z opóźnionym zegarem nie przepadnie przy synchronizacji przyrostowej
  const odebrano = Date.now();
  const miesiace = {};
  for (const w of nowe) (miesiace[w.data.slice(0, 7)] ??= []).push(w);
  const indeks = await wczytajJson(env, 'indeks', {});
  let zapisane = 0;
  for (const [miesiac, lista] of Object.entries(miesiace)) {
    const mapa = await wczytajJson(env, 'm:' + miesiac, {});
    let zmiana = false;
    for (const w of lista) {
      const stary = mapa[w.id];
      if (stary && stary.zmieniono >= w.zmieniono) continue; // last-write-wins, remis wygrywa zapisany
      mapa[w.id] = { ...w, odebrano };
      zmiana = true;
      zapisane++;
    }
    if (zmiana) {
      await env.DANE.put('m:' + miesiac, JSON.stringify(mapa));
      // KV nie ma transakcji: równoległy POST może nadpisać ten miesiąc (patrz README, "Znane ryzyko");
      // max chroni przynajmniej przed cofnięciem czasu miesiąca w indeksie
      indeks[miesiac] = Math.max(Number(indeks[miesiac]) || 0, odebrano);
    }
  }
  if (zapisane) await env.DANE.put('indeks', JSON.stringify(indeks));
  return zapisane;
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin');
    // przeglądarka z obcej strony nie dostaje nic; curl i CLI nie wysyłają Origin
    if (origin && origin !== env.ALLOWED_ORIGIN) return new Response(null, { status: 403, headers: { Vary: 'Origin' } });
    const h = naglowkiCors(env, origin);
    const odp = (status, dane) => new Response(JSON.stringify(dane), { status, headers: h });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });

    const auth = req.headers.get('Authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!env.TOKEN || !rownyStalyCzas(token, env.TOKEN)) return odp(401, { blad: 'brak autoryzacji' });

    const url = new URL(req.url);
    if (url.pathname !== '/wpisy') return odp(404, { blad: 'nie ma' });

    if (req.method === 'GET') {
      const od = Number(url.searchParams.get('od') || 0);
      if (!Number.isFinite(od) || od < 0) return odp(400, { blad: 'zle od' });
      return odp(200, await pobierz(env, od));
    }
    if (req.method !== 'POST') return odp(405, { blad: 'metoda' });

    if (Number(req.headers.get('Content-Length') || 0) > LIMIT_BODY) return odp(413, { blad: 'za duze' });
    const surowe = await req.arrayBuffer();
    if (surowe.byteLength > LIMIT_BODY) return odp(413, { blad: 'za duze' });
    let body;
    try {
      body = JSON.parse(new TextDecoder().decode(surowe));
    } catch {
      return odp(400, { blad: 'zly JSON' });
    }
    if (!body || !Array.isArray(body.wpisy) || body.wpisy.length > MAX_WPISOW) return odp(400, { blad: 'oczekuje {wpisy:[...]}' });
    const teraz = Date.now();
    const czyste = [];
    for (const [i, w] of body.wpisy.entries()) {
      const c = waliduj(w, teraz);
      if (typeof c === 'string') return odp(400, { blad: `wpis ${i}: ${c}` });
      czyste.push(c);
    }
    return odp(200, { ok: true, zapisane: await zapiszWpisy(env, czyste) });
  },
};
