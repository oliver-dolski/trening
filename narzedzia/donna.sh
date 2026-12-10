#!/bin/zsh
# Donna (Claude Code na Macu) zapisuje i czyta dziennik przez worker synchronizacji.
# Token: ~/.config/trening/token (chmod 600). Adres: TRENING_URL albo ~/.config/trening/url.
# Instrukcja i przykłady: README.md, sekcja "Synchronizacja i Donna".
set -eu

KONFIG="${TRENING_KONFIG:-$HOME/.config/trening}"
PLIK_TOKENU="$KONFIG/token"

blad() { print -u2 -- "donna.sh: $*"; exit 1; }

uzycie() {
  cat <<'TXT'
Użycie: narzedzia/donna.sh <komenda> [argumenty]
  posilek "opis" kcal bialko [RRRR-MM-DD]   dopisz posiłek (domyślnie dziś)
  dzien [RRRR-MM-DD]                         posiłki dnia i suma kcal, białka
  bilans [dni]                               kcal i białko dzień po dniu (domyślnie 7)
  treningi [n]                               ostatnie treningi z ciężarami (domyślnie 5)
  trening-dodaj <plik.json|->                dodaj trening z JSON (pola w README)
  usun <id>                                  usuń wpis (id z "dzien" albo "treningi")
TXT
  exit 1
}

[[ -f "$PLIK_TOKENU" ]] || blad "brak tokenu w $PLIK_TOKENU (instrukcja w README.md)"
uprawnienia=$(stat -f %Lp "$PLIK_TOKENU" 2>/dev/null || stat -c %a "$PLIK_TOKENU")
[[ "$uprawnienia" == 600 ]] || blad "token ma uprawnienia $uprawnienia, wymagane 600: chmod 600 $PLIK_TOKENU"
TOKEN=$(tr -d '[:space:]' < "$PLIK_TOKENU")
[[ -n "$TOKEN" ]] || blad "pusty token w $PLIK_TOKENU"

URL="${TRENING_URL:-}"
[[ -z "$URL" && -f "$KONFIG/url" ]] && URL=$(tr -d '[:space:]' < "$KONFIG/url")
[[ -n "$URL" ]] || blad "brak adresu workera: TRENING_URL albo $KONFIG/url"
URL="${URL%/}"

TMP=$(mktemp -d "${TMPDIR:-/tmp}/donna.XXXXXX")
trap 'rm -rf "$TMP"' EXIT

# Token idzie do curla przez stdin (-K -), żeby nie było go w `ps`.
api() {
  local metoda=$1 sciezka=$2 body=${3:-}
  local args=(-sS -X "$metoda" -o "$TMP/odp" -w '%{http_code}' -K -)
  [[ -n "$body" ]] && args+=(-H 'Content-Type: application/json' --data-binary "@$body")
  local kod
  kod=$(print -r -- "header = \"Authorization: Bearer $TOKEN\"" | curl "${args[@]}" "$URL$sciezka") || blad "brak połączenia z $URL"
  [[ "$kod" == 200 ]] || blad "serwer odpowiedział $kod: $(cat "$TMP/odp")"
  cat "$TMP/odp"
}

dzis() { date +%Y-%m-%d; }
sprawdz_date() { [[ "$1" =~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' ]] || blad "data ma być RRRR-MM-DD: $1"; }
sprawdz_liczbe() { [[ "$1" =~ '^[0-9]+([.,][0-9]+)?$' ]] || blad "$2 ma być liczbą: $1"; }
teraz_ms() { python3 -c 'import time; print(int(time.time()*1000))'; }
nowe_id() { uuidgen | tr '[:upper:]' '[:lower:]'; }

# Wszystkie wpisy, bez usuniętych, jako JSON do dalszej obróbki w python3.
wszystkie() { api GET "/wpisy?od=0" > "$TMP/wszystkie.json"; }

[[ $# -ge 1 ]] || uzycie
komenda=$1; shift

case "$komenda" in
  posilek)
    [[ $# -ge 3 ]] || uzycie
    opis=$1 kcal=${2/,/.} bialko=${3/,/.} data=${4:-$(dzis)}
    sprawdz_liczbe "$kcal" kcal; sprawdz_liczbe "$bialko" bialko; sprawdz_date "$data"
    id=$(nowe_id)
    OPIS="$opis" python3 -c '
import json, os, sys
id, data, kcal, bialko, ms, plik = sys.argv[1:]
w = {"id": id, "typ": "posilek", "data": data, "zmieniono": int(ms), "nazwa": os.environ["OPIS"],
     "kcal": round(float(kcal)), "bialko": float(bialko), "zrodlo": "donna"}
json.dump({"wpisy": [w]}, open(plik, "w"), ensure_ascii=False)
' "$id" "$data" "$kcal" "$bialko" "$(teraz_ms)" "$TMP/body.json"
    api POST /wpisy "$TMP/body.json" > /dev/null
    print -- "zapisano: $opis, $(printf %.0f "$kcal") kcal, białko $bialko g, $data (id $id)"
    ;;
  dzien)
    data=${1:-$(dzis)}; sprawdz_date "$data"
    wszystkie
    python3 -c '
import json, sys
data = sys.argv[2]
w = [x for x in json.load(open(sys.argv[1]))["wpisy"] if x["typ"] == "posilek" and x["data"] == data and not x.get("usuniety")]
w.sort(key=lambda x: x["zmieniono"])
print("%s: %d posiłków" % (data, len(w)))
for x in w:
    print("  %5d kcal  %5g g B  %s  [%s, %s]" % (x["kcal"], x["bialko"], x["nazwa"], x["zrodlo"], x["id"]))
print("suma: %d kcal, białko %g g" % (sum(x["kcal"] for x in w), sum(x["bialko"] for x in w)))
' "$TMP/wszystkie.json" "$data"
    ;;
  bilans)
    dni=${1:-7}; [[ "$dni" =~ '^[0-9]+$' ]] || blad "dni ma być liczbą"
    wszystkie
    python3 -c '
import json, sys, datetime
dni = int(sys.argv[2])
dzis = datetime.date.today()
w = [x for x in json.load(open(sys.argv[1]))["wpisy"] if x["typ"] == "posilek" and not x.get("usuniety")]
for i in range(dni - 1, -1, -1):
    d = (dzis - datetime.timedelta(days=i)).isoformat()
    p = [x for x in w if x["data"] == d]
    print("%s  %5d kcal  %6.1f g białka  (%d posiłków)" % (d, sum(x["kcal"] for x in p), sum(x["bialko"] for x in p), len(p)))
' "$TMP/wszystkie.json" "$dni"
    ;;
  treningi)
    n=${1:-5}; [[ "$n" =~ '^[0-9]+$' ]] || blad "n ma być liczbą"
    wszystkie
    python3 -c '
import json, sys
n = int(sys.argv[2])
w = [x for x in json.load(open(sys.argv[1]))["wpisy"] if x["typ"] == "trening" and not x.get("usuniety")]
w.sort(key=lambda x: (x["data"], x["zmieniono"]), reverse=True)
if not w: print("brak treningów")
for t in w[:n]:
    print("%s  %s  [%s]" % (t["data"], t.get("nazwa", "trening"), t["id"]))
    for c in t["cwiczenia"]:
        print("  %s: %s" % (c["nazwa"], ", ".join("%g kg x %g" % (s["kg"], s["powt"]) for s in c["serie"])))
    if t.get("bieg"): print("  bieg: %g km w %g min" % (t["bieg"]["km"], t["bieg"]["min"]))
' "$TMP/wszystkie.json" "$n"
    ;;
  trening-dodaj)
    [[ $# -eq 1 ]] || uzycie
    if [[ "$1" == - ]]; then cat > "$TMP/we.json"; else [[ -f "$1" ]] || blad "nie ma pliku $1"; cp "$1" "$TMP/we.json"; fi
    python3 -c '
import json, sys, datetime
t = json.load(open(sys.argv[1]))
if not isinstance(t, dict) or not isinstance(t.get("cwiczenia"), list): sys.exit("donna.sh: JSON ma mieć pole cwiczenia: [{nazwa, serie:[{kg, powt}]}]")
t["typ"] = "trening"
t.setdefault("id", sys.argv[2])
t.setdefault("data", datetime.date.today().isoformat())
t["zmieniono"] = int(sys.argv[3])
json.dump({"wpisy": [t]}, open(sys.argv[4], "w"), ensure_ascii=False)
print(t["id"], t["data"])
' "$TMP/we.json" "$(nowe_id)" "$(teraz_ms)" "$TMP/body.json" > "$TMP/opis"
    api POST /wpisy "$TMP/body.json" > /dev/null
    read -r id data < "$TMP/opis"
    print -- "zapisano trening $data (id $id)"
    ;;
  usun)
    [[ $# -eq 1 ]] || uzycie
    wszystkie
    python3 -c '
import json, sys
w = [x for x in json.load(open(sys.argv[1]))["wpisy"] if x["id"] == sys.argv[2] and not x.get("usuniety")]
if not w: sys.exit("donna.sh: nie ma wpisu " + sys.argv[2])
x = w[0]
json.dump({"wpisy": [{"id": x["id"], "typ": x["typ"], "data": x["data"], "zmieniono": int(sys.argv[3]), "usuniety": True}]}, open(sys.argv[4], "w"))
print(x["typ"], x["data"], x.get("nazwa", ""))
' "$TMP/wszystkie.json" "$1" "$(teraz_ms)" "$TMP/body.json" > "$TMP/opis"
    api POST /wpisy "$TMP/body.json" > /dev/null
    print -- "usunięto: $(cat "$TMP/opis")"
    ;;
  *) uzycie ;;
esac
