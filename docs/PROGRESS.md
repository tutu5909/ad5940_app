# Postęp prac

Najnowszy wpis na górze. Każdy wpis: data, co zrobione, co dalej, co niepewne.

## 2026-12-25: A10 piki i krzywa kalibracyjna
**Zrobione:**
- Panel „Piki” przy CV, DPV i SWV: potencjał, wysokość, pole albo ładunek, a w CV także ΔEp, E½ i stosunek pików (A-043 … A-046).
- Granice piku można przeciągać na wykresie, wpisać albo przesuwać strzałkami; można też dodać lub usunąć pik i zmienić linię bazową.
- Krzywa kalibracyjna z pomiarów z wpisanym stężeniem: prosta, R², LOD i LOQ ze wzorem, odczyt stężenia próbki.
- Piki są w JSON, na PNG i w osobnym CSV. CSV pomiaru bez zmian.
- Testy na krzywych symulowanych o znanym wyniku (`tools/peaks-reference.py`) i na 800 krzywych bez pików. `smoke-demo` przechodzi całą drogę w przeglądarce.

**Co dalej:** nic zaplanowanego w ROADMAP.

**Niepewne:** wykrywanie sprawdzone tylko na danych symulowanych. Po uruchomieniu płytki trzeba je porównać z prawdziwym ferri/ferrocyjankiem.

## 2026-12-25: A9 analiza EIS
**Zrobione:**
- Dopasowanie obwodu zastępczego i test Lin-KK (`src/analysis/`, czyste funkcje, bez nowych zależności), panel „Analiza EIS” tylko przy pomiarze EIS (A-038 … A-042).
- Krzywa na Nyquiście i Bodem, wynik do skopiowania, w JSON, na PNG i w osobnym CSV. CSV pomiaru bez zmian.
- Demo z celką Randlesa oddaje 100 Ω, 10 kΩ i 100 nF z błędem poniżej 0,2 %.
- Pusty wykres EIS: tekst nie nachodzi na oś, Bode ma obie osie. Przy okazji: legenda Bodego nie jest ucinana, a oś fazy nadąża za danymi.
- Testy: 800 w Vitest (nowe: 8 widm porównanych z impedance.py, rozrzut 60 powtórzeń, dryf, pojedyncze złe punkty, pliki). `smoke-demo` sprawdza też dopasowanie w trakcie innego pomiaru.

**Co dalej:** A10, piki i krzywa kalibracyjna.

**Niepewne:** progi ostrzeżeń (30 % błędu, 1 % w Lin-KK) są sprawdzone na danych syntetycznych, nie na prawdziwej płytce. Po jej uruchomieniu warto je porównać z rzeczywistym szumem.

## 2026-12-21: nowy adres aplikacji, link do strony produktu
**Zrobione:**
- Aplikacja jest pod https://app.potentiostat.wavecross.eu, a https://potentiostat.wavecross.eu to strona produktu (A-037). Nowy adres jest w README, w obu instrukcjach i w `public/CNAME`; w aplikacji nie było starego adresu.
- Link „Strona produktu” w stopce i w panelu „O urządzeniu” (PL: strona główna, EN: `/en/`).
- Q-A09 (EIS przy OCP w firmware) zaakceptowane do zrobienia po testach płytki rev A. Firmware bez zmian.

**Niepewne:** ustawienie domeny w Settings → Pages sprawdziłem tylko pośrednio (aplikacja odpowiada pod nowym adresem z serwera GitHub). Pod API ustawień Pages nie mam dostępu.

## 2026-12-20: A8 prostszy interfejs
**Zrobione:**
- Dwa tryby (⚙ Ustawienia, zapamiętane): **prosty** (domyślny) i **zaawansowany** z zakładkami Pomiary / Urządzenie / Serwis / Log, FW i SN na pasku i szczegółami RTIA pod Start (A-030).
- Trzy kolumny na jednym ekranie 1440×900: technika i parametry, duży wykres, lista pomiarów. Węższe okna: dwie albo jedna kolumna.
- Karty technik z rysunkiem przebiegu, pola z jednostką w środku, w prostym lista zakresów prądu i sekundy (A-032), „Więcej opcji”.
- Presety (test 10 kΩ, test Randlesa, ferri/ferro w KCl, EIS przy OCP, OCP 60 s) i „Zapisz jako własne…” (A-034). W demo preset przełącza celkę.
- EIS domyślnie „przy OCP”: OCP 10 s, potem EIS przy zmierzonym potencjale, po stronie aplikacji (A-033); propozycja do firmware Q-A09.
- Przewodnik pierwszego uruchomienia w 4 krokach, zrozumiałe komunikaty z „co zrobić” (A-035), motyw jasny/ciemny/systemowy (A-031), odczyt R z prostej po teście celki.
- Poprawka: Nyquist w równej skali od 0, półokrąg jest okrągły (A-036, błąd sprzed A8).
- Testy: 730 w Vitest (nowe: tryby, presety (też unikalne id przy zapisie w tej samej milisekundzie), komunikaty, sekundy i zakresy, sekwencja EIS przy OCP), `smoke-demo` i `smoke-simdev` (z firmware SIM) przechodzą. Nowe zrzuty i instrukcje PL/EN.

**Co dalej:** czekamy na płytki (lista „Do zrobienia, gdy przyjdą płytki” niżej). Przy okazji warto pokazać tryb prosty komuś z chemii i poprawić nazwy pól według jego uwag.

**Niepewne:** wartości presetu ferri/ferro (zakres potencjałów, ±1 mA) są typowe dla Ag/AgCl, ale nie sprawdzone na tej płytce. EIS przy OCP ma kilkadziesiąt ms przerwy między OCP a EIS.

## 2026-12-15: odczyt wartości na wykresie (prośba Miłosza)
**Zrobione:**
- Najechanie myszką na wykres pokazuje najbliższy punkt pomiaru: kółko, przerywane linie do osi, wartości na osiach i okienko z wartościami (A-029). Działa w CV/LSV/DPV/SWV, CA, OCP, Nyquist (z częstotliwością) i Bode (z fazą), także przy porównaniu kilku pomiarów i w trakcie pomiaru.
- Testy: wybór najbliższego punktu i formatowanie liczb (Vitest), a w przeglądarce odczyt na CV z celką 10 kΩ (I = E / 10 kΩ) i znikanie po zjechaniu z wykresu (`smoke-demo`).

**Niepewne:** nie sprawdzałem na ekranie dotykowym (odczyt używa zdarzeń wskaźnika, więc powinien działać po dotknięciu). Aplikacja i tak wymaga komputera do połączenia z płytką (Web Serial).

## 2026-12-15: instrukcja po angielsku; przerwa do przyjścia płytek
**Zrobione:**
- PR 7 (lista zainteresowanych) scalony, strona działa z formularzem.
- `docs/GUIDE.en.md`: instrukcja po angielsku ze zrzutami z trybu demo w `docs/img/en/` (`tools/screenshots.mjs --lang en`). Obie wersje mają nowy zrzut panelu „O urządzeniu” (14-about).
- Stopka aplikacji: link „Instrukcja obsługi” / „User guide” do wersji w bieżącym języku (A-028). README linkuje obie.

**Stan na przerwę:** etapy A1–A7 są zrobione i są na `main` oraz na https://potentiostat.wavecross.eu. Aplikacja działa z firmware SIM i w trybie demo. Z prawdziwą płytką nie była jeszcze uruchomiona.

**Do zrobienia, gdy przyjdą płytki:**
1. Uruchomienie płytki według `ad5940_firmware/docs/BRINGUP.md`.
2. Połączenie przez prawdziwe USB w Chrome/Edge (Windows, macOS, Linux): czy po otwarciu portu przychodzi `hello` (DTR), czy działają restart i powrót portu po „Restart do bootloadera”.
3. Kalibracja RTIA z panelu „Kalibracja i serwis” i pomiary na sztucznej celce (porównanie z trybem demo).
4. Nowe wydanie firmware i `node tools/publish-firmware.mjs ... --hw-tested`: znika etykieta „pre-release”.
5. Jeśli zmieni się wygląd: nowe zrzuty (`tools/screenshots.mjs --lang pl` i `--lang en`).

**Niepewne:** zachowanie prawdziwego portu USB (sterowniki, DTR na Windows) jest sprawdzone tylko na atrapie i `simdev`.

## 2026-12-15: adres listy zainteresowanych (Q-A08)
**Zrobione:**
- PR 6 (A7, licencje, pre-release) scalony po zielonym CI.
- `INTEREST_EMAIL = potentiostat@wavecross.eu`. Formularz w panelu „O urządzeniu” jest teraz widoczny.
- Test demo w przeglądarce przechwytuje gotowy link `mailto:` i sprawdza go po angielsku i po polsku. Sprawdza adresata, temat („AD5941 potentiostat: interest list” / „Potencjostat AD5941: lista zainteresowanych”) i treść (zdanie prośby, pusta linia, notatka odwiedzającego, także z polskimi znakami i `&`).

**Dalej:** uruchomienie płytki (firmware `docs/BRINGUP.md`), potem `--hw-tested` przy publikacji firmware.

**Niepewne:**
- Czy otworzy się program pocztowy, zależy od komputera odwiedzającego. Bez skonfigurowanej poczty kliknięcie nic nie robi, dlatego adres jest też widoczny w panelu.

## 2026-12-15: licencje, pre-release, lista zainteresowanych, A7 dokumentacja
**Zrobione:**
- PR 5 (A6 i firmware na stronie) scalony po zielonym CI. Strona ma tryb demo (`?demo`). Gałąź robocza `claude/a7-docs`.
- Licencje ADI: dokładne teksty obu plików `LICENSE` i analiza w `ad5940_firmware/docs/LICENSES.md` (gałąź `claude/vibrant-wright-5ru74x`). Wynik: publikacja `.uf2` jest dozwolona pod warunkami. Obok pliku leży `firmware/LICENSE-ADI.txt` z pełnymi tekstami, a w stopce jest okno „Licencje”: MIT aplikacji, uPlot, ADI, Pico SDK/TinyUSB (A-025).
- Firmware na stronie ma oznaczenie „pre-release – nie testowany na sprzęcie” (`hw_tested: false` w `latest.json`, A-026).
- Panel „O urządzeniu” z formularzem listy zainteresowanych (`mailto:`). Adres to stała do uzupełnienia, Q-A08. Do tego czasu formularz jest ukryty.
- A7: instrukcja użytkownika `docs/GUIDE.md` z 13 zrzutami z trybu demo (`tools/screenshots.mjs`), README dla użytkownika i programisty, build `dist/` sprawdzony (strona, firmware, licencje).
- Testy: 698. Test w przeglądarce (demo) sprawdza też licencje, pre-release i ukryty formularz.

**Dalej:** wszystkie etapy A1–A7 zrobione. Czeka: adres listy (Q-A08), uruchomienie płytki (wtedy `--hw-tested`), ewentualnie angielska instrukcja.

**Niepewne:**
- Analiza licencji to nie porada prawna. Przed sprzedażą urządzenia warto ją pokazać prawnikowi.
- Prawdziwego portu USB nadal nie sprawdziłem (brak płytki).

## 2026-12-15: firmware na stronie i A6 tryb demo
**Zrobione:**
- PR 4 (A5) scalony po zielonym CI. Gałąź robocza `claude/a6-demo`.
- Firmware na stronie (Q-A06, A-022): `public/firmware/ad5941_pot-0.1.0.uf2` z `latest.json` (wersja, commit, SHA-256) i licencjami. Panel serwisu pokazuje wersję, link i porównanie z firmware urządzenia. Skrypt `tools/publish-firmware.mjs` i instrukcja w README.
- Tryb demo (A-023): przycisk „Demo” i adres `?demo`. Symulowany potencjostat działa w przeglądarce, bez Web Serial, więc także w Firefoksie, Safari i na telefonie. To przeniesiona do TypeScriptu logika firmware SIM: sprawdzanie parametrów z tymi samymi komunikatami, wybór RTIA/RF, ostrzeżenia, siatka LPDAC, harmonogram punktów, model sztucznej celki z szumem, EIS z RCAL, self-test, kalibracja.
- Wybór sztucznej celki (10 kΩ albo Randles) w panelu urządzenia, dla demo i firmware SIM. Prędkość demo 1×, 10×, 100×.
- Testy: 694. Demo odtwarza 7 nagranych sesji `simdev` linia po linii (te same odpowiedzi, ten sam szum) i daje te same odpowiedzi na 550 zestawów parametrów z `validation.json`. Test w przeglądarce `tools/smoke-demo.mjs` (bez Web Serial) i `smoke-simdev` przechodzą.

**Dalej:** A7, czyli README, instrukcja ze zrzutami ekranu i wydanie.

**Niepewne:**
- Demo jest wierne firmware SIM w wersji 0.1.0 (f9d5c01310). Przy zmianie protokołu lub modelu w firmware trzeba nagrać sesje na nowo; test pokaże różnice.
- Czasy punktów EIS w demo są „idealne” (każdy DFT zaczyna się, gdy skończy się poprzedni). `simdev` dokłada opóźnienia odpytywania, więc jego czasy są dłuższe.

## 2026-12-15: A5 kalibracja i serwis
**Zrobione:**
- Pages działa: `https://potentiostat.wavecross.eu` (wdrożenie po zmianie reguły środowiska). PR 3 (A4) scalony po zielonym CI, strona pokazuje A4.
- Gałąź robocza `claude/a5-service`.
- Kalibracja RTIA: odczyt (`cal_get`) z tabelą 26 zakresów, kalibracja wszystkich albo jednego zakresu (`cal_rtia`) z postępem i potwierdzeniem „celka odłączona od J2”, kasowanie (`cal_clear`), raport CSV, ostrzeżenie o nieużywanym zapisie kalibracji po `hello` (A-021).
- Złącze J3: 3V3_AUX włącz/wyłącz z potwierdzeniem, skan I2C z adresami w hex.
- Firmware: tryb diody, restart, restart do bootloadera i instrukcja wgrania `.uf2` (przyciski SW1/SW2 z README firmware).
- Testy: 669 (dane kalibracji z nagranej sesji `simdev`, raport, teksty, restart bez komunikatu o błędzie). Test w przeglądarce: kalibracja, CV z `"cal":true`, kasowanie, 3V3_AUX, I2C, restart do bootloadera.

**Dalej:** A6, czyli tryb demo bez urządzenia.

**Niepewne:**
- Link do `.uf2` nie działa publicznie (Q-A06). `http://` nie przekierowuje na `https://` (Q-A07).
- Na płytce nie sprawdzone: zachowanie Chrome po zniknięciu portu przy restarcie do BOOTSEL.

## 2026-12-15: A4 zapis, odczyt i porównanie pomiarów
**Zrobione:**
- Wdrożenie na Pages nadal odrzucane po zmianie gałęzi domyślnej na `main` (reguła środowiska `github-pages` zapisana wcześniej). PR 2 (A3) otwarty, czeka na działającą stronę.
- Gałąź robocza `claude/a4-files` (od A3).
- Pomiar trzyma pola punktu tak, jak przysłało je urządzenie (`n`, `t_us`, ...), jak potctl. Przy ponad 1 mln punktów przerzedza się w pamięci (A-018).
- CSV w układzie potctl, z wariantem Excel PL, oraz JSON (A-016, A-017). Otwieranie plików z aplikacji i z potctl przyciskiem albo przeciągnięciem na panel.
- Zapis do pliku w trakcie pomiaru (A-019).
- Panel „Pomiary”: nazwa, notatka, CSV/JSON, usuwanie, pokazywanie na wykresie. Kilka pomiarów jednego rodzaju na jednym wykresie, każdy w swoim kolorze (A-020). Eksport PNG z legendą.
- Testy: 662 (doszły pliki potctl z `simdev`, zapis i odczyt w obie strony, Excel, JSON, zapis na żywo z błędem dysku, przerzedzanie, lista pomiarów). potctl (Python) czyta pliki z aplikacji, sprawdzone ręcznie.
- Test w przeglądarce rozszerzony: pobranie CSV, PNG, porównanie dwóch CV, otwarcie plików potctl, błędny plik, zapis na żywo (z atrapą okna wyboru pliku).

**Dalej:** A5, czyli kalibracja i serwis.

**Niepewne:**
- Prawdziwego okna zapisu pliku (File System Access API) nie sprawdziłem, test używa atrapy. Do sprawdzenia w Chrome na Windows.
- Excel PL: format sprawdzony tylko tekstowo, bez Excela.

## 2026-12-14: A3 techniki, walidacja i wykresy na żywo
**Zrobione:**
- PR 1 (A1–A2) scalony do `main` po zielonym CI. `main` założyłem na commicie A1, bo repo było puste. Domena zmieniona na `potentiostat.wavecross.eu`.
- **Wdrożenie na Pages nie przeszło:** środowisko `github-pages` pozwala publikować tylko z gałęzi domyślnej, a domyślna była wciąż `claude/vibrant-wright-5ru74x`. Zmiany ustawień repo nie da się zrobić z sesji. Do zrobienia przez Miłosza (README, „Publikacja”).
- Nowa gałąź robocza `claude/a3-techniques`.
- Formularze CV, LSV, DPV, SWV, CA, OCP, EIS (`src/tech/defs.ts`):
  - pola z jednostkami, podpowiedziami i błędami przy polu;
  - dodatkowe pola w „Więcej parametrów”;
  - podgląd liczby punktów i czasu pomiaru;
  - wartości zapamiętane w przeglądarce.
- Walidacja jak w firmware (A-014): 550 przypadków nagranych z simdev, wszystkie zgodne. Przy okazji znalazłem dwa błędy we własnym kodzie (spacja w liczbie, zaokrąglanie czasu).
- Start i Stop, stan pomiaru (punkty, czas, wynik), plan z `ack`:
  - RTIA, pełny zakres i kalibracja;
  - ostrzeżenia `warn` i `low_accuracy`;
  - liczba punktów poza zakresem (`ovl`).
- Wykresy na żywo w uPlot (A-013): I–E (CV, LSV, DPV, SWV, przy DPV/SWV także składowe I1 i I2), I–t z E (CA), E–t (OCP), Nyquist + Bode (EIS).
- Test w przeglądarce z simdev: self-test, CV z formularza (201 punktów), blokada Startu przy złym polu, EIS na obwodzie Randlesa (51 punktów), CA przerwane Stopem. Zrzuty ekranu obejrzane: prosta 10 kΩ ±50 µA, półokrąg Nyquista o średnicy 10 kΩ, minimum fazy ok. −78° przy ~1,6 kHz (zgodnie z HARDWARE.md).
- Razem 640 testów.

**Dalej:** A4, czyli zapis CSV i JSON z metadanymi, PNG wykresu i porównanie pomiarów.

**Niepewne:**
- Bardzo długie pomiary (miliony punktów, np. OCP 24 h co 2 ms) trzymają wszystkie punkty w pamięci przeglądarki. Do sprawdzenia w A4, przy zapisie.
- Prawdziwy port USB i płytka: nadal nie sprawdzone.

## 2026-12-14: A2 warstwa protokołu i testy na nagranych sesjach
**Zrobione:**
- Licencja MIT, workflow `deploy` (GitHub Pages przy pushu do `main`), `public/CNAME` z `potentiostat.wavecross.eu`, instrukcja DNS i Pages w README. CI działa teraz na `main`, `claude/**`, PR i ręcznie (A-011).
- `tools/record-sim.mjs` nagrywa 7 scenariuszy z `simdev` do `tests/fixtures/*.session`:
  - `basic`: info, status, selftest, led, abort;
  - `errors`: `bad_param`, `unknown_cmd`, `bad_json`, nieznany parametr, `cal_rtia` bez `no_cell`;
  - `cv_r10k`, `techniques_r10k`: CV, LSV, CA z trzema krokami, DPV, SWV, OCP, CA z przesterowaniem;
  - `eis_randles`: EIS na obwodzie Randlesa i na 10 kΩ przez DE0;
  - `abort_ca`: `busy` w trakcie pomiaru i `abort`;
  - `cal`: `cal_get`, `cal_rtia`, `cal_clear`.
- Test odtwarza każdą sesję przez prawdziwego `DeviceClient` (A-012) i sprawdza wyniki z fizyką sztucznej celki: I = E / 10 kΩ, |Z| Randlesa z dokładnością 2 %, znaki prądów DPV i SWV.
- Nowe testy klienta: `abort` po braku `ack` techniki, anulowanie zakolejkowanego pomiaru, błąd kodowania nie blokuje kolejki, nagrany strumień pocięty na losowe kawałki jak pakiety USB.
- CI na GitHubie działa i przechodzi (workflow `ci` zielony od pierwszego commita).
- Razem 63 testy. Dwie celowo wprowadzone usterki (brak kolejki, `abort` przez kolejkę) testy wykrywają.

**Dalej:** A3, czyli formularze technik z walidacją i wykresy na żywo.

**Niepewne:**
- Brak (domena potwierdzona: `potentiostat.wavecross.eu`, Q-A02).

## 2026-12-14: A1 szkielet i połączenie
**Zrobione:**
- Projekt Vite + TypeScript bez frameworka (A-001), build do `dist/` ze ścieżkami względnymi (A-004), CI na GitHub Actions (typecheck, testy, build).
- Połączenie Web Serial: filtr na VID Raspberry Pi 2E8A z opcją „wszystkie porty”, 115200 bodów (nigdy 1200, bo to restart do bootloadera), DTR włączony (A-007).
- Warstwa protokołu: dzielenie strumienia na linie, kodowanie komend z limitami protokołu v1 (255 bajtów, 16 pól), parser, klient z kolejką komend, `id`, limitami czasu jak w potctl, `abort` poza kolejką, wykrywanie restartu i zerwania połączenia (A-005).
- Interfejs: pasek połączenia (płytka, FW, numer seryjny, znaczek SIM), panel urządzenia (`info`, `status`, `selftest` z tabelą wyników, `abort`), log komunikacji (ukrywanie punktów, zapis do pliku, wpisywanie komend, historia strzałkami), EN/PL.
- Testy Vitest: 36 przypadków (linie, protokół, klient z atrapą portu, tłumaczenia, log).
- Test w przeglądarce `tools/smoke-simdev.mjs`: Chromium, zamiast portu most do `simdev` (firmware SIM na PC). Połączenie, status i self-test przechodzą.

**Dalej:** A2, czyli nagrane sesje z `simdev` jako dane testowe i testy klienta na nich.

**Niepewne:**
- Prawdziwego portu USB nie sprawdziłem (brak płytki i przeglądarki z USB w chmurze). Do sprawdzenia: czy `hello` przychodzi po otwarciu portu w Chrome na Windows (DTR).
- Licencja i hosting aplikacji: Q-A01, Q-A02.
