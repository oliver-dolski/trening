// Podwójna progresja jako czysta funkcja: bez DOM i bez localStorage, żeby dało się ją testować
// na danych przykładowych. Wejście: ćwiczenie z planu i historia sesji od najnowszej.
//   cw: { serie, powt: [od, do], typ: 'dol' | 'gora' | 'bez' }
//   historia: [{ serie: [{ kg, powt }], lzej }] (sesje przed dzisiejszą, najnowsza pierwsza)
//   lzej: czy dzisiejszy tydzień jest lżejszy
// Wyjście: { kg, powt, tekst } albo { kg: null, tekst } przy pierwszym razie.

const SKOK = { dol: 2.5, gora: 2.5, bez: 0 };
const SKOK_MALY = 1.25; // górne poniżej 20 kg: 2,5 kg to za duży procent ciężaru
const SPADEK_DELOAD = 0.1; // dwa spadki z rzędu: 10% w dół

const liczbaPl = (x) => String(Math.round(x * 100) / 100).replace('.', ',');

// tylko serie z wpisanym ciężarem i powtórzeniami; ćwiczenie z ciężarem ciała może mieć kg 0
function serieSesji(s) {
  return (s?.serie || [])
    .map((x) => ({ kg: Number(String(x?.kg ?? '').replace(',', '.')), powt: Number(x?.powt), pusteKg: x?.kg === '' || x?.kg == null }))
    .filter((x) => Number.isFinite(x.powt) && x.powt > 0 && Number.isFinite(x.kg))
    .map((x) => ({ kg: x.pusteKg ? null : x.kg, powt: x.powt }));
}

// puste kg to zwykle przyjęty bez przepisywania ciężar z propozycji, a nie 0 kg: bierzemy ciężar
// roboczy najbliższej starszej sesji z wpisanym kg (brak takiej: 0, ćwiczenie z ciężarem ciała)
function uzupelnijKg(historia) {
  const wynik = [];
  let znany = 0;
  for (const s of [...(historia || [])].reverse()) {
    const serie = serieSesji(s).map((x) => ({ kg: x.kg ?? znany, powt: x.powt }));
    if (serie.length) znany = Math.max(...serie.map((x) => x.kg));
    wynik.unshift({ ...s, serie });
  }
  return wynik;
}

// ciężar roboczy sesji to najcięższa seria, powtórzenia liczone tylko z serii na tym ciężarze
function opis(s) {
  const serie = serieSesji(s);
  if (!serie.length) return null;
  const kg = Math.max(...serie.map((x) => x.kg));
  const robocze = serie.filter((x) => x.kg === kg);
  return { kg, powt: robocze.map((x) => x.powt), suma: robocze.reduce((a, x) => a + x.powt, 0) };
}

// spadek: najsłabsza seria poniżej dołu zakresu albo na tym samym ciężarze mniej powtórzeń niż poprzednio
function spadek(teraz, wczesniej, od) {
  if (!teraz) return false;
  if (Math.min(...teraz.powt) < od) return true;
  return !!wczesniej && wczesniej.kg === teraz.kg && teraz.suma < wczesniej.suma;
}

function zaokraglij(kg, krok) {
  return Math.max(0, Math.round(kg / krok) * krok);
}

function progresja(cw, historia, lzej) {
  historia = uzupelnijKg(historia);
  const [od, doG] = cw.powt;
  // lżejszy tydzień ma serię mniej i ten sam ciężar, więc nie mówi nic o progresji: pomijamy go w ocenie
  const sesje = (historia || []).filter((s) => !s.lzej).map(opis).filter(Boolean);
  const ost = sesje[0];
  if (!ost) {
    const zLekkiego = (historia || []).map(opis).find(Boolean);
    if (zLekkiego) return { kg: zLekkiego.kg, powt: od, tekst: `Ostatnio tylko tydzień lżejszy: ${liczbaPl(zLekkiego.kg)} kg, zrób pełne serie.` };
    return { kg: null, powt: null, tekst: 'Pierwszy raz: dobierz ciężar na ~2 powtórzenia zapasu.' };
  }
  const powtTekst = ost.powt.join('/');
  if (lzej) return { kg: ost.kg, powt: od, tekst: `Tydzień lżejszy: ${liczbaPl(ost.kg)} kg jak ostatnio, bez progresji.` };

  const komplet = ost.powt.length >= cw.serie;
  if (komplet && ost.powt.every((p) => p >= doG)) {
    if (cw.typ === 'bez' || !SKOK[cw.typ]) return { kg: ost.kg, powt: doG, tekst: `Wszystkie serie ${powtTekst} na górze zakresu: dołóż obciążenie albo zwolnij tempo ruchu.` };
    const skok = cw.typ === 'gora' && ost.kg < 20 ? SKOK_MALY : SKOK[cw.typ];
    return { kg: ost.kg + skok, powt: od, tekst: `Wszystkie serie ${powtTekst} na górze zakresu (${doG}) -> +${liczbaPl(skok)} kg.` };
  }

  if (spadek(ost, sesje[1], od)) {
    if (spadek(sesje[1], sesje[2], od)) {
      const kg = zaokraglij(ost.kg * (1 - SPADEK_DELOAD), cw.typ === 'dol' ? 2.5 : SKOK_MALY);
      return { kg, powt: od, tekst: `Dwa spadki z rzędu (${powtTekst}) -> -10%, odbuduj powtórzenia.` };
    }
    return { kg: ost.kg, powt: od, tekst: `Spadek (${powtTekst}) -> powtórz ${liczbaPl(ost.kg)} kg.` };
  }

  const cel = Math.min(doG, Math.max(od, Math.min(...ost.powt) + 1));
  const brak = komplet ? '' : `, ${ost.powt.length} z ${cw.serie} serii`;
  return { kg: ost.kg, powt: cel, tekst: `Ostatnio ${liczbaPl(ost.kg)} kg x ${powtTekst}${brak} -> ten sam ciężar, +1 powtórzenie.` };
}
