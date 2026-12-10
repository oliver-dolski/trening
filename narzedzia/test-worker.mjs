// Test workera bez sieci i bez wranglera: handler z worker/src/index.js, KV w pamięci.
// Uruchom: node narzedzia/test-worker.mjs
import worker from '../worker/src/index.js';

export function kvWPamieci() {
  const m = new Map();
  const licz = { get: 0, put: 0 };
  return {
    m, licz,
    async get(k, typ) { licz.get++; const v = m.get(k); return v === undefined ? null : typ === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { licz.put++; m.set(k, v); },
  };
}

const ORIGIN = 'https://oliver-dolski.github.io';
const TOKEN = 'token-testowy-123';
const env = { TOKEN, ALLOWED_ORIGIN: ORIGIN, DANE: kvWPamieci(), MARGINES_MS: 0 };

function zap(metoda, sciezka, { body, token = TOKEN, origin, naglowki = {} } = {}) {
  const h = { ...naglowki };
  if (token) h.Authorization = 'Bearer ' + token;
  if (origin) h.Origin = origin;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  return worker.fetch(new Request('https://w.test' + sciezka, { method: metoda, headers: h, body: typeof body === 'string' ? body : body && JSON.stringify(body) }), env);
}

let ok = 0, zle = 0;
async function test(nazwa, fn) {
  try { await fn(); ok++; console.log('ok   ' + nazwa); }
  catch (e) { zle++; console.log('ZLE  ' + nazwa + ': ' + e.message); }
}
function rowne(a, b, co = '') { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${co} ${JSON.stringify(a)} != ${JSON.stringify(b)}`); }

const posilek = (id, zmieniono, extra = {}) => ({ id, typ: 'posilek', data: '2026-12-14', zmieniono, nazwa: 'owsianka', kcal: 450, bialko: 20, zrodlo: 'donna', ...extra });

await test('bez tokenu 401 bez szczegółów', async () => {
  const r = await zap('GET', '/wpisy', { token: null });
  rowne(r.status, 401);
  rowne(await r.json(), { blad: 'brak autoryzacji' });
});
await test('zły token 401, też przy innej długości', async () => {
  rowne((await zap('GET', '/wpisy', { token: 'token-testowy-124' })).status, 401);
  rowne((await zap('GET', '/wpisy', { token: 'x' })).status, 401);
  rowne((await zap('GET', '/wpisy', { token: TOKEN + 'x' })).status, 401);
});
await test('brak sekretu TOKEN w env: 401, nie wpuszcza pustego', async () => {
  const r = await worker.fetch(new Request('https://w.test/wpisy', { headers: { Authorization: 'Bearer ' } }), { ...env, TOKEN: undefined });
  rowne(r.status, 401);
});
await test('CORS: dobry origin dostaje nagłówki', async () => {
  const r = await zap('GET', '/wpisy', { origin: ORIGIN });
  rowne(r.status, 200);
  rowne(r.headers.get('Access-Control-Allow-Origin'), ORIGIN);
});
await test('CORS: obcy origin 403 bez nagłówków CORS', async () => {
  const r = await zap('GET', '/wpisy', { origin: 'https://zly.example' });
  rowne(r.status, 403);
  rowne(r.headers.get('Access-Control-Allow-Origin'), null);
});
await test('CORS: OPTIONS z dobrym originem 204 bez tokenu', async () => {
  const r = await zap('OPTIONS', '/wpisy', { token: null, origin: ORIGIN });
  rowne(r.status, 204);
  rowne(r.headers.get('Access-Control-Allow-Headers'), 'Authorization, Content-Type');
});
await test('CORS: OPTIONS z obcym originem 403', async () => {
  rowne((await zap('OPTIONS', '/wpisy', { token: null, origin: 'https://zly.example' })).status, 403);
});
await test('CLI bez Origin działa i nie dostaje nagłówków CORS', async () => {
  const r = await zap('GET', '/wpisy');
  rowne(r.status, 200);
  rowne(r.headers.get('Access-Control-Allow-Origin'), null);
});

let po1;
await test('POST potem GET od zwraca tylko nowsze', async () => {
  const r = await zap('POST', '/wpisy', { body: { wpisy: [posilek('a1', 1000)] } });
  rowne(await r.json(), { ok: true, zapisane: 1 });
  const g = await (await zap('GET', '/wpisy?od=0')).json();
  rowne(g.wpisy.length, 1);
  rowne(g.wpisy[0].nazwa, 'owsianka');
  po1 = g.teraz;
  await new Promise((s) => setTimeout(s, 5));
  await zap('POST', '/wpisy', { body: { wpisy: [{ id: 'w1', typ: 'waga', data: '2026-11-30', zmieniono: 1, kg: '62.5' }] } });
  const g2 = await (await zap('GET', '/wpisy?od=' + po1)).json();
  rowne(g2.wpisy.map((w) => [w.id, w.kg]), [['w1', 62.5]]);
});
await test('GET od filtruje po czasie serwera, nie po zegarze klienta', async () => {
  // w1 miał zmieniono=1, a i tak przyszedł w synchronizacji od po1
  const g = await (await zap('GET', '/wpisy?od=' + po1)).json();
  rowne(g.wpisy.length, 1);
});
await test('last-write-wins: starszy zapis nie nadpisuje nowszego', async () => {
  rowne(await (await zap('POST', '/wpisy', { body: { wpisy: [posilek('a1', 500, { kcal: 1 })] } })).json(), { ok: true, zapisane: 0 });
  rowne(await (await zap('POST', '/wpisy', { body: { wpisy: [posilek('a1', 1000, { kcal: 2 })] } })).json(), { ok: true, zapisane: 0 });
  rowne(await (await zap('POST', '/wpisy', { body: { wpisy: [posilek('a1', 2000, { kcal: 600 })] } })).json(), { ok: true, zapisane: 1 });
  const g = await (await zap('GET', '/wpisy?od=0')).json();
  rowne(g.wpisy.find((w) => w.id === 'a1').kcal, 600);
});
await test('usunięcie jako nagrobek, widoczne w GET', async () => {
  rowne(await (await zap('POST', '/wpisy', { body: { wpisy: [{ id: 'a1', typ: 'posilek', data: '2026-12-14', zmieniono: 3000, usuniety: true }] } })).json(), { ok: true, zapisane: 1 });
  const a1 = (await (await zap('GET', '/wpisy?od=0')).json()).wpisy.find((w) => w.id === 'a1');
  rowne([a1.usuniety, a1.nazwa], [true, undefined]);
});
await test('trening z seriami w tekście jak w aplikacji', async () => {
  const t = { id: 't1', typ: 'trening', data: '2026-12-14', zmieniono: 1, nazwa: 'Full body A', cwiczenia: [{ nazwa: 'Przysiad', serie: [{ kg: '80', powt: '8' }, { kg: 80, powt: 7 }] }] };
  rowne((await zap('POST', '/wpisy', { body: { wpisy: [t] } })).status, 200);
  const t1 = (await (await zap('GET', '/wpisy?od=0')).json()).wpisy.find((w) => w.id === 't1');
  rowne(t1.cwiczenia[0].serie, [{ kg: 80, powt: 8 }, { kg: 80, powt: 7 }]);
});
await test('teraz w GET cofnięte o margines spójności KV', async () => {
  const g = await (await worker.fetch(new Request('https://w.test/wpisy', { headers: { Authorization: 'Bearer ' + TOKEN } }), { ...env, MARGINES_MS: undefined })).json();
  if (Date.now() - g.teraz < 59000) throw new Error('brak marginesu');
});
await test('oszczędność KV: jeden klucz na miesiąc plus indeks', async () => {
  rowne([...env.DANE.m.keys()].sort(), ['indeks', 'm:2026-11', 'm:2026-12']);
});
await test('walidacja: zły typ, data, kcal, zrodlo, nieznane pola wycięte', async () => {
  const blad = async (w) => (await zap('POST', '/wpisy', { body: { wpisy: [w] } })).status;
  rowne(await blad(posilek('b', 1, { typ: 'cos' })), 400, 'typ');
  rowne(await blad(posilek('b', 1, { data: '2026-02-30' })), 400, 'data');
  rowne(await blad(posilek('b', 1, { kcal: 'duzo' })), 400, 'kcal');
  rowne(await blad(posilek('b', 1, { zrodlo: 'ktos' })), 400, 'zrodlo');
  rowne(await blad(posilek('b', Date.now() + 7 * 86400000)), 400, 'przyszlosc');
  rowne(await blad(posilek('b c', 1)), 400, 'id');
  rowne((await zap('POST', '/wpisy', { body: '{zly' })).status, 400, 'json');
  rowne((await zap('POST', '/wpisy', { body: { cos: 1 } })).status, 400, 'ksztalt');
  await zap('POST', '/wpisy', { body: { wpisy: [posilek('b2', 1, { hack: 'x'.repeat(1000) })] } });
  const b2 = (await (await zap('GET', '/wpisy?od=0')).json()).wpisy.find((w) => w.id === 'b2');
  rowne(b2.hack, undefined);
});
await test('jeden zły wpis odrzuca całą paczkę, nic nie zapisane', async () => {
  rowne((await zap('POST', '/wpisy', { body: { wpisy: [posilek('c1', 1), posilek('c2', 1, { kcal: -5 })] } })).status, 400);
  const g = await (await zap('GET', '/wpisy?od=0')).json();
  rowne(g.wpisy.some((w) => w.id === 'c1'), false);
});
await test('limit body 256 KB: 413', async () => {
  const duzy = JSON.stringify({ wpisy: [posilek('d', 1, { nazwa: 'x'.repeat(300 * 1024) })] });
  rowne((await zap('POST', '/wpisy', { body: duzy })).status, 413);
});
await test('nieznana ścieżka 404, zła metoda 405, złe od 400', async () => {
  rowne((await zap('GET', '/cos')).status, 404);
  rowne((await zap('DELETE', '/wpisy')).status, 405);
  rowne((await zap('GET', '/wpisy?od=abc')).status, 400);
});

console.log(`\n${ok}/${ok + zle} testów workera przeszło`);
process.exit(zle ? 1 : 0);
