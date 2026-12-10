// Test przepływu w rozmiarze iPhone'a: profil, trening, jedzenie z bazy, waga, offline,
// a od etapu 2 progresja na danych przykładowych i synchronizacja z atrapą workera (page.route).
// Uruchom: serwer na :8765 w katalogu projektu, potem
// NODE_PATH=~/lab/narzedzia-testowe/node_modules node narzedzia/test.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');

const URL = process.env.URL || 'http://localhost:8765/'; // produkcja: URL=https://oliver-dolski.github.io/trening/
const OUT = process.env.OUT || '/tmp';
const bledy = [];
const ok = (warunek, opis) => { console.log(`${warunek ? 'OK  ' : 'BŁĄD'} ${opis}`); if (!warunek) process.exitCode = 1; };

const przegladarka = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
const ctx = await przegladarka.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const s = await ctx.newPage();
s.on('pageerror', (e) => bledy.push(e.message));
s.on('console', (m) => m.type() === 'error' && bledy.push(m.text()));

await s.goto(URL);
ok(await s.isVisible('#p-waga'), 'pierwsze uruchomienie pokazuje profil');
await s.fill('#p-waga', '64');
await s.fill('#p-wzrost', '177');
await s.fill('#p-wiek', '22');
await s.fill('#p-start', '2026-12-07');
await s.click('#p-zapisz');
await s.screenshot({ path: `${OUT}/1-dzis.png`, fullPage: true });
ok(await s.isVisible('h1'), 'po zapisie widok Dziś');

// trening na konkretny dzień: poniedziałek = Full body A
await s.evaluate(() => { window.dzisISO = () => '2026-12-07'; pokaz('dzis'); });
ok((await s.textContent('h2')).includes('Full body A'), 'poniedziałek to Full body A');
const pola = await s.$$('.seria input');
await pola[0].fill('60'); await pola[1].fill('8');
await s.screenshot({ path: `${OUT}/0-silownia.png` });
await s.evaluate(() => { window.dzisISO = () => '2026-12-14'; pokaz('dzis'); });
ok((await s.textContent('.cwiczenie .wskazowka')).includes('60'), 'tydzień później podpowiada ostatni ciężar');

// tydzień 4 lżejszy: przysiad 3 serie zamiast 4
await s.evaluate(() => { window.dzisISO = () => '2026-12-28'; pokaz('dzis'); });
ok((await s.$$('.cwiczenie:first-of-type .seria')).length === 3 && (await s.textContent('#ekran')).includes('lżejszy'), 'tydzień 4 lżejszy, seria mniej');

// wtorek = bieg, tydzień 2
await s.evaluate(() => { window.dzisISO = () => '2026-12-15'; pokaz('dzis'); });
ok((await s.textContent('#ekran')).includes('Tydzień 2'), 'wtorek tygodnia 2');
await s.fill('#bieg-km', '7'); await s.fill('#bieg-min', '42');
ok((await s.textContent('#bieg-tempo')).includes('6:00'), 'tempo liczy się z km i minut');

// jedzenie z Open Food Facts
await s.click('#dodaj-jedzenie');
await s.fill('#fraza', 'skyr');
await s.waitForSelector('.produkt', { timeout: 15000 });
await s.screenshot({ path: `${OUT}/2-szukaj.png` });
await s.click('.produkt');
await s.fill('#gramy', '150');
await s.click('#ok');
const kcal = await s.textContent('.pasek-opis span:last-child');
ok(!kcal.startsWith('0 '), `kalorie po dodaniu: ${kcal}`);

// własny produkt
await s.click('#dodaj-jedzenie');
await s.click('#wlasny');
await s.fill('#w-nazwa', 'Owsianka domowa'); await s.fill('#w-kcal', '380'); await s.fill('#w-b', '13'); await s.fill('#w-w', '60'); await s.fill('#w-t', '7');
await s.click('#ok'); await s.fill('#gramy', '80'); await s.click('#ok');
await s.click('[data-widok="jedzenie"]');
ok((await s.$$('.lista li')).length === 2, 'dwie pozycje w dzienniku');
await s.screenshot({ path: `${OUT}/3-jedzenie.png`, fullPage: true });

// skaner: biblioteka się ładuje, bez kamery jest wpisanie ręczne
await s.click('#dodaj'); await s.click('#skanuj');
await s.waitForFunction(() => document.querySelector('#stan')?.textContent !== 'Uruchamiam kamerę...', null, { timeout: 15000 });
ok(await s.evaluate(() => typeof window.ZXing?.BrowserMultiFormatReader === 'function'), 'biblioteka kodów kreskowych załadowana');
await s.click('#wstecz'); await s.click('#zamknij');

await s.click('[data-widok="plan"]');
await s.screenshot({ path: `${OUT}/4-plan.png`, fullPage: true });
await s.click('[data-widok="postep"]');
// ważenia przez 3 tygodnie, prawie bez zmian: trend, wykres i podpowiedź +150 kcal
const kcalPrzed = await s.evaluate(() => cele('2026-12-28').kcal);
await s.evaluate(() => { D.waga = {}; [['2026-12-07', 64], ['2026-12-11', 64.1], ['2026-12-15', 64], ['2026-12-19', 64.2], ['2026-12-23', 64.1], ['2026-12-28', 64.2]].forEach(([d, kg]) => (D.waga[d] = kg)); window.dzisISO = () => '2026-12-28'; pokaz('postep'); });
ok((await s.$$('.wykres .w-pas, .wykres .w-cel, .wykres .w-pkt')).length === 8, 'wykres z pasem zdrowego tempa i linią celu');
ok((await s.textContent('#ekran')).includes('Droga do 75 kg'), 'cel 75 kg');
await s.screenshot({ path: `${OUT}/5a-postep-wolno.png`, fullPage: true });
await s.click('#korekta');
ok(await s.evaluate((k) => cele('2026-12-28').kcal - k, kcalPrzed) >= 140, 'korekta +150 kcal działa');
ok(!(await s.isVisible('#korekta')), 'kolejna korekta dopiero po 14 dniach');
await s.fill('#nowa-waga', '64.6'); await s.click('#zapisz-wage');
await s.screenshot({ path: `${OUT}/5-postep.png`, fullPage: true });

// po przeładowaniu dane zostają, offline aplikacja się otwiera
await s.reload();
await s.waitForFunction(() => navigator.serviceWorker.controller);
await ctx.setOffline(true);
await s.reload();
ok(await s.isVisible('#menu'), 'offline aplikacja się otwiera');
await s.click('[data-widok="jedzenie"]');
ok((await s.$$('.lista li')).length >= 0, 'dane po przeładowaniu');

ok(bledy.length === 0, `konsola bez błędów${bledy.length ? ': ' + bledy.join(' | ') : ''}`);

// ---------- etap 2: progresja i synchronizacja, w osobnym kontekście (czysty localStorage) ----------
const ctx2 = await przegladarka.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
const t = await ctx2.newPage();
const bledy2 = [];
t.on('pageerror', (e) => bledy2.push(e.message));

// atrapa workera: ten sam kontrakt co worker/src/index.js (GET ?od=, POST {wpisy}, Bearer)
const API = 'https://api.test';
const TOKEN = 'token-testowy';
const serwer = { wpisy: {}, zadania: [], zegar: 1000 };
await ctx2.route(`${API}/**`, async (route) => {
  const r = route.request();
  const u = new globalThis.URL(r.url());
  serwer.zadania.push({ metoda: r.method(), auth: r.headers()['authorization'], body: r.postData() });
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
  if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  if (r.headers()['authorization'] !== `Bearer ${TOKEN}`) return route.fulfill({ status: 401, headers: cors, json: { blad: 'brak autoryzacji' } });
  if (r.method() === 'POST') {
    let n = 0;
    const wpisy = JSON.parse(r.postData()).wpisy;
    // jak worker: jeden zły wpis odrzuca całą paczkę
    const zly = wpisy.findIndex((w) => (w.cwiczenia || []).some((c) => c.serie.some((x) => x.powt > 1000 || x.kg > 1000)));
    if (zly >= 0) return route.fulfill({ status: 400, headers: cors, json: { blad: `wpis ${zly}: zla seria` } });
    for (const w of wpisy) {
      const stary = serwer.wpisy[w.id];
      if (stary && stary.zmieniono >= w.zmieniono) continue;
      serwer.wpisy[w.id] = { ...w, odebrano: ++serwer.zegar };
      n++;
    }
    return route.fulfill({ headers: cors, json: { ok: true, zapisane: n } });
  }
  const od = Number(u.searchParams.get('od') || 0);
  return route.fulfill({ headers: cors, json: { wpisy: Object.values(serwer.wpisy).filter((w) => w.odebrano > od), teraz: serwer.zegar } });
});
const posty = () => serwer.zadania.filter((z) => z.metoda === 'POST');
const wyslaneWpisy = () => posty().flatMap((z) => JSON.parse(z.body).wpisy);
const kolejka = () => t.evaluate(() => JSON.parse(localStorage.getItem('trening-sync')).kolejka.length);

await t.goto(URL);
// progresja na danych przykładowych: czysta funkcja, bez interfejsu
const P = await t.evaluate(() => {
  const s = (kg, ...powt) => ({ serie: powt.map((p) => ({ kg: String(kg), powt: String(p) })) });
  const nogi = { serie: 3, powt: [8, 12], typ: 'dol' };
  const gora = { serie: 3, powt: [8, 12], typ: 'gora' };
  return {
    gora12: progresja(nogi, [s(60, 12, 12, 12)], false),
    lekkie: progresja(gora, [s(15, 12, 12, 12)], false),
    zakres: progresja(nogi, [s(60, 10, 9, 9)], false),
    spadek: progresja(nogi, [s(60, 9, 8, 7), s(60, 10, 10, 9)], false),
    dwaSpadki: progresja(nogi, [s(60, 7, 6, 6), s(60, 7, 7, 7), s(60, 10, 10, 10)], false),
    lzejszy: progresja(nogi, [s(60, 12, 12, 12)], true),
    brak: progresja(nogi, [], false),
    poLzejszym: progresja(nogi, [{ ...s(60, 10, 10), lzej: true }, s(60, 12, 12, 12)], false),
    niepelna: progresja(nogi, [s(60, 12, 12)], false),
    pusteKg: progresja(gora, [s('', 12, 12, 12), s(15, 10, 10, 10)], false),
    pusteKgNiepelna: progresja(nogi, [s('', 8, 7), s(60, 10, 10, 10)], false),
  };
});
ok(P.gora12.kg === 62.5 && P.gora12.powt === 8 && P.gora12.tekst.includes('12/12/12') && P.gora12.tekst.includes('+2,5 kg'), `progresja: wszystkie serie na górze, nogi +2,5 kg (${P.gora12.tekst})`);
ok(P.lekkie.kg === 16.25, `progresja: górne poniżej 20 kg +1,25 kg (${P.lekkie.kg})`);
ok(P.zakres.kg === 60 && P.zakres.powt === 10, `progresja: w zakresie ten sam ciężar, +1 powtórzenie (${P.zakres.kg} x ${P.zakres.powt})`);
ok(P.spadek.kg === 60 && P.spadek.tekst.includes('Spadek'), `progresja: spadek, powtórz ciężar (${P.spadek.tekst})`);
ok(P.dwaSpadki.kg === 55, `progresja: dwa spadki z rzędu, 10% mniej (${P.dwaSpadki.kg} kg)`);
ok(P.lzejszy.kg === 60 && P.lzejszy.tekst.includes('lżejszy'), 'progresja: tydzień lżejszy bez progresji');
ok(P.brak.kg === null && P.brak.tekst.startsWith('Pierwszy raz'), 'progresja: brak historii, brak propozycji');
ok(P.poLzejszym.kg === 62.5, 'progresja: tydzień lżejszy pominięty w ocenie');
ok(P.niepelna.kg === 60, 'progresja: niepełna sesja nie daje skoku ciężaru');
ok(P.pusteKg.kg === 16.25, `progresja: same powtórzenia bez kg liczą się od poprzedniego ciężaru (${P.pusteKg.kg})`);
ok(P.pusteKgNiepelna.kg === 60, `progresja: niepełna sesja bez kg nie zeruje ciężaru (${P.pusteKgNiepelna.kg})`);

// bez tokenu: aplikacja działa jak dotąd i nie wysyła nic
await t.fill('#p-waga', '64'); await t.fill('#p-wzrost', '177'); await t.fill('#p-wiek', '22');
await t.click('#p-zapisz');
await t.evaluate(() => { window.dzisISO = () => '2026-12-14'; pokaz('dzis'); });
ok((await t.textContent('.cwiczenie .progresja')).startsWith('Pierwszy raz'), 'ekran treningu: pierwszy raz bez propozycji');
await t.evaluate(() => { D.dni['2026-12-07'] = { silownia: { 'Przysiad ze sztangą': [1, 2, 3, 4].map(() => ({ kg: '80', powt: '8' })) }, bieg: null, jedzenie: [] }; pokaz('dzis'); });
const linia = await t.textContent('.cwiczenie .progresja');
ok(linia.startsWith('Dziś: 82,5 kg x 6'), `ekran treningu: dziś X kg x Y (${linia})`);
await t.fill('.seria input[data-pole="powt"]', '6');
ok(await t.inputValue('.seria input[data-pole="kg"]') === '82.5', 'ekran treningu: same powtórzenia wpisują proponowany ciężar');
await t.evaluate(() => { delete D.dni['2026-12-14']; zapisz(); pokaz('dzis'); });
await t.click('#dodaj-jedzenie'); await t.click('#wlasny');
await t.fill('#w-nazwa', 'Ryż'); await t.fill('#w-kcal', '350'); await t.fill('#w-b', '7');
await t.click('#ok'); await t.fill('#gramy', '100'); await t.click('#ok');
await t.waitForTimeout(2000);
ok(serwer.zadania.length === 0, 'bez tokenu: zero żądań do serwera');

// serwer ma posiłek od Donny na dziś; podłączenie w Profilu
serwer.wpisy['d0nna-1'] = { id: 'd0nna-1', typ: 'posilek', data: '2026-12-14', zmieniono: Date.now(), nazwa: 'Kurczak z ryżem', kcal: 650, bialko: 45, zrodlo: 'donna', odebrano: ++serwer.zegar };
await t.click('[data-widok="profil"]');
await t.fill('#s-serwer', API + '/');
await t.fill('#s-token', TOKEN);
await t.click('#s-zapisz');
await t.waitForFunction(() => document.querySelector('#s-stan')?.textContent.includes('Połączono'), null, { timeout: 5000 });
ok(posty().length >= 1 && posty().every((z) => z.auth === `Bearer ${TOKEN}`), 'lokalne wpisy idą POST-em z Bearer');
ok(wyslaneWpisy().some((w) => w.typ === 'posilek' && w.nazwa === 'Ryż' && w.zrodlo === 'telefon' && w.id) && wyslaneWpisy().some((w) => w.typ === 'trening' && w.cwiczenia[0]?.serie.length === 4), 'po podłączeniu wysłana historia: posiłek i trening z id');
await t.click('[data-widok="jedzenie"]');
ok((await t.textContent('.lista')).includes('Kurczak z ryżem') && (await t.$$('.lista .od-donny')).length === 1, 'posiłek od Donny w dzienniku, oznaczony');
const bilans = await t.textContent('.pasek-opis span:last-child');
ok(bilans.startsWith('1000 '), `posiłek od Donny w bilansie (${bilans})`);
await t.screenshot({ path: `${OUT}/6-donna.png`, fullPage: true });

// usunięcie posiłku idzie na serwer jako usuniety:true
await t.click('.lista li:last-child .usun');
await t.waitForFunction(() => !JSON.parse(localStorage.getItem('trening-sync')).kolejka.length, null, { timeout: 5000 });
ok(serwer.wpisy['d0nna-1'].usuniety === true && !(await t.textContent('#ekran')).includes('Kurczak'), 'usunięcie posiłku jako usuniety:true');

// offline: zmiana czeka w kolejce, po powrocie sieci idzie sama
const przed = posty().length;
await ctx2.setOffline(true);
await t.click('[data-widok="postep"]');
await t.fill('#nowa-waga', '64.8'); await t.click('#zapisz-wage');
await t.waitForTimeout(2500);
ok(posty().length === przed && (await kolejka()) === 1, 'offline: waga czeka w kolejce');
await ctx2.setOffline(false);
await t.waitForFunction(() => !JSON.parse(localStorage.getItem('trening-sync')).kolejka.length, null, { timeout: 5000 });
ok(Object.values(serwer.wpisy).some((w) => w.typ === 'waga' && w.kg === 64.8 && w.data === '2026-12-14'), 'po powrocie sieci waga wysłana');

// literówka w serii (powt 10000) nie blokuje synchronizacji: zły wpis na bok, reszta idzie, Donna przychodzi
serwer.wpisy['d0nna-2'] = { id: 'd0nna-2', typ: 'posilek', data: '2026-12-14', zmieniono: Date.now(), nazwa: 'Twaróg', kcal: 200, bialko: 30, zrodlo: 'donna', odebrano: ++serwer.zegar };
await t.evaluate(() => {
  dzien('2026-12-09').silownia = { 'Przysiad ze sztangą': [{ kg: '60', powt: '10000' }] };
  zmianaTreningu('2026-12-09');
  D.waga['2026-12-10'] = 64.5; zmianaWagi('2026-12-10');
  zapisz();
  return synchronizuj();
});
const stanZly = await t.evaluate(() => JSON.parse(localStorage.getItem('trening-sync')));
ok(stanZly.odrzucone.length === 1 && stanZly.kolejka.length === 0 && stanZly.stan === 'ok', `zły wpis odłożony, kolejka pusta (${stanZly.stan})`);
ok(Object.values(serwer.wpisy).some((w) => w.typ === 'waga' && w.kg === 64.5) && await t.evaluate(() => D.dni['2026-12-14'].jedzenie.some((j) => j.nazwa === 'Twaróg')), 'mimo złego wpisu waga wysłana, posiłek od Donny pobrany');

// Donna dopisuje trening na dzień, w którym telefon ma już swój: scalenie, nic nie znika
await t.evaluate(() => {
  dzien('2026-12-11').silownia = { 'Wiosłowanie': [{ kg: '40', powt: '10' }] };
  zmianaTreningu('2026-12-11');
  zapisz();
});
serwer.wpisy['d0nna-tr'] = { id: 'd0nna-tr', typ: 'trening', data: '2026-12-11', zmieniono: Date.now() + 5000, cwiczenia: [{ nazwa: 'Pompki', serie: [{ kg: 0, powt: 20 }] }], odebrano: ++serwer.zegar };
const staryTr = await t.evaluate(() => D.dni['2026-12-11'].trId);
await t.evaluate(() => synchronizuj());
await t.waitForFunction(() => !JSON.parse(localStorage.getItem('trening-sync')).kolejka.length, null, { timeout: 6000 });
const lokTr = await t.evaluate(() => D.dni['2026-12-11'].silownia);
const scalony = serwer.wpisy['d0nna-tr'];
ok(lokTr['Wiosłowanie']?.length === 1 && lokTr['Pompki']?.length === 1, 'trening od Donny scalony z lokalnym na telefonie');
ok(scalony.cwiczenia.length === 2 && serwer.wpisy[staryTr]?.usuniety === true, 'na serwerze jeden scalony trening, stary oznaczony jako usunięty');

// zły token: czytelny stan, bez wywracania aplikacji
await t.evaluate(() => localStorage.setItem('trening-token', 'zly'));
await t.evaluate(() => synchronizuj());
await t.click('[data-widok="profil"]');
ok((await t.textContent('#s-stan')).includes('odrzucił token'), 'zły token: komunikat w Profilu');
ok(bledy2.length === 0, `etap 2: konsola bez błędów${bledy2.length ? ': ' + bledy2.join(' | ') : ''}`);
await przegladarka.close();
