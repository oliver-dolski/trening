// Trening: plan, dziennik, kalorie. Dane w localStorage tego telefonu; z tokenem w Profilu także na serwerze (sync.js).

const KLUCZ = 'trening-v1';
const $ = (s, el = document) => el.querySelector(s);
const ekran = $('#ekran');
const okno = $('#okno');

// ---------- dane ----------

function wczytaj() {
  try {
    return JSON.parse(localStorage.getItem(KLUCZ)) || {};
  } catch {
    return {};
  }
}
let D = Object.assign({ profil: null, dni: {}, waga: {}, wagaMeta: {}, produkty: [], ostatnie: [] }, wczytaj());
// Nowy plan od START_PLANU: starszy profil dostaje nową datę startu i cel wagi, raz.
if (D.profil && !D.profil.plan2) {
  if (!D.profil.start || D.profil.start < START_PLANU) D.profil.start = START_PLANU;
  D.profil.cel ??= CEL_WAGI;
  D.profil.plan2 = true;
  localStorage.setItem(KLUCZ, JSON.stringify(D));
}
function zapisz() {
  localStorage.setItem(KLUCZ, JSON.stringify(D));
}

function dzisISO() {
  return dataISO(new Date());
}
function dataISO(d) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}
function dzien(iso) {
  D.dni[iso] ??= { silownia: {}, bieg: null, jedzenie: [] };
  return D.dni[iso];
}
const zaokr = (x) => Math.round(x);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------- plan ----------

function tydzienPlanu(iso) {
  // tydzień 1 zaczyna się w poniedziałek tygodnia, w którym ustawiono profil; potem cykl 12 tygodni
  if (!D.profil?.start) return 0;
  const start = new Date(D.profil.start);
  const pn = new Date(start);
  pn.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const dni = Math.floor((new Date(iso) - pn) / 86400000);
  return Math.max(0, Math.floor(dni / 7)) % PLAN_BIEGOWY.length;
}

function coDzis(iso) {
  const typ = TYDZIEN[new Date(iso).getDay()];
  const lzej = TYDZIEN_LZEJSZY(tydzienPlanu(iso));
  if (PLAN_SILOWY[typ]) {
    const p = PLAN_SILOWY[typ];
    const cwiczenia = lzej ? p.cwiczenia.map((c) => ({ ...c, serie: Math.max(2, c.serie - 1), serieBazowe: c.serie })) : p.cwiczenia;
    return { rodzaj: 'silownia', klucz: typ, lzej, ...p, cwiczenia };
  }
  if (typ.startsWith('bieg')) {
    const t = PLAN_BIEGOWY[tydzienPlanu(iso)];
    const b = typ === 'bieg-wt' ? t.wt : t.czw;
    return { rodzaj: 'bieg', nazwa: typ === 'bieg-wt' ? 'Bieżnia: interwały pod piłkę' : 'Bieżnia: wytrzymałość tlenowa', ...b };
  }
  return { rodzaj: 'wolne', nazwa: 'Wolne', opis: 'Regeneracja. Spacer albo rozciąganie, jeśli masz ochotę.' };
}

// sesje danego ćwiczenia przed podaną datą, od najnowszej; lżejszy tydzień oznaczony, bo progresja go pomija
function historia(nazwa, przed, ile = 4) {
  const wynik = [];
  for (const d of Object.keys(D.dni).filter((d) => d < przed).sort().reverse()) {
    const s = D.dni[d].silownia?.[nazwa];
    if (s?.some((x) => x && x.powt !== '' && x.powt != null)) wynik.push({ data: d, serie: s, lzej: TYDZIEN_LZEJSZY(tydzienPlanu(d)) });
    if (wynik.length >= ile) break;
  }
  return wynik;
}

// podwójna progresja (progresja.js); serie z planu bez skrócenia na lżejszy tydzień, bo z nimi porównujemy historię
function sugestia(cw, przed, lzej) {
  const p = progresja({ ...cw, serie: cw.serieBazowe ?? cw.serie }, historia(cw.nazwa, przed), lzej);
  return { kg: p.kg ?? '', powt: p.powt, tekst: p.kg == null ? p.tekst : `Dziś: ${pl(p.kg)} kg x ${p.powt}. ${p.tekst}` };
}

// ---------- kalorie ----------

function cele(iso) {
  const p = D.profil;
  if (!p) return null;
  const waga = ostatniaWaga() ?? p.waga;
  // Mifflin-St Jeor, współczynnik 1.5 dla 5 treningów w tygodniu, +300 kcal na masę,
  // korekta z trendu wagi (przycisk w Postępie), żeby tyć 0,25-0,5 kg na tydzień
  const bmr = 10 * waga + 6.25 * p.wzrost - 5 * p.wiek + (p.plec === 'k' ? -161 : 5);
  let kcal = bmr * 1.5 + 300 + (p.korekta || 0);
  const plan = coDzis(iso);
  if (plan.rodzaj === 'bieg') kcal += 0.5 * waga * plan.km; // połowa kosztu biegu, druga połowa siedzi już we współczynniku
  const bialko = 2 * waga;
  const tluszcz = Math.max(waga, (0.25 * kcal) / 9); // co najmniej 25% kalorii z tłuszczu
  const wegle = (kcal - bialko * 4 - tluszcz * 9) / 4;
  return { kcal: zaokr(kcal), b: zaokr(bialko), t: zaokr(tluszcz), w: zaokr(wegle) };
}

function ostatniaWaga() {
  const k = Object.keys(D.waga).sort();
  return k.length ? D.waga[k[k.length - 1]] : null;
}

const zjedzone = (jedzenie) => jedzenie.filter((j) => !j.usuniety);

function suma(jedzenie) {
  return zjedzone(jedzenie).reduce((a, j) => ({ kcal: a.kcal + j.kcal, b: a.b + j.b, t: a.t + j.t, w: a.w + j.w }), { kcal: 0, b: 0, t: 0, w: 0 });
}

// posiłki zapisane przez Donnę liczą się do bilansu jak każde inne; tu tylko krótka informacja ile
function odDonny(jedzenie) {
  const od = zjedzone(jedzenie).filter((j) => j.zrodlo === 'donna');
  if (!od.length) return '';
  return `<p class="wskazowka od-donny-suma">W tym od Donny: ${od.length} ${od.length === 1 ? 'posiłek' : od.length < 5 ? 'posiłki' : 'posiłków'}, ${zaokr(suma(od).kcal)} kcal.</p>`;
}

function porcja(prod, g) {
  const f = g / 100;
  return { nazwa: prod.nazwa, g, kcal: zaokr(prod.kcal * f), b: +(prod.b * f).toFixed(1), t: +(prod.t * f).toFixed(1), w: +(prod.w * f).toFixed(1) };
}

// ---------- widoki ----------

const widoki = { dzis, plan: widokPlan, jedzenie, postep, profil };
let biezacy = 'dzis';

function pokaz(nazwa) {
  if (!D.profil && nazwa !== 'profil') nazwa = 'profil';
  biezacy = nazwa;
  document.querySelectorAll('#menu button').forEach((b) => b.classList.toggle('aktywny', b.dataset.widok === nazwa));
  widoki[nazwa]();
  window.scrollTo(0, 0);
}
document.querySelectorAll('#menu button').forEach((b) => (b.onclick = () => pokaz(b.dataset.widok)));

function pasek(etykieta, ile, cel, jedn) {
  const proc = cel ? Math.min(100, (ile / cel) * 100) : 0;
  return `<div class="pasek"><div class="pasek-opis"><span>${etykieta}</span><span>${zaokr(ile)} / ${cel} ${jedn}</span></div>
    <div class="pasek-tlo"><div class="pasek-wypelnienie${ile > cel * 1.1 ? ' ponad' : ''}" style="width:${proc}%"></div></div></div>`;
}

function dzis() {
  const iso = dzisISO();
  const plan = coDzis(iso);
  const d = dzien(iso);
  const c = cele(iso);
  const s = suma(d.jedzenie);
  const nazwaDnia = new Date(iso).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });

  const przedStartem = D.profil?.start && iso < D.profil.start;
  const podtytul = przedStartem
    ? `Plan startuje ${new Date(D.profil.start).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' })}`
    : `Tydzień ${tydzienPlanu(iso) + 1} z ${PLAN_BIEGOWY.length}${TYDZIEN_LZEJSZY(tydzienPlanu(iso)) ? ', lżejszy' : ''}`;
  const sugestie = [];
  let html = `<h1>${esc(nazwaDnia)}</h1><p class="podtytul">${podtytul}</p>`;
  html += `<section class="karta"><h2>${esc(plan.nazwa)}</h2>`;
  if (plan.rodzaj === 'silownia') {
    html += `<p class="wskazowka">${plan.lzej ? 'Tydzień lżejszy: seria mniej, ciężar jak ostatnio. ' : ''}Rozgrzewka 5 min na rowerku, potem 1-2 lekkie serie pierwszego ćwiczenia. Ostatnia seria z 1-2 powtórzeniami zapasu.</p>`;
    plan.cwiczenia.forEach((cw, i) => {
      const sug = (sugestie[i] = sugestia(cw, iso, plan.lzej));
      const zapis = d.silownia[cw.nazwa] || [];
      html += `<div class="cwiczenie"><div class="cw-naglowek"><strong>${esc(cw.nazwa)}</strong>
        <span>${cw.serie} x ${cw.powt[0]}-${cw.powt[1]}</span></div><p class="wskazowka progresja">${esc(sug.tekst)}</p><div class="serie">`;
      for (let n = 0; n < cw.serie; n++) {
        const z = zapis[n] || {};
        html += `<div class="seria"><span>${n + 1}</span>
          <input inputmode="decimal" placeholder="${sug.kg === '' ? 'kg' : sug.kg}" value="${esc(z.kg ?? '')}" data-cw="${i}" data-n="${n}" data-pole="kg"><small>kg</small>
          <input inputmode="numeric" placeholder="${sug.powt ?? cw.powt[1]}" value="${esc(z.powt ?? '')}" data-cw="${i}" data-n="${n}" data-pole="powt"><small>powt.</small>
          <button class="minutnik" data-przerwa="${cw.przerwa}">${Math.round(cw.przerwa / 60 * 10) / 10}′</button></div>`;
      }
      html += `</div></div>`;
    });
  } else if (plan.rodzaj === 'bieg') {
    const b = d.bieg || {};
    html += `<p>${esc(plan.opis)}</p><div class="pola">
      <label>km<input id="bieg-km" inputmode="decimal" placeholder="${plan.km}" value="${esc(b.km ?? '')}"></label>
      <label>minuty<input id="bieg-min" inputmode="numeric" value="${esc(b.min ?? '')}"></label></div>
      <p class="wskazowka" id="bieg-tempo">${tempo(b)}</p>`;
  } else {
    html += `<p>${esc(plan.opis)}</p>`;
  }
  html += `</section>`;

  if (c) {
    html += `<section class="karta"><h2>Jedzenie dziś</h2>${pasek('Kalorie', s.kcal, c.kcal, 'kcal')}${pasek('Białko', s.b, c.b, 'g')}
      ${pasek('Węglowodany', s.w, c.w, 'g')}${pasek('Tłuszcz', s.t, c.t, 'g')}${odDonny(d.jedzenie)}
      <button class="glowny" id="dodaj-jedzenie">Dodaj jedzenie</button></section>`;
  }
  ekran.innerHTML = html;

  ekran.querySelectorAll('.seria input').forEach((inp) => {
    inp.oninput = () => {
      const cw = plan.cwiczenia[inp.dataset.cw];
      const lista = (d.silownia[cw.nazwa] ??= []);
      lista[inp.dataset.n] ??= { kg: '', powt: '' };
      lista[inp.dataset.n][inp.dataset.pole] = inp.value.replace(',', '.');
      // ciężar z propozycji widać tylko jako placeholder; wpisane same powtórzenia znaczą, że go przyjęto
      if (inp.dataset.pole === 'powt' && inp.value !== '' && lista[inp.dataset.n].kg === '' && sugestie[inp.dataset.cw].kg !== '') {
        lista[inp.dataset.n].kg = String(sugestie[inp.dataset.cw].kg);
        ekran.querySelector(`.seria input[data-cw="${inp.dataset.cw}"][data-n="${inp.dataset.n}"][data-pole="kg"]`).value = lista[inp.dataset.n].kg;
      }
      zmianaTreningu(iso);
      zapisz();
    };
  });
  ekran.querySelectorAll('.minutnik').forEach((b) => (b.onclick = () => minutnik(Number(b.dataset.przerwa))));
  if (plan.rodzaj === 'bieg') {
    ['km', 'min'].forEach((p) => {
      $(`#bieg-${p}`).oninput = (e) => {
        d.bieg ??= {};
        d.bieg[p] = e.target.value.replace(',', '.');
        $('#bieg-tempo').textContent = tempo(d.bieg);
        zmianaTreningu(iso);
        zapisz();
      };
    });
  }
  $('#dodaj-jedzenie')?.addEventListener('click', () => oknoJedzenia(iso));
}

function tempo(b) {
  const km = Number(b?.km), min = Number(b?.min);
  if (!km || !min) return '';
  const nakm = min / km;
  return `Tempo: ${Math.floor(nakm)}:${String(Math.round((nakm % 1) * 60)).padStart(2, '0')} min/km`;
}

let odliczanie;
function minutnik(sekundy) {
  clearInterval(odliczanie);
  let zostalo = sekundy;
  const rysuj = () => {
    okno.innerHTML = `<div class="minutnik-duzy">${Math.floor(zostalo / 60)}:${String(zostalo % 60).padStart(2, '0')}</div>
      <p class="podtytul">Przerwa</p><button class="glowny" id="zamknij">Pomiń</button>`;
    $('#zamknij', okno).onclick = () => { clearInterval(odliczanie); okno.close(); };
  };
  rysuj();
  okno.showModal();
  odliczanie = setInterval(() => {
    zostalo--;
    if (zostalo <= 0) {
      clearInterval(odliczanie);
      navigator.vibrate?.(400);
      okno.close();
      return;
    }
    rysuj();
  }, 1000);
}

function widokPlan() {
  const iso = dzisISO();
  const t = tydzienPlanu(iso);
  let html = `<h1>Plan</h1><p class="podtytul">Pon, śr, pt: full body. Wt, czw: bieżnia. Weekend wolny. Każda sesja do godziny.</p>`;
  for (const k of ['A', 'B', 'C']) {
    const p = PLAN_SILOWY[k];
    html += `<section class="karta"><h2>${p.nazwa} <small>${{ A: 'poniedziałek', B: 'środa', C: 'piątek' }[k]}</small></h2><ul class="lista">`;
    p.cwiczenia.forEach((c) => (html += `<li><span>${esc(c.nazwa)}</span><span>${c.serie} x ${c.powt[0]}-${c.powt[1]}</span></li>`));
    html += `</ul></section>`;
  }
  html += `<section class="karta"><h2>Bieżnia, 12 tygodni</h2><p class="wskazowka">Wytrzymałość tlenowa pod piłkę w weekendy: interwały oddają zrywy z meczu, spokojne biegi budują bazę. Krótko, żeby nie spalać nadwyżki. Tempo rozmowy: mówisz pełnymi zdaniami. Tempo progowe: kilka słów naraz.</p>`;
  PLAN_BIEGOWY.forEach((w, i) => {
    html += `<details${i === t ? ' open' : ''}><summary${i === t ? ' class="biezacy"' : ''}>Tydzień ${i + 1}: ${w.wt.km + w.czw.km} km</summary>
      <p><strong>Wt:</strong> ${esc(w.wt.opis)}</p><p><strong>Czw:</strong> ${esc(w.czw.opis)}</p></details>`;
  });
  html += `</section><section class="karta"><h2>Zasada progresji</h2><p>Gdy we wszystkich seriach zrobisz górny zakres powtórzeń, następnym razem dołóż ciężar: 2,5 kg w nogach, 1,25-2,5 kg w górze. W zakresie: ten sam ciężar, o powtórzenie więcej. Spadek: powtórz ciężar, dwa spadki z rzędu: 10% mniej. Aplikacja liczy to przy każdym ćwiczeniu z poprzednich treningów. Co 4. tydzień lżejszy: seria mniej, żeby ciało nadrobiło regenerację.</p></section>`;
  ekran.innerHTML = html;
}

function jedzenie() {
  const iso = dzisISO();
  const d = dzien(iso);
  const c = cele(iso);
  const s = suma(d.jedzenie);
  let html = `<h1>Jedzenie</h1><section class="karta">${pasek('Kalorie', s.kcal, c.kcal, 'kcal')}${pasek('Białko', s.b, c.b, 'g')}
    ${pasek('Węglowodany', s.w, c.w, 'g')}${pasek('Tłuszcz', s.t, c.t, 'g')}${odDonny(d.jedzenie)}<button class="glowny" id="dodaj">Dodaj jedzenie</button></section>
    <section class="karta"><h2>Zjedzone dziś</h2>`;
  if (!zjedzone(d.jedzenie).length) html += `<p class="wskazowka">Nic jeszcze nie dodałeś.</p>`;
  else {
    html += `<ul class="lista">`;
    d.jedzenie.forEach((j, i) => {
      if (j.usuniety) return;
      const opis = [j.g ? `${j.g} g` : '', j.zrodlo === 'donna' ? '<span class="od-donny">Donna</span>' : ''].filter(Boolean).join(' ');
      html += `<li><span>${esc(j.nazwa)} <small>${opis}</small></span><span>${j.kcal} kcal <button class="usun" data-i="${i}">×</button></span></li>`;
    });
    html += `</ul>`;
  }
  ekran.innerHTML = html + `</section>`;
  $('#dodaj').onclick = () => oknoJedzenia(iso);
  ekran.querySelectorAll('.usun').forEach((b) => (b.onclick = () => {
    // usunięcie zostaje jako znacznik, żeby serwer i Donna też je dostali
    const j = d.jedzenie[b.dataset.i];
    j.usuniety = true;
    zmianaPosilku(j);
    zapisz();
    jedzenie();
  }));
}

// ---------- dodawanie jedzenia ----------

function oknoJedzenia(iso) {
  okno.innerHTML = `<h2>Dodaj jedzenie</h2>
    <div class="szukaj"><input id="fraza" placeholder="Szukaj produktu" autocomplete="off"><button id="skanuj" title="Skanuj kod">▦</button></div>
    <div id="wyniki"></div>
    <div class="przyciski"><button id="wlasny">Własny produkt</button><button id="zamknij">Zamknij</button></div>`;
  okno.showModal();
  const wyniki = $('#wyniki', okno);
  const pokazListe = (lista, tytul) => {
    wyniki.innerHTML = (tytul ? `<p class="wskazowka">${tytul}</p>` : '') + (lista.length ? lista.map((p, i) =>
      `<button class="produkt" data-i="${i}"><span>${esc(p.nazwa)}</span><small>${zaokr(p.kcal)} kcal · B ${p.b} · W ${p.w} · T ${p.t} /100 g</small></button>`).join('') : '<p class="wskazowka">Brak wyników.</p>');
    wyniki.querySelectorAll('.produkt').forEach((b) => (b.onclick = () => oknoPorcji(iso, lista[b.dataset.i])));
  };
  pokazListe([...D.ostatnie, ...D.produkty.filter((p) => !D.ostatnie.some((o) => o.nazwa === p.nazwa))].slice(0, 20), 'Ostatnio i własne');

  let zwloka;
  $('#fraza', okno).oninput = (e) => {
    clearTimeout(zwloka);
    const q = e.target.value.trim();
    if (q.length < 2) return;
    zwloka = setTimeout(async () => {
      const lokalne = D.produkty.filter((p) => p.nazwa.toLowerCase().includes(q.toLowerCase()));
      wyniki.innerHTML = '<p class="wskazowka">Szukam...</p>';
      try {
        pokazListe([...lokalne, ...(await szukajOFF(q))]);
      } catch {
        pokazListe(lokalne, 'Bez internetu: tylko własne produkty.');
      }
    }, 400);
  };
  $('#skanuj', okno).onclick = () => skanuj(iso);
  $('#wlasny', okno).onclick = () => oknoWlasnego(iso);
  $('#zamknij', okno).onclick = () => { okno.close(); pokaz(biezacy); };
}

function zOFF(p) {
  const n = p.nutriments || {};
  return {
    nazwa: [p.product_name, Array.isArray(p.brands) ? p.brands[0]?.replace(/^xx:/, '') : p.brands].filter(Boolean).join(' · '),
    kcal: +(n['energy-kcal_100g'] ?? (n['energy-kj_100g'] ?? 0) / 4.184).toFixed(0),
    b: +(n.proteins_100g ?? 0).toFixed(1),
    w: +(n.carbohydrates_100g ?? 0).toFixed(1),
    t: +(n.fat_100g ?? 0).toFixed(1),
  };
}

async function szukajOFF(q) {
  const u = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=20&langs=pl&fields=product_name,brands,nutriments`;
  const r = await fetch(u);
  if (!r.ok) throw new Error(r.status);
  return (await r.json()).hits.filter((p) => p.product_name && p.nutriments?.['energy-kcal_100g'] != null).map(zOFF);
}

async function produktPoKodzie(kod) {
  const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(kod)}.json?fields=product_name,brands,nutriments`);
  const j = await r.json();
  return j.status === 1 ? zOFF(j.product) : null;
}

function oknoPorcji(iso, prod) {
  okno.innerHTML = `<h2>${esc(prod.nazwa)}</h2><p class="wskazowka">${zaokr(prod.kcal)} kcal · B ${prod.b} · W ${prod.w} · T ${prod.t} na 100 g</p>
    <label class="duze">Ile gramów<input id="gramy" inputmode="decimal" value="100"></label><p id="wylicz" class="podtytul"></p>
    <div class="przyciski"><button class="glowny" id="ok">Dodaj</button><button id="wstecz">Wstecz</button></div>`;
  const pole = $('#gramy', okno);
  const licz = () => {
    const p = porcja(prod, Number(pole.value.replace(',', '.')) || 0);
    $('#wylicz', okno).textContent = `${p.kcal} kcal · B ${p.b} · W ${p.w} · T ${p.t}`;
  };
  pole.oninput = licz;
  licz();
  pole.select();
  $('#ok', okno).onclick = () => {
    const g = Number(pole.value.replace(',', '.'));
    if (!g) return;
    const j = { ...porcja(prod, g), zrodlo: 'telefon' };
    dzien(iso).jedzenie.push(j);
    zmianaPosilku(j);
    D.ostatnie = [prod, ...D.ostatnie.filter((o) => o.nazwa !== prod.nazwa)].slice(0, 15);
    zapisz();
    okno.close();
    pokaz(biezacy);
  };
  $('#wstecz', okno).onclick = () => oknoJedzenia(iso);
}

function oknoWlasnego(iso) {
  okno.innerHTML = `<h2>Własny produkt</h2><p class="wskazowka">Wartości na 100 g, z etykiety.</p>
    <label>Nazwa<input id="w-nazwa"></label>
    <div class="pola"><label>kcal<input id="w-kcal" inputmode="decimal"></label><label>Białko<input id="w-b" inputmode="decimal"></label></div>
    <div class="pola"><label>Węgle<input id="w-w" inputmode="decimal"></label><label>Tłuszcz<input id="w-t" inputmode="decimal"></label></div>
    <div class="przyciski"><button class="glowny" id="ok">Zapisz</button><button id="wstecz">Wstecz</button></div>`;
  const v = (id) => Number($(id, okno).value.replace(',', '.')) || 0;
  $('#ok', okno).onclick = () => {
    const nazwa = $('#w-nazwa', okno).value.trim();
    if (!nazwa) return;
    const prod = { nazwa, kcal: v('#w-kcal'), b: v('#w-b'), w: v('#w-w'), t: v('#w-t') };
    D.produkty = [prod, ...D.produkty.filter((p) => p.nazwa !== nazwa)];
    zapisz();
    oknoPorcji(iso, prod);
  };
  $('#wstecz', okno).onclick = () => oknoJedzenia(iso);
}

// Safari na iPhonie nie ma BarcodeDetector, więc czytnik kodów to ZXing, ładowany dopiero przy pierwszym skanie
let zxing;
async function skanuj(iso) {
  okno.innerHTML = `<h2>Skanuj kod</h2><video id="kamera" playsinline muted></video><p class="wskazowka" id="stan">Uruchamiam kamerę...</p>
    <label>albo wpisz kod<input id="kod" inputmode="numeric"></label>
    <div class="przyciski"><button class="glowny" id="szukaj-kod">Szukaj</button><button id="wstecz">Wstecz</button></div>`;
  let czytnik;
  const koniec = () => czytnik?.reset();
  const znajdz = async (kod) => {
    koniec();
    $('#stan', okno).textContent = `Szukam ${kod}...`;
    try {
      const p = await produktPoKodzie(kod);
      if (p) return oknoPorcji(iso, p);
      $('#stan', okno).textContent = 'Nie ma tego produktu w bazie. Dodaj go jako własny.';
    } catch {
      $('#stan', okno).textContent = 'Brak internetu.';
    }
  };
  $('#szukaj-kod', okno).onclick = () => { const k = $('#kod', okno).value.trim(); if (k) znajdz(k); };
  $('#wstecz', okno).onclick = () => { koniec(); oknoJedzenia(iso); };
  try {
    if (!zxing) {
      await new Promise((ok, blad) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
        s.onload = ok;
        s.onerror = blad;
        document.head.append(s);
      });
      zxing = window.ZXing;
    }
    czytnik = new zxing.BrowserMultiFormatReader();
    await czytnik.decodeFromConstraints({ video: { facingMode: 'environment' } }, $('#kamera', okno), (wynik) => {
      if (wynik) znajdz(wynik.getText());
    });
    $('#stan', okno).textContent = 'Nakieruj aparat na kod kreskowy.';
  } catch {
    $('#stan', okno).textContent = 'Kamera niedostępna. Wpisz kod ręcznie.';
  }
}

// ---------- postęp ----------

function postep() {
  const iso = dzisISO();
  const wpisy = Object.entries(D.waga).sort();
  const cel = D.profil?.cel || CEL_WAGI;
  let html = `<h1>Postęp</h1><section class="karta"><h2>Droga do ${cel} kg</h2>
    <div class="szukaj"><input id="nowa-waga" inputmode="decimal" placeholder="kg, dziś rano"><button id="zapisz-wage">Zapisz</button></div>
    ${wykresWagi(wpisy, cel)}`;
  const t = trend(wpisy);
  if (wpisy.length) {
    const ost = wpisy[wpisy.length - 1][1];
    const zostalo = cel - ost;
    html += `<p>Teraz ${pl(ost)} kg, do celu ${zostalo > 0 ? pl(zostalo.toFixed(1)) + ' kg' : 'nic, cel osiągnięty'}.</p>`;
    if (t) {
      html += `<p>Tempo z ostatnich tygodni: <strong>${t >= 0 ? '+' : ''}${pl(t.toFixed(2))} kg/tydzień</strong>.`;
      if (zostalo > 0 && t >= 0.1) html += ` W tym tempie ${cel} kg około ${dataPl(dodajDni(wpisy[wpisy.length - 1][0], (zostalo / t) * 7))}.`;
      html += `</p>`;
    }
    html += `<p class="wskazowka">Zdrowe tempo bez rozstępów i z jak najmniejszym tłuszczem: 0,25-0,5 kg na tydzień (pas na wykresie). Waż się rano, po toalecie, 3 razy w tygodniu; liczy się trend, nie pojedynczy dzień.</p>`;
    const k = korektaKalorii(t, wpisy, iso);
    if (k) html += `<p>${esc(k.tekst)}</p><button class="glowny" id="korekta" data-o="${k.o}">${k.o > 0 ? '+' : ''}${k.o} kcal dziennie</button>`;
  }
  html += `</section><section class="karta"><h2>Najlepsze ciężary</h2><ul class="lista">`;
  const rekordy = {};
  for (const [, d] of Object.entries(D.dni)) {
    for (const [n, serie] of Object.entries(d.silownia || {})) {
      for (const s of serie || []) if (Number(s?.kg) > (rekordy[n] || 0)) rekordy[n] = Number(s.kg);
    }
  }
  const r = Object.entries(rekordy);
  html += r.length ? r.map(([n, kg]) => `<li><span>${esc(n)}</span><span>${kg} kg</span></li>`).join('') : '<li class="wskazowka">Pojawią się po pierwszym treningu.</li>';
  let km = 0;
  for (const d of Object.values(D.dni)) km += Number(d.bieg?.km) || 0;
  html += `</ul></section><section class="karta"><h2>Bieżnia</h2><p>Razem: ${km.toFixed(1)} km</p></section>`;
  ekran.innerHTML = html;
  $('#zapisz-wage').onclick = () => {
    const kg = Number($('#nowa-waga').value.replace(',', '.'));
    if (!kg) return;
    D.waga[iso] = kg;
    zmianaWagi(iso);
    zapisz();
    postep();
  };
  $('#korekta')?.addEventListener('click', (e) => {
    D.profil.korekta = (D.profil.korekta || 0) + Number(e.target.dataset.o);
    D.profil.korektaData = iso;
    zapisz();
    postep();
  });
}

const pl = (x) => String(x).replace('.', ',');
const dodajDni = (iso, n) => dataISO(new Date(new Date(iso).getTime() + n * 86400000));
const dataPl = (iso) => new Date(iso).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' });
const dniMiedzy = (a, b) => (new Date(b) - new Date(a)) / 86400000;

// kg na tydzień z regresji liniowej ważeń z ostatnich 21 dni; null, gdy danych za mało na wniosek
function trend(wpisy) {
  if (!wpisy.length) return null;
  const koniec = wpisy[wpisy.length - 1][0];
  const okno = wpisy.filter(([d]) => dniMiedzy(d, koniec) <= 21);
  if (okno.length < 4 || dniMiedzy(okno[0][0], koniec) < 10) return null;
  const xs = okno.map(([d]) => dniMiedzy(okno[0][0], d)), ys = okno.map(([, y]) => y);
  const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  let l = 0, m = 0;
  xs.forEach((x, i) => { l += (x - mx) * (ys[i] - my); m += (x - mx) ** 2; });
  return (l / m) * 7;
}

// Korekta co najmniej 14 dni po poprzedniej, bo waga potrzebuje czasu, żeby pokazać skutek zmiany
function korektaKalorii(t, wpisy, iso) {
  if (t == null || !D.profil) return null;
  if (D.profil.korektaData && dniMiedzy(D.profil.korektaData, iso) < 14) return null;
  if (dniMiedzy(wpisy[0][0], iso) < 14) return null;
  if (t < 0.2) return { o: 150, tekst: 'Waga rośnie wolniej niż 0,2 kg na tydzień. Dodaj kalorie.' };
  if (t > 0.6) return { o: -150, tekst: 'Waga rośnie szybciej niż 0,5 kg na tydzień, czyli więcej tłuszczu niż mięśni. Odejmij trochę.' };
  return null;
}

// Wykres całej drogi: pas zdrowego tempa od pierwszego ważenia do celu, linia celu i faktyczne ważenia.
function wykresWagi(wpisy, cel) {
  if (!wpisy.length) return '<p class="wskazowka">Zapisz pierwsze ważenie, a pojawi się droga do celu.</p>';
  const [d0, w0] = wpisy[0];
  const tygodnie = Math.max(4, Math.abs(cel - w0) / 0.25);
  const dKoniec = Math.max(tygodnie * 7, dniMiedzy(d0, wpisy[wpisy.length - 1][0]) + 7);
  const W = 340, H = 190, L = 34, P = 8, G = 22, B = 22;
  const v = wpisy.map((x) => x[1]);
  const min = Math.floor(Math.min(...v, cel) - 1), max = Math.ceil(Math.max(...v, cel) + 1);
  const x = (dni) => L + (dni / dKoniec) * (W - L - P);
  const y = (kg) => G + (1 - (kg - min) / (max - min)) * (H - G - B);
  const kierunek = cel >= w0 ? 1 : -1;
  const doCelu = (tempo) => Math.min(dKoniec, (Math.abs(cel - w0) / tempo) * 7);
  // pas 0,25-0,5 kg/tydz.: górna i dolna krawędź dochodzą do celu i dalej idą poziomo
  const krawedz = (tempo) => [[0, w0], [doCelu(tempo), w0 + kierunek * (doCelu(tempo) / 7) * tempo], [dKoniec, cel]];
  const szybka = krawedz(0.5), wolna = krawedz(0.25);
  const pas = [...szybka, ...wolna.reverse()].map(([dd, kg]) => `${x(dd).toFixed(1)},${y(Math.abs(kg - w0) > Math.abs(cel - w0) ? cel : kg).toFixed(1)}`).join(' ');
  const pkt = wpisy.map(([d, kg]) => [x(dniMiedzy(d0, d)), y(kg), d, kg]);
  const ost = pkt[pkt.length - 1];
  return `<svg viewBox="0 0 ${W} ${H}" class="wykres" role="img" aria-label="Waga od ${w0} kg do celu ${cel} kg">
    <polygon points="${pas}" class="w-pas"/>
    <line x1="${L}" x2="${W - P}" y1="${y(cel)}" y2="${y(cel)}" class="w-cel"/>
    <text x="${W - P}" y="${y(cel) - 6}" text-anchor="end" class="w-opis">cel ${cel} kg</text>
    <text x="${L - 6}" y="${y(max) + 4}" text-anchor="end" class="w-os">${max}</text>
    <text x="${L - 6}" y="${y(min) + 4}" text-anchor="end" class="w-os">${min}</text>
    <line x1="${L}" x2="${W - P}" y1="${y(min)}" y2="${y(min)}" class="w-osl"/>
    <text x="${L}" y="${H - 4}" class="w-os">${dataPl(d0)}</text>
    <text x="${W - P}" y="${H - 4}" text-anchor="end" class="w-os">${dataPl(dodajDni(d0, dKoniec))}</text>
    ${pkt.length > 1 ? `<polyline points="${pkt.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}" class="w-linia"/>` : ''}
    ${pkt.map((p) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4" class="w-pkt"><title>${p[2]}: ${p[3]} kg</title></circle>`).join('')}
    <text x="${Math.min(ost[0] + 8, W - 60)}" y="${ost[1] + 16}" class="w-opis">${pl(ost[3])} kg</text>
  </svg>`;
}

// ---------- profil ----------

function profil() {
  const p = D.profil || {};
  ekran.innerHTML = `<h1>Profil</h1>${D.profil ? '' : '<p class="podtytul">Uzupełnij raz, żeby policzyć kalorie i ustawić plan.</p>'}
    <section class="karta">
      <div class="pola"><label>Waga (kg)<input id="p-waga" inputmode="decimal" value="${esc(ostatniaWaga() ?? p.waga ?? '')}"></label>
      <label>Wzrost (cm)<input id="p-wzrost" inputmode="numeric" value="${esc(p.wzrost ?? '')}"></label></div>
      <div class="pola"><label>Wiek<input id="p-wiek" inputmode="numeric" value="${esc(p.wiek ?? '')}"></label>
      <label>Płeć<select id="p-plec"><option value="m"${p.plec !== 'k' ? ' selected' : ''}>mężczyzna</option><option value="k"${p.plec === 'k' ? ' selected' : ''}>kobieta</option></select></label></div>
      <div class="pola"><label>Cel wagi (kg)<input id="p-cel" inputmode="decimal" value="${esc(p.cel ?? CEL_WAGI)}"></label>
      <label>Start planu<input id="p-start" type="date" value="${esc(p.start ?? START_PLANU)}"></label></div>
      <button class="glowny" id="p-zapisz">Zapisz</button>
    </section>
    ${D.profil ? `<section class="karta"><h2>Cele na dziś</h2>${(() => { const c = cele(dzisISO()); return `<p>${c.kcal} kcal · białko ${c.b} g · węgle ${c.w} g · tłuszcz ${c.t} g</p>`; })()}
      <p class="wskazowka">Zapotrzebowanie ze wzoru Mifflina-St Jeora, plus 300 kcal na masę i dodatek w dni biegowe${p.korekta ? `, korekta z trendu ${p.korekta > 0 ? '+' : ''}${p.korekta} kcal` : ''}. Białko 2 g na kg. Zakładka Postęp podpowie korektę, gdy waga rośnie za wolno albo za szybko.</p></section>
    <section class="karta"><h2>Kopia danych</h2><p class="wskazowka">Dane są tylko na tym telefonie. Usunięcie aplikacji z ekranu głównego może je skasować.</p>
      <div class="przyciski"><button id="eksport">Eksportuj</button><button id="import">Importuj</button></div></section>
    <section class="karta"><h2>Synchronizacja z Donną</h2>
      <p class="wskazowka">Adres serwera i token wpisujesz raz. Zostają tylko w tym telefonie.</p>
      <label>Adres serwera<input id="s-serwer" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://...workers.dev" value="${esc(ustawienia().serwer)}"></label>
      <label>Token<input id="s-token" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(ustawienia().token)}"></label>
      <button class="glowny" id="s-zapisz">Zapisz i sprawdź połączenie</button>
      <p class="wskazowka" id="s-stan">${esc(opisStanuSync())}</p></section>` : ''}`;
  $('#p-zapisz').onclick = () => {
    const n = (id) => Number($(id).value.replace(',', '.'));
    const nowy = { waga: n('#p-waga'), wzrost: n('#p-wzrost'), wiek: n('#p-wiek'), plec: $('#p-plec').value, start: $('#p-start').value, cel: n('#p-cel') || CEL_WAGI, korekta: p.korekta || 0, korektaData: p.korektaData, plan2: true };
    if (!nowy.waga || !nowy.wzrost || !nowy.wiek) return alert('Uzupełnij wagę, wzrost i wiek.');
    D.profil = nowy;
    if (D.waga[dzisISO()] == null) {
      D.waga[dzisISO()] = nowy.waga;
      zmianaWagi(dzisISO());
    }
    zapisz();
    pokaz('dzis');
  };
  $('#s-zapisz')?.addEventListener('click', async () => {
    const serwer = $('#s-serwer').value.trim().replace(/\/+$/, '');
    const token = $('#s-token').value.trim();
    if (serwer && !/^https:\/\//.test(serwer)) return alert('Adres serwera musi zaczynać się od https://');
    const nowe = serwer !== ustawienia().serwer || token !== ustawienia().token;
    for (const [k, v] of [[KLUCZ_SERWER, serwer], [KLUCZ_TOKEN, token]]) v ? localStorage.setItem(k, v) : localStorage.removeItem(k);
    if (!serwer || !token) { pokazStanSync(); return; }
    // nowy serwer albo token: wyślij całą historię i pobierz wszystko od zera
    if (nowe) { S.znacznik = 0; wszystkoDoKolejki(); }
    $('#s-stan').textContent = 'Łączę...';
    await synchronizuj();
  });
  $('#eksport')?.addEventListener('click', async () => {
    const plik = new File([JSON.stringify(D)], `trening-${dzisISO()}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [plik] })) await navigator.share({ files: [plik] });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(plik); a.download = plik.name; a.click(); }
  });
  $('#import')?.addEventListener('click', () => {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/json' });
    inp.onchange = async () => {
      try {
        D = Object.assign({ profil: null, dni: {}, waga: {}, wagaMeta: {}, produkty: [], ostatnie: [] }, JSON.parse(await inp.files[0].text()));
        wszystkoDoKolejki();
        zapisz();
        zaplanujSync();
        pokaz('dzis');
      } catch {
        alert('To nie jest plik kopii z tej aplikacji.');
      }
    };
    inp.click();
  });
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
migrujId();
pokaz('dzis');
synchronizuj();
