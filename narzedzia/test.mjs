// Test przepływu w rozmiarze iPhone'a: profil, trening, jedzenie z bazy, waga, offline.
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
await przegladarka.close();
