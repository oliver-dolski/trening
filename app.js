// Trening: plan, dziennik, kalorie. Wszystkie dane tylko w localStorage tego telefonu.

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
let D = Object.assign({ profil: null, dni: {}, waga: {}, produkty: [], ostatnie: [] }, wczytaj());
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
  if (PLAN_SILOWY[typ]) return { rodzaj: 'silownia', klucz: typ, ...PLAN_SILOWY[typ] };
  if (typ.startsWith('bieg')) {
    const t = PLAN_BIEGOWY[tydzienPlanu(iso)];
    const b = typ === 'bieg-wt' ? t.wt : t.czw;
    return { rodzaj: 'bieg', nazwa: typ === 'bieg-wt' ? 'Bieg: jakość' : 'Bieg: najdłuższy w tygodniu', ...b };
  }
  return { rodzaj: 'wolne', nazwa: 'Wolne', opis: 'Regeneracja. Spacer albo rozciąganie, jeśli masz ochotę.' };
}

// ostatni zapis danego ćwiczenia przed podaną datą
function poprzednio(nazwa, przed) {
  const daty = Object.keys(D.dni).filter((d) => d < przed).sort().reverse();
  for (const d of daty) {
    const s = D.dni[d].silownia?.[nazwa];
    if (s?.some((x) => x.kg !== '' || x.powt !== '')) return { data: d, serie: s };
  }
  return null;
}

// podwójna progresja: wszystkie serie na górze zakresu -> dołóż krok
function sugestia(cw, przed) {
  const p = poprzednio(cw.nazwa, przed);
  if (!p) return { kg: '', tekst: 'Pierwszy raz: dobierz ciężar na 2 powtórzenia zapasu.' };
  const kg = Math.max(...p.serie.map((s) => Number(s.kg) || 0));
  const wszystkieGora = p.serie.length >= cw.serie && p.serie.every((s) => Number(s.powt) >= cw.powt[1]);
  if (wszystkieGora && cw.krok) return { kg: kg + cw.krok, tekst: `Ostatnio ${kg} kg na górze zakresu: dziś ${kg + cw.krok} kg.` };
  return { kg: kg || '', tekst: `Ostatnio ${kg} kg (${p.serie.map((s) => s.powt || '-').join(', ')}): dobij powtórzenia.` };
}

// ---------- kalorie ----------

function cele(iso) {
  const p = D.profil;
  if (!p) return null;
  const waga = ostatniaWaga() ?? p.waga;
  // Mifflin-St Jeor, współczynnik 1.5 dla 5 treningów w tygodniu, +300 kcal na masę
  const bmr = 10 * waga + 6.25 * p.wzrost - 5 * p.wiek + (p.plec === 'k' ? -161 : 5);
  let kcal = bmr * 1.5 + 300;
  const plan = coDzis(iso);
  if (plan.rodzaj === 'bieg') kcal += 0.5 * waga * plan.km; // połowa kosztu biegu, druga połowa siedzi już we współczynniku
  const bialko = 1.8 * waga;
  const tluszcz = Math.max(waga, (0.25 * kcal) / 9); // co najmniej 25% kalorii z tłuszczu
  const wegle = (kcal - bialko * 4 - tluszcz * 9) / 4;
  return { kcal: zaokr(kcal), b: zaokr(bialko), t: zaokr(tluszcz), w: zaokr(wegle) };
}

function ostatniaWaga() {
  const k = Object.keys(D.waga).sort();
  return k.length ? D.waga[k[k.length - 1]] : null;
}

function suma(jedzenie) {
  return jedzenie.reduce((a, j) => ({ kcal: a.kcal + j.kcal, b: a.b + j.b, t: a.t + j.t, w: a.w + j.w }), { kcal: 0, b: 0, t: 0, w: 0 });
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

  let html = `<h1>${esc(nazwaDnia)}</h1><p class="podtytul">Tydzień ${tydzienPlanu(iso) + 1} z ${PLAN_BIEGOWY.length}</p>`;
  html += `<section class="karta"><h2>${esc(plan.nazwa)}</h2>`;
  if (plan.rodzaj === 'silownia') {
    plan.cwiczenia.forEach((cw, i) => {
      const sug = sugestia(cw, iso);
      const zapis = d.silownia[cw.nazwa] || [];
      html += `<div class="cwiczenie"><div class="cw-naglowek"><strong>${esc(cw.nazwa)}</strong>
        <span>${cw.serie} x ${cw.powt[0]}-${cw.powt[1]}</span></div><p class="wskazowka">${esc(sug.tekst)}</p><div class="serie">`;
      for (let n = 0; n < cw.serie; n++) {
        const z = zapis[n] || {};
        html += `<div class="seria"><span>${n + 1}</span>
          <input inputmode="decimal" placeholder="${sug.kg === '' ? 'kg' : sug.kg}" value="${esc(z.kg ?? '')}" data-cw="${i}" data-n="${n}" data-pole="kg"><small>kg</small>
          <input inputmode="numeric" placeholder="${cw.powt[1]}" value="${esc(z.powt ?? '')}" data-cw="${i}" data-n="${n}" data-pole="powt"><small>powt.</small>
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
      ${pasek('Węglowodany', s.w, c.w, 'g')}${pasek('Tłuszcz', s.t, c.t, 'g')}
      <button class="glowny" id="dodaj-jedzenie">Dodaj jedzenie</button></section>`;
  }
  ekran.innerHTML = html;

  ekran.querySelectorAll('.seria input').forEach((inp) => {
    inp.oninput = () => {
      const cw = plan.cwiczenia[inp.dataset.cw];
      const lista = (d.silownia[cw.nazwa] ??= []);
      lista[inp.dataset.n] ??= { kg: '', powt: '' };
      lista[inp.dataset.n][inp.dataset.pole] = inp.value.replace(',', '.');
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
  let html = `<h1>Plan</h1><p class="podtytul">Pon, śr, pt: full body. Wt, czw: bieg. Weekend wolny.</p>`;
  for (const k of ['A', 'B', 'C']) {
    const p = PLAN_SILOWY[k];
    html += `<section class="karta"><h2>${p.nazwa} <small>${{ A: 'poniedziałek', B: 'środa', C: 'piątek' }[k]}</small></h2><ul class="lista">`;
    p.cwiczenia.forEach((c) => (html += `<li><span>${esc(c.nazwa)}</span><span>${c.serie} x ${c.powt[0]}-${c.powt[1]}</span></li>`));
    html += `</ul></section>`;
  }
  html += `<section class="karta"><h2>Bieganie, 12 tygodni</h2><p class="wskazowka">Tempo rozmowy: mówisz pełnymi zdaniami. Tempo progowe: kilka słów naraz.</p>`;
  PLAN_BIEGOWY.forEach((w, i) => {
    html += `<details${i === t ? ' open' : ''}><summary${i === t ? ' class="biezacy"' : ''}>Tydzień ${i + 1}: ${w.wt.km + w.czw.km} km</summary>
      <p><strong>Wt:</strong> ${esc(w.wt.opis)}</p><p><strong>Czw:</strong> ${esc(w.czw.opis)}</p></details>`;
  });
  html += `</section><section class="karta"><h2>Zasada progresji</h2><p>Gdy we wszystkich seriach zrobisz górny zakres powtórzeń, następnym razem dołóż ciężar. Aplikacja podpowiada to przy każdym ćwiczeniu.</p></section>`;
  ekran.innerHTML = html;
}

function jedzenie() {
  const iso = dzisISO();
  const d = dzien(iso);
  const c = cele(iso);
  const s = suma(d.jedzenie);
  let html = `<h1>Jedzenie</h1><section class="karta">${pasek('Kalorie', s.kcal, c.kcal, 'kcal')}${pasek('Białko', s.b, c.b, 'g')}
    ${pasek('Węglowodany', s.w, c.w, 'g')}${pasek('Tłuszcz', s.t, c.t, 'g')}<button class="glowny" id="dodaj">Dodaj jedzenie</button></section>
    <section class="karta"><h2>Zjedzone dziś</h2>`;
  if (!d.jedzenie.length) html += `<p class="wskazowka">Nic jeszcze nie dodałeś.</p>`;
  else {
    html += `<ul class="lista">`;
    d.jedzenie.forEach((j, i) => (html += `<li><span>${esc(j.nazwa)} <small>${j.g} g</small></span><span>${j.kcal} kcal <button class="usun" data-i="${i}">×</button></span></li>`));
    html += `</ul>`;
  }
  ekran.innerHTML = html + `</section>`;
  $('#dodaj').onclick = () => oknoJedzenia(iso);
  ekran.querySelectorAll('.usun').forEach((b) => (b.onclick = () => { d.jedzenie.splice(b.dataset.i, 1); zapisz(); jedzenie(); }));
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
    dzien(iso).jedzenie.push(porcja(prod, g));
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
  let html = `<h1>Postęp</h1><section class="karta"><h2>Waga</h2>
    <div class="szukaj"><input id="nowa-waga" inputmode="decimal" placeholder="kg, dziś rano"><button id="zapisz-wage">Zapisz</button></div>
    ${wykresWagi(wpisy)}`;
  if (wpisy.length >= 2) {
    const zmiana = wpisy[wpisy.length - 1][1] - wpisy[0][1];
    html += `<p class="podtytul">Od ${wpisy[0][0]}: ${zmiana >= 0 ? '+' : ''}${zmiana.toFixed(1)} kg. Cel przy masie: około +0,25-0,5 kg na tydzień.</p>`;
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
  html += `</ul></section><section class="karta"><h2>Bieganie</h2><p>Razem: ${km.toFixed(1)} km</p></section>`;
  ekran.innerHTML = html;
  $('#zapisz-wage').onclick = () => {
    const kg = Number($('#nowa-waga').value.replace(',', '.'));
    if (!kg) return;
    D.waga[iso] = kg;
    zapisz();
    postep();
  };
}

function wykresWagi(wpisy) {
  if (wpisy.length < 2) return '<p class="wskazowka">Waż się rano, po toalecie, 2-3 razy w tygodniu.</p>';
  const w = 320, h = 120, v = wpisy.map((x) => x[1]);
  const min = Math.min(...v) - 0.5, max = Math.max(...v) + 0.5;
  const pkt = v.map((y, i) => `${(i / (v.length - 1)) * w},${h - ((y - min) / (max - min)) * h}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" class="wykres"><polyline points="${pkt}" fill="none" stroke="currentColor" stroke-width="2.5"/></svg>`;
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
      <label>Start planu<input id="p-start" type="date" value="${esc(p.start ?? dzisISO())}"></label>
      <button class="glowny" id="p-zapisz">Zapisz</button>
    </section>
    ${D.profil ? `<section class="karta"><h2>Cele na dziś</h2>${(() => { const c = cele(dzisISO()); return `<p>${c.kcal} kcal · białko ${c.b} g · węgle ${c.w} g · tłuszcz ${c.t} g</p>`; })()}
      <p class="wskazowka">Zapotrzebowanie ze wzoru Mifflina-St Jeora, plus 300 kcal na masę i dodatek w dni biegowe. Jeśli przez 2 tygodnie waga stoi, dodaj 150-200 kcal: wpisz trochę wyższą wagę.</p></section>
    <section class="karta"><h2>Kopia danych</h2><p class="wskazowka">Dane są tylko na tym telefonie. Usunięcie aplikacji z ekranu głównego może je skasować.</p>
      <div class="przyciski"><button id="eksport">Eksportuj</button><button id="import">Importuj</button></div></section>` : ''}`;
  $('#p-zapisz').onclick = () => {
    const n = (id) => Number($(id).value.replace(',', '.'));
    const nowy = { waga: n('#p-waga'), wzrost: n('#p-wzrost'), wiek: n('#p-wiek'), plec: $('#p-plec').value, start: $('#p-start').value };
    if (!nowy.waga || !nowy.wzrost || !nowy.wiek) return alert('Uzupełnij wagę, wzrost i wiek.');
    D.profil = nowy;
    D.waga[dzisISO()] ??= nowy.waga;
    zapisz();
    pokaz('dzis');
  };
  $('#eksport')?.addEventListener('click', async () => {
    const plik = new File([JSON.stringify(D)], `trening-${dzisISO()}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [plik] })) await navigator.share({ files: [plik] });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(plik); a.download = plik.name; a.click(); }
  });
  $('#import')?.addEventListener('click', () => {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/json' });
    inp.onchange = async () => {
      try {
        D = Object.assign({ profil: null, dni: {}, waga: {}, produkty: [], ostatnie: [] }, JSON.parse(await inp.files[0].text()));
        zapisz();
        pokaz('dzis');
      } catch {
        alert('To nie jest plik kopii z tej aplikacji.');
      }
    };
    inp.click();
  });
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
pokaz('dzis');
