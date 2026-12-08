// Plan treningowy: full body pon/śr/pt, bieg wt/czw, weekend wolny.
// Zakres powtórzeń [od, do] napędza podwójną progresję: gdy wszystkie serie dojdą do "do", więcej kg.

const PLAN_SILOWY = {
  A: {
    nazwa: 'Full body A',
    cwiczenia: [
      { nazwa: 'Przysiad ze sztangą', serie: 4, powt: [5, 8], krok: 5, przerwa: 180 },
      { nazwa: 'Wyciskanie sztangi leżąc', serie: 4, powt: [6, 8], krok: 2.5, przerwa: 150 },
      { nazwa: 'Wiosłowanie sztangą w opadzie', serie: 3, powt: [8, 10], krok: 2.5, przerwa: 120 },
      { nazwa: 'Wyciskanie hantli nad głowę siedząc', serie: 3, powt: [8, 10], krok: 2, przerwa: 90 },
      { nazwa: 'Uginanie nóg leżąc', serie: 3, powt: [10, 12], krok: 2.5, przerwa: 75 },
      { nazwa: 'Plank (sekundy)', serie: 3, powt: [40, 60], krok: 0, przerwa: 60 },
    ],
  },
  B: {
    nazwa: 'Full body B',
    cwiczenia: [
      { nazwa: 'Martwy ciąg', serie: 3, powt: [4, 6], krok: 5, przerwa: 180 },
      { nazwa: 'Wyciskanie hantli na ławce skośnej', serie: 3, powt: [8, 10], krok: 2, przerwa: 120 },
      { nazwa: 'Podciąganie na drążku', serie: 4, powt: [6, 10], krok: 2.5, przerwa: 120 },
      { nazwa: 'Wykroki bułgarskie (na nogę)', serie: 3, powt: [8, 10], krok: 2, przerwa: 90 },
      { nazwa: 'Unoszenie hantli bokiem', serie: 3, powt: [12, 15], krok: 1, przerwa: 60 },
      { nazwa: 'Uginanie ramion ze sztangą', serie: 3, powt: [10, 12], krok: 2.5, przerwa: 60 },
    ],
  },
  C: {
    nazwa: 'Full body C',
    cwiczenia: [
      { nazwa: 'Przysiad przedni lub hack', serie: 3, powt: [8, 10], krok: 5, przerwa: 150 },
      { nazwa: 'Wyciskanie żołnierskie', serie: 4, powt: [6, 8], krok: 2.5, przerwa: 150 },
      { nazwa: 'Wiosłowanie hantlem jednorącz', serie: 3, powt: [8, 12], krok: 2, przerwa: 90 },
      { nazwa: 'Rumuński martwy ciąg', serie: 3, powt: [8, 10], krok: 5, przerwa: 120 },
      { nazwa: 'Pompki na poręczach', serie: 3, powt: [8, 12], krok: 2.5, przerwa: 90 },
      { nazwa: 'Wznosy nóg w zwisie', serie: 3, powt: [10, 15], krok: 0, przerwa: 60 },
    ],
  },
};

// Dzień tygodnia JS (0 = niedziela) -> co jest w planie
const TYDZIEN = { 1: 'A', 2: 'bieg-wt', 3: 'B', 4: 'bieg-czw', 5: 'C', 6: 'wolne', 0: 'wolne' };

// 12 tygodni od bazy 10 km. Bez weekendowego długiego biegu najdłuższy bieg jest w czwartek.
// Co 4. tydzień lżejszy, żeby organizm nadążył z adaptacją przy jednoczesnej siłowni i nadwyżce kalorii.
// Tempo opisowe: "rozmowa" = da się mówić pełnymi zdaniami, "próg" = da się powiedzieć kilka słów.
const PLAN_BIEGOWY = [
  { wt: { km: 6, opis: '6 km w tempie rozmowy + 6 x 20 s przebieżki' }, czw: { km: 8, opis: '8 km spokojnie, w tempie rozmowy' } },
  { wt: { km: 7, opis: '2 km rozgrzewki, 2 x 10 min w tempie progowym (2 min truchtu przerwy), 1 km schłodzenia' }, czw: { km: 9, opis: '9 km spokojnie' } },
  { wt: { km: 7, opis: '2 km rozgrzewki, 6 x 400 m szybko (200 m truchtu), 2 km schłodzenia' }, czw: { km: 11, opis: '11 km spokojnie' } },
  { wt: { km: 5, opis: 'Tydzień lżejszy: 5 km w tempie rozmowy' }, czw: { km: 8, opis: 'Tydzień lżejszy: 8 km spokojnie' } },
  { wt: { km: 8, opis: '2 km rozgrzewki, 3 x 8 min w tempie progowym (2 min truchtu), 2 km schłodzenia' }, czw: { km: 12, opis: '12 km spokojnie' } },
  { wt: { km: 8, opis: '2 km rozgrzewki, 5 x 800 m szybko (400 m truchtu), 2 km schłodzenia' }, czw: { km: 13, opis: '13 km spokojnie, ostatnie 2 km żwawiej' } },
  { wt: { km: 9, opis: '2 km rozgrzewki, 25 min ciągłe w tempie progowym, 2 km schłodzenia' }, czw: { km: 15, opis: '15 km spokojnie, picie co 5 km' } },
  { wt: { km: 6, opis: 'Tydzień lżejszy: 6 km w tempie rozmowy + przebieżki' }, czw: { km: 10, opis: 'Tydzień lżejszy: 10 km spokojnie' } },
  { wt: { km: 9, opis: '2 km rozgrzewki, 4 x 1 km szybko (400 m truchtu), 2 km schłodzenia' }, czw: { km: 16, opis: '16 km spokojnie' } },
  { wt: { km: 10, opis: '2 km rozgrzewki, 2 x 15 min w tempie progowym (3 min truchtu), 2 km schłodzenia' }, czw: { km: 18, opis: '18 km spokojnie, żel lub banan po 10 km' } },
  { wt: { km: 10, opis: '2 km rozgrzewki, 6 x 800 m szybko (400 m truchtu), 2 km schłodzenia' }, czw: { km: 19, opis: '19 km spokojnie' } },
  { wt: { km: 7, opis: 'Tydzień lżejszy: 7 km w tempie rozmowy' }, czw: { km: 12, opis: 'Tydzień lżejszy: 12 km spokojnie' } },
];
