// Synchronizacja z serwerem (worker/), wspólnym dla telefonu i Donny. Aplikacja zostaje offline-first:
// zapis idzie najpierw do localStorage, a do kolejki trafia tylko id zmienionego wpisu. Wysyłka buduje
// wpis z bieżących danych, więc kilka zmian tego samego wpisu to jeden POST. Bez adresu i tokenu nic nie wychodzi.
//
// Mapowanie dziennika na wpisy API:
//   D.dni[data].jedzenie[i]  -> posilek, id na pozycji (b/t/w to bialko/tluszcz/wegle), usunięcie = usuniety:true
//   D.dni[data].silownia+bieg -> jeden trening na dzień, id i znacznik w D.dni[data].trId/trZmieniono; inny trening z serwera na ten dzień jest scalany, stare id idzie jako usuniety (trStare)
//   D.waga[data]              -> waga, id i znacznik w D.wagaMeta[data] (D.waga zostaje liczbą, jak było)

const KLUCZ_SERWER = 'trening-serwer';
const KLUCZ_TOKEN = 'trening-token';
const KLUCZ_SYNC = 'trening-sync';
const PACZKA = 200; // worker przyjmuje do 500 wpisów i 256 KB na żądanie

let S = Object.assign({ kolejka: [], odrzucone: [], znacznik: 0, ostatnio: 0, stan: '' }, (() => {
  try { return JSON.parse(localStorage.getItem(KLUCZ_SYNC)); } catch { return null; }
})());
const zapiszSync = () => localStorage.setItem(KLUCZ_SYNC, JSON.stringify(S));
const ustawienia = () => ({ serwer: localStorage.getItem(KLUCZ_SERWER) || '', token: localStorage.getItem(KLUCZ_TOKEN) || '' });

// Safari przed 15.4 nie ma randomUUID
function noweId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const maTrening = (d) => Object.values(d.silownia || {}).some((s) => s?.some((x) => x && (x.kg !== '' || x.powt !== ''))) || !!(d.bieg && (d.bieg.km || d.bieg.min));

// Migracja danych sprzed synchronizacji: każdy wpis dostaje id i znacznik czasu, nic nie znika.
function migrujId() {
  let zmiana = false;
  const teraz = Date.now();
  D.wagaMeta ??= {};
  for (const d of Object.values(D.dni)) {
    for (const j of d.jedzenie || []) {
      if (!j.id) { j.id = noweId(); j.zmieniono = teraz; j.zrodlo ??= 'telefon'; zmiana = true; }
    }
    if (!d.trId && maTrening(d)) { d.trId = noweId(); d.trZmieniono = teraz; zmiana = true; }
  }
  for (const data of Object.keys(D.waga)) {
    if (!D.wagaMeta[data]) { D.wagaMeta[data] = { id: noweId(), zmieniono: teraz }; zmiana = true; }
  }
  if (zmiana) zapisz();
  return zmiana;
}

const num = (v) => {
  const n = Number(String(v ?? '').replace(',', '.'));
  return v === '' || v == null || !Number.isFinite(n) ? null : n;
};

// wszystkie wpisy lokalne w formacie API, po id
function wpisyLokalne() {
  const w = {};
  for (const [data, d] of Object.entries(D.dni)) {
    for (const j of d.jedzenie || []) {
      if (!j.id) continue;
      const baza = { id: j.id, typ: 'posilek', data, zmieniono: j.zmieniono || 0 };
      w[j.id] = j.usuniety ? { ...baza, usuniety: true } : {
        ...baza, nazwa: String(j.nazwa || 'Posiłek').slice(0, 200), kcal: num(j.kcal) ?? 0, bialko: num(j.b) ?? 0,
        tluszcz: num(j.t) ?? 0, wegle: num(j.w) ?? 0, ...(num(j.g) != null ? { g: num(j.g) } : {}), zrodlo: j.zrodlo === 'donna' ? 'donna' : 'telefon',
      };
    }
    if (d.trId) {
      const cwiczenia = Object.entries(d.silownia || {}).map(([nazwa, serie]) => ({
        nazwa,
        // seria bez kg to ćwiczenie z ciężarem ciała; seria bez powtórzeń jeszcze nie jest zrobiona
        serie: (serie || []).filter((s) => s && num(s.powt) != null).map((s) => ({ kg: num(s.kg) ?? 0, powt: num(s.powt) })),
      })).filter((c) => c.serie.length);
      const t = { id: d.trId, typ: 'trening', data, zmieniono: d.trZmieniono || 0, cwiczenia };
      if (d.bieg && (num(d.bieg.km) != null || num(d.bieg.min) != null)) t.bieg = { km: num(d.bieg.km) ?? 0, min: num(d.bieg.min) ?? 0 };
      w[d.trId] = t;
    }
    // treningi scalone w inny (scalTrening): na serwerze mają zniknąć, nie wisieć jako drugi trening dnia
    for (const id of d.trStare || []) w[id] = { id, typ: 'trening', data, zmieniono: d.trZmieniono || Date.now(), usuniety: true };
  }
  for (const [data, m] of Object.entries(D.wagaMeta || {})) {
    const baza = { id: m.id, typ: 'waga', data, zmieniono: m.zmieniono || 0 };
    if (D.waga[data] == null) w[m.id] = { ...baza, usuniety: true };
    else if (num(D.waga[data]) >= 20 && num(D.waga[data]) <= 400) w[m.id] = { ...baza, kg: num(D.waga[data]) };
  }
  return w;
}

// ---------- zmiany lokalne ----------

function doKolejki(id) {
  if (!S.kolejka.includes(id)) S.kolejka.push(id);
  S.odrzucone = (S.odrzucone || []).filter((x) => x !== id); // poprawiony wpis dostaje drugą szansę
  zapiszSync();
  zaplanujSync();
}

function zmianaPosilku(j) {
  j.id ??= noweId();
  j.zmieniono = Date.now();
  doKolejki(j.id);
}

function zmianaTreningu(iso) {
  const d = dzien(iso);
  d.trId ??= noweId();
  d.trZmieniono = Date.now();
  doKolejki(d.trId);
}

function zmianaWagi(iso) {
  D.wagaMeta ??= {};
  const m = (D.wagaMeta[iso] ??= { id: noweId() });
  m.zmieniono = Date.now();
  doKolejki(m.id);
}

// po podłączeniu serwera albo imporcie kopii wszystko lokalne idzie raz na serwer; serwer bierze nowsze
function wszystkoDoKolejki() {
  migrujId();
  S.kolejka = [...new Set([...S.kolejka, ...Object.keys(wpisyLokalne())])];
  zapiszSync();
}

// ---------- scalanie z serwera (last-write-wins po "zmieniono") ----------

function znajdzPosilek(id) {
  for (const d of Object.values(D.dni)) {
    const i = (d.jedzenie || []).findIndex((j) => j.id === id);
    if (i >= 0) return { lista: d.jedzenie, i, j: d.jedzenie[i] };
  }
  return null;
}

function zastosuj(w) {
  if (!w || !w.id || !w.data || typeof w.zmieniono !== 'number') return false;
  if (w.typ === 'posilek') {
    const lok = znajdzPosilek(w.id);
    if (lok && (lok.j.zmieniono || 0) >= w.zmieniono) return false;
    if (!lok && w.usuniety) return false;
    if (lok) lok.lista.splice(lok.i, 1);
    const j = w.usuniety
      ? { ...lok.j, zmieniono: w.zmieniono, usuniety: true }
      : { id: w.id, zmieniono: w.zmieniono, nazwa: w.nazwa, g: w.g ?? null, kcal: Number(w.kcal) || 0, b: Number(w.bialko) || 0, t: Number(w.tluszcz) || 0, w: Number(w.wegle) || 0, zrodlo: w.zrodlo || 'donna' };
    dzien(w.data).jedzenie.push(j);
  } else if (w.typ === 'trening') {
    const d = dzien(w.data);
    if ((d.trStare || []).includes(w.id)) return false;
    const zSerwera = {};
    if (!w.usuniety) for (const c of w.cwiczenia || []) zSerwera[c.nazwa] = (c.serie || []).map((s) => ({ kg: String(s.kg ?? ''), powt: String(s.powt ?? '') }));
    const biegSerwer = !w.usuniety && w.bieg ? { km: String(w.bieg.km ?? ''), min: String(w.bieg.min ?? '') } : null;
    if (d.trId && d.trId !== w.id && maTrening(d)) return scalTrening(d, w, zSerwera, biegSerwer);
    if ((d.trZmieniono || 0) >= w.zmieniono) return false;
    d.silownia = zSerwera;
    d.bieg = biegSerwer;
    d.trId = w.id;
    d.trZmieniono = w.zmieniono;
  } else if (w.typ === 'waga') {
    D.wagaMeta ??= {};
    const m = D.wagaMeta[w.data];
    if (m && (m.zmieniono || 0) >= w.zmieniono) return false;
    if (w.usuniety) delete D.waga[w.data];
    else D.waga[w.data] = Number(w.kg);
    if (m && m.id !== w.id) S.kolejka = S.kolejka.filter((id) => id !== m.id);
    D.wagaMeta[w.data] = { id: w.id, zmieniono: w.zmieniono };
  } else return false;
  // serwer ma nowszą wersję, więc lokalna z kolejki już nic nie wnosi
  S.kolejka = S.kolejka.filter((id) => id !== w.id);
  return true;
}

// Telefon trzyma jeden trening na dzień. Gdy z serwera przychodzi inny trening na ten sam dzień
// (np. Donna dopisała go z CLI), nie podmieniamy lokalnego, tylko scalamy ćwiczenia pod id z serwera:
// przy tym samym ćwiczeniu wygrywa nowsza strona. Stare lokalne id idzie na serwer jako usunięte,
// żeby nie zostały tam dwa treningi, a scalony wynik wraca na serwer jako nowsza wersja.
function scalTrening(d, w, zSerwera, biegSerwer) {
  const lokalnyNowszy = (d.trZmieniono || 0) > w.zmieniono;
  const [stare, nowe] = lokalnyNowszy ? [zSerwera, d.silownia || {}] : [d.silownia || {}, zSerwera];
  d.silownia = { ...stare, ...nowe };
  d.bieg = (lokalnyNowszy ? d.bieg || biegSerwer : biegSerwer || d.bieg) || null;
  d.trStare = [...new Set([...(d.trStare || []), d.trId])];
  S.kolejka = S.kolejka.filter((id) => id !== d.trId);
  doKolejki(d.trId);
  d.trId = w.id;
  d.trZmieniono = Math.max(Date.now(), w.zmieniono + 1);
  doKolejki(w.id);
  return true;
}

// ---------- wymiana z serwerem ----------

let trwa = false, ponow = false, zwlokaSync;

function zaplanujSync() {
  clearTimeout(zwlokaSync);
  zwlokaSync = setTimeout(synchronizuj, 1500);
}

async function zapytanie(sciezka, opcje = {}) {
  const { serwer, token } = ustawienia();
  const r = await fetch(serwer + sciezka, { ...opcje, cache: 'no-store', headers: { ...(opcje.headers || {}), Authorization: `Bearer ${token}` } });
  if (!r.ok) {
    const blad = await r.json().then((j) => j?.blad, () => '');
    throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status, blad: String(blad || '') });
  }
  return r.json();
}

// Worker odrzuca całą paczkę, gdy jeden wpis nie przejdzie walidacji ("wpis 3: zla seria").
// Taki wpis odkładamy na bok (zostaje lokalnie, wraca do kolejki po edycji) i wysyłamy resztę,
// inaczej jedna literówka w serii blokowałaby synchronizację na zawsze.
async function wyslijPaczke(paczka) {
  for (;;) {
    try {
      if (paczka.length) await zapytanie('/wpisy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ wpisy: paczka }) });
      return;
    } catch (e) {
      const m = e.status === 400 && /^wpis (\d+):/.exec(e.blad);
      if (!m || !paczka[m[1]]) throw e;
      const [zly] = paczka.splice(Number(m[1]), 1);
      S.odrzucone = [...new Set([...(S.odrzucone || []), zly.id])];
    }
  }
}

async function synchronizuj() {
  const { serwer, token } = ustawienia();
  if (!serwer || !token) return null;
  if (trwa) { ponow = true; return null; }
  if (navigator.onLine === false) {
    S.stan = 'offline';
    zapiszSync();
    pokazStanSync();
    return null;
  }
  trwa = true;
  let zmienione = 0;
  try {
    migrujId();
    let lokalne = wpisyLokalne();
    const wyslane = {};
    const doWyslania = S.kolejka.map((id) => lokalne[id]).filter(Boolean);
    let bladWysylki = null;
    try {
      for (let i = 0; i < doWyslania.length; i += PACZKA) {
        const paczka = doWyslania.slice(i, i + PACZKA);
        await wyslijPaczke(paczka);
        paczka.forEach((w) => (wyslane[w.id] = w.zmieniono));
      }
    } catch (e) {
      if (e.status === 401 || !e.status) throw e;
      bladWysylki = e; // błąd serwera przy wysyłce nie blokuje pobrania posiłków od Donny
    }
    // co zmieniło się w trakcie wysyłki, zostaje w kolejce na następny raz
    lokalne = wpisyLokalne();
    S.kolejka = S.kolejka.filter((id) => lokalne[id] && lokalne[id].zmieniono !== wyslane[id] && !S.odrzucone.includes(id));

    const odp = await zapytanie(`/wpisy?od=${S.znacznik || 0}`);
    for (const w of odp.wpisy || []) if (zastosuj(w)) zmienione++;
    if (typeof odp.teraz === 'number') S.znacznik = odp.teraz;
    if (zmienione) zapisz();
    S.ostatnio = Date.now();
    S.stan = bladWysylki ? `blad ${bladWysylki.status}` : 'ok';
  } catch (e) {
    S.stan = e.status === 401 ? 'token' : e.status ? `blad ${e.status}` : 'offline';
  } finally {
    trwa = false;
    zapiszSync();
  }
  // nie przerysowuj ekranu pod palcami, gdy ktoś właśnie wpisuje serię
  if (zmienione && !['INPUT', 'SELECT'].includes(document.activeElement?.tagName)) widoki[biezacy]();
  pokazStanSync();
  if (ponow) { ponow = false; synchronizuj(); }
  return S.stan;
}

function opisStanuSync() {
  const { serwer, token } = ustawienia();
  if (!serwer || !token) return 'Wyłączona. Dane są tylko na tym telefonie.';
  const czekaja = S.kolejka.length ? ` Czeka na wysłanie: ${S.kolejka.length}.` : '';
  const odrzucone = S.odrzucone?.length ? ` Serwer odrzucił wpisy z błędną wartością (${S.odrzucone.length}), popraw je, a pójdą ponownie.` : '';
  const kiedy = S.ostatnio ? new Date(S.ostatnio).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'jeszcze nie';
  const stan = { ok: 'Połączono.', offline: 'Brak połączenia, spróbuję, gdy wróci sieć.', token: 'Serwer odrzucił token. Sprawdź go.' }[S.stan] || (S.stan ? `Serwer zwrócił błąd (${S.stan.replace('blad ', '')}).` : '');
  return `${stan} Ostatnia synchronizacja: ${kiedy}.${czekaja}${odrzucone}`.trim();
}

function pokazStanSync() {
  const el = document.getElementById('s-stan');
  if (el) el.textContent = opisStanuSync();
}

window.addEventListener('online', synchronizuj);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && synchronizuj());
