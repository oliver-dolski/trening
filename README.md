# Trening

Aplikacja webowa (PWA) na iPhone'a: plan full body i bieżni, dziennik treningów, kalorie i makro.
Działa offline, dane trzyma w pamięci telefonu. Hosting: GitHub Pages.

Repo jest publiczne: żadnych tokenów, danych osobowych ani `account_id` w plikach.

## Synchronizacja i Donna

Telefon i Donna (Claude Code na Macu) wymieniają wpisy przez mały Cloudflare Worker z KV
(`worker/`). Aplikacja dalej zapisuje lokalnie, a synchronizuje się, gdy jest sieć.

### API

Każde zapytanie: nagłówek `Authorization: Bearer <token>`. Zły albo brak tokenu: `401`.
Przeglądarka z innej strony niż `https://oliver-dolski.github.io` dostaje `403`; curl bez
nagłówka `Origin` działa normalnie.

- `GET /wpisy?od=<ms>` zwraca `{wpisy:[...], teraz:<ms>}`: wpisy zapisane na serwerze po `od`.
  Następne pobranie robisz z `od = teraz` z poprzedniej odpowiedzi. `teraz` jest cofnięte
  o 60 s na spójność KV, więc część wpisów może przyjść drugi raz: klient robi upsert po `id`.
- `POST /wpisy` z `{wpisy:[...]}` (do 500 wpisów, do 256 KB) zwraca `{ok:true, zapisane:n}`.
  Wygrywa wpis z większym `zmieniono` (last-write-wins). Jeden błędny wpis odrzuca całą paczkę (`400`).

Wpis: `{id, typ, data:"RRRR-MM-DD", zmieniono:<ms>, usuniety?:true, ...pola typu}`.
Serwer dopisuje `odebrano` (czas serwera, po nim filtruje `od`) i wycina nieznane pola.
Usunięcie to wpis z `usuniety:true` (nagrobek), żeby drugi klient też się o nim dowiedział.

| typ | pola | skąd w aplikacji (`app.js`, `D.dni[data]`) |
|---|---|---|
| `posilek` | `nazwa, kcal, bialko, tluszcz?, wegle?, g?, zrodlo:"donna"\|"telefon"` | pozycja z `jedzenie[]`: `b` na `bialko`, `t` na `tluszcz`, `w` na `wegle`, `g` bez zmian |
| `trening` | `nazwa?, cwiczenia:[{nazwa, serie:[{kg, powt}]}], bieg?:{km, min}` | `silownia` (mapa nazwa ćwiczenia na serie) jako lista `cwiczenia`, `bieg` bez zmian; jeden wpis na dzień, inny trening z serwera na ten dzień telefon scala ze swoim, a stare id odsyła jako `usuniety` |
| `waga` | `kg` | `D.waga[data]` |

Liczby mogą przyjść jako tekst (`"72.5"`), tak jak trzyma je formularz; serwer zamienia je na liczby.
Zmiana daty wpisu to usunięcie starego i nowy wpis, bo wpisy leżą w kluczu miesiąca.

KV na planie Free ma 1000 zapisów dziennie, więc zamiast klucza na wpis jest klucz na miesiąc
(`m:RRRR-MM`) i `indeks` (miesiąc na czas ostatniego zapisu). Jeden POST to najwyżej 2-3 zapisy.

Znane ryzyko: KV nie ma transakcji, a POST to odczyt, zmiana i zapis całego miesiąca. Dwa POST-y
z różnych miejsc (telefon i Donna) w odstępie do ~60 s mogą się nadpisać i wpis z jednego zniknie
z serwera, choć klient uzna go za wysłany. Przy kilku zapisach dziennie to rzadkie; indeks bierze
najnowszy czas miesiąca, żeby przynajmniej nie cofał `od`. Pełna poprawka to przeniesienie zapisu
do Durable Object (jedna instancja szereguje zapisy) albo D1, co zmienia wdrożenie.

### Wdrożenie workera (jednorazowo, na Macu)

Wykonuje Oliver albo Donna po jego zgodzie. Potrzebny `npx wrangler` i konto Cloudflare.

1. `cd worker && npx wrangler login`
2. `npx wrangler kv namespace create DANE`, a zwrócone `id` wpisz do `worker/wrangler.toml`
   w miejsce `UZUPELNIJ_ID_KV`.
3. Wygeneruj token i zapisz go od razu do pliku Donny (krok niżej), potem ustaw sekret:
   `npx wrangler secret put TOKEN < ~/.config/trening/token`
4. `npx wrangler deploy`, adres `https://trening-sync.<konto>.workers.dev` zapisz w
   `~/.config/trening/url`.
5. Sprawdź z zewnątrz: `curl -s -o /dev/null -w '%{http_code}\n' <adres>/wpisy` daje `401`,
   a `narzedzia/donna.sh dzien` pokazuje pusty dzień.

### Token dla Donny

```
mkdir -p ~/.config/trening && chmod 700 ~/.config/trening
openssl rand -hex 32 > ~/.config/trening/token
chmod 600 ~/.config/trening/token
print 'https://trening-sync.<konto>.workers.dev' > ~/.config/trening/url
```

`donna.sh` odmawia pracy, gdy pliku nie ma albo ma inne uprawnienia niż `600`.
Adres można też podać zmienną `TRENING_URL`. Ten sam token Oliver wpisuje raz w Profilu aplikacji.

### Komendy

```
narzedzia/donna.sh posilek "Owsianka z odżywką i bananem" 620 38          # dziś
narzedzia/donna.sh posilek "Kurczak z ryżem" 750 55 2026-12-09            # inny dzień
narzedzia/donna.sh dzien [2026-12-09]        # posiłki dnia, suma kcal i białka, id wpisów
narzedzia/donna.sh bilans [7]                # kcal i białko z ostatnich dni
narzedzia/donna.sh treningi [5]              # ostatnie treningi z ciężarami
narzedzia/donna.sh trening-dodaj trening.json   # albo "-" i JSON na stdin
narzedzia/donna.sh usun <id>
```

JSON treningu (`id`, `data` i `zmieniono` dopisze skrypt; bez `data` bierze dziś):

```
{"nazwa": "Full body A", "data": "2026-12-14",
 "cwiczenia": [{"nazwa": "Przysiad", "serie": [{"kg": 80, "powt": 8}, {"kg": 80, "powt": 7}]}]}
```

### Testy

- `node narzedzia/test-worker.mjs`: worker bez sieci (auth, CORS, synchronizacja, walidacja, limit).
- CLI bez Cloudflare: `TOKEN=cos node narzedzia/serwer-lokalny.mjs 8787`, a w drugim oknie
  token `cos` w pliku z uprawnieniami 600 w katalogu z `TRENING_KONFIG` oraz
  `TRENING_URL=http://127.0.0.1:8787 narzedzia/donna.sh dzien`.
