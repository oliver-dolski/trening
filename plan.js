// Plan pod masę: full body pon/śr/pt, bieżnia wt/czw, weekend wolny. Każda sesja mieści się w godzinie (7:00-8:00).
// Zakres powtórzeń [od, do] napędza podwójną progresję: gdy wszystkie serie dojdą do "do", więcej kg.
// Każde ćwiczenie ma inne obciążenie w tygodniu: A ciężej (6-8), B średnio (8-12), C lżej i więcej powtórzeń (10-15).
// typ steruje skokiem ciężaru w progresja.js: 'dol' wielostawowe nóg +2,5 kg, 'gora' reszta z ciężarem
// (+1,25 poniżej 20 kg, inaczej +2,5; izolacje nóg też tu, bo małe mięśnie), 'bez' ciężar ciała, tylko powtórzenia.

const PLAN_SILOWY = {
  A: {
    nazwa: 'Full body A (ciężko)',
    cwiczenia: [
      { nazwa: 'Przysiad ze sztangą', typ: 'dol', serie: 4, powt: [6, 8], przerwa: 150 },
      { nazwa: 'Wyciskanie sztangi leżąc', typ: 'gora', serie: 4, powt: [6, 8], przerwa: 150 },
      { nazwa: 'Wiosłowanie sztangą w opadzie', typ: 'gora', serie: 3, powt: [6, 8], przerwa: 120 },
      { nazwa: 'Uginanie nóg leżąc', typ: 'gora', serie: 3, powt: [10, 12], przerwa: 75 },
      { nazwa: 'Unoszenie hantli bokiem', typ: 'gora', serie: 3, powt: [12, 15], przerwa: 60 },
    ],
  },
  B: {
    nazwa: 'Full body B (średnio)',
    cwiczenia: [
      { nazwa: 'Rumuński martwy ciąg', typ: 'dol', serie: 3, powt: [8, 10], przerwa: 120 },
      { nazwa: 'Wyciskanie hantli na ławce skośnej', typ: 'gora', serie: 3, powt: [8, 12], przerwa: 90 },
      { nazwa: 'Podciąganie na drążku', typ: 'gora', serie: 4, powt: [6, 10], przerwa: 120 },
      { nazwa: 'Wykroki bułgarskie (na nogę)', typ: 'dol', serie: 3, powt: [8, 12], przerwa: 90 },
      { nazwa: 'Uginanie ramion z hantlami', typ: 'gora', serie: 3, powt: [10, 12], przerwa: 60 },
    ],
  },
  C: {
    nazwa: 'Full body C (lżej, więcej powtórzeń)',
    cwiczenia: [
      { nazwa: 'Wypychanie nóg na suwnicy', typ: 'dol', serie: 3, powt: [10, 15], przerwa: 90 },
      { nazwa: 'Wyciskanie hantli nad głowę siedząc', typ: 'gora', serie: 3, powt: [8, 12], przerwa: 90 },
      { nazwa: 'Ściąganie drążka wyciągu do klatki', typ: 'gora', serie: 3, powt: [10, 12], przerwa: 75 },
      { nazwa: 'Pompki na poręczach', typ: 'gora', serie: 3, powt: [8, 12], przerwa: 90 },
      { nazwa: 'Prostowanie ramion na wyciągu', typ: 'gora', serie: 2, powt: [12, 15], przerwa: 60 },
      { nazwa: 'Wznosy nóg w zwisie', typ: 'bez', serie: 2, powt: [10, 15], przerwa: 60 },
    ],
  },
};

// Dzień tygodnia JS (0 = niedziela) -> co jest w planie
const TYDZIEN = { 1: 'A', 2: 'bieg-wt', 3: 'B', 4: 'bieg-czw', 5: 'C', 6: 'wolne', 0: 'wolne' };

// Co 4. tydzień lżejszy: o jedną serię mniej w każdym ćwiczeniu, ten sam ciężar, krótszy bieg.
const TYDZIEN_LZEJSZY = (t) => t % 4 === 3;

// Bieżnia, 12 tygodni: wytrzymałość tlenowa pod piłkę w weekendy. Interwały oddają zrywy z meczu,
// spokojne biegi budują bazę. Nie dystans: przy masie długie biegi zjadają nadwyżkę.
// Najdłużej 40 minut, żeby z rozgrzewką i prysznicem zdążyć na 8:00. Nachylenie 1% oddaje bieg na zewnątrz.
// km to orientacyjny dystans do kalorii; wpisz faktyczny z bieżni.
const PLAN_BIEGOWY = [
  { wt: { km: 4.5, opis: '30 min w tempie rozmowy, nachylenie 1%' }, czw: { km: 5, opis: '30 min spokojnie + 5 x 20 s szybciej (1 min marszu)' } },
  { wt: { km: 5, opis: '5 min rozgrzewki, 6 x 1 min szybko / 2 min truchtu, 5 min schłodzenia' }, czw: { km: 5.5, opis: '35 min w tempie rozmowy' } },
  { wt: { km: 5, opis: '5 min rozgrzewki, 3 x 5 min w tempie progowym (2 min truchtu), 5 min schłodzenia' }, czw: { km: 6, opis: '35 min spokojnie, ostatnie 5 min żwawiej' } },
  { wt: { km: 4, opis: 'Tydzień lżejszy: 25 min w tempie rozmowy' }, czw: { km: 4, opis: 'Tydzień lżejszy: 25 min spokojnie' } },
  { wt: { km: 5.5, opis: '5 min rozgrzewki, 8 x 1 min szybko / 1,5 min truchtu, 5 min schłodzenia' }, czw: { km: 6, opis: '40 min w tempie rozmowy' } },
  { wt: { km: 5.5, opis: '5 min rozgrzewki, 2 x 8 min w tempie progowym (2 min truchtu), 5 min schłodzenia' }, czw: { km: 6, opis: '40 min spokojnie' } },
  { wt: { km: 5.5, opis: '5 min rozgrzewki, 6 x 90 s pod górę 5% (90 s marszu), 5 min schłodzenia' }, czw: { km: 6.5, opis: '40 min spokojnie, ostatnie 5 min żwawiej' } },
  { wt: { km: 4, opis: 'Tydzień lżejszy: 25 min w tempie rozmowy' }, czw: { km: 4.5, opis: 'Tydzień lżejszy: 30 min spokojnie' } },
  { wt: { km: 6, opis: '5 min rozgrzewki, 5 x 2 min szybko / 2 min truchtu, 5 min schłodzenia' }, czw: { km: 6.5, opis: '40 min w tempie rozmowy' } },
  { wt: { km: 6, opis: '5 min rozgrzewki, 20 min ciągłe w tempie progowym, 5 min schłodzenia' }, czw: { km: 6.5, opis: '40 min spokojnie' } },
  { wt: { km: 6, opis: '5 min rozgrzewki, 8 x 90 s pod górę 5% (90 s marszu), 5 min schłodzenia' }, czw: { km: 7, opis: '40 min spokojnie, ostatnie 10 min żwawiej' } },
  { wt: { km: 4, opis: 'Tydzień lżejszy: 25 min w tempie rozmowy' }, czw: { km: 4.5, opis: 'Tydzień lżejszy: 30 min spokojnie' } },
];

// Start nowego planu (zlecenie z 10.12.2026). Profil ze starszą datą startu przesuwa się na ten dzień.
const START_PLANU = '2026-12-14';
const CEL_WAGI = 75;
