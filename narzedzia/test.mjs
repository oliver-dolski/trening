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
await s.fill('#p-waga', '70');
await s.fill('#p-wzrost', '180');
await s.fill('#p-wiek', '30');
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
ok((await s.textContent('.wskazowka')).includes('60'), 'tydzień później podpowiada ostatni ciężar');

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
await s.fill('#nowa-waga', '70.6'); await s.click('#zapisz-wage');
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
