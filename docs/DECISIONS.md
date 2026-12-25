# Decyzje

Format: numer, data, decyzja i uzasadnienie w 1–3 zdaniach. Numery `A-NNN` odróżniają je od decyzji firmware (`D-NNN` w ad5940_firmware).

## A-001 (2026-12-14) TypeScript + Vite, bez frameworka
Interfejs to kilka paneli i formularzy, więc wystarczą małe pomocniki DOM (`src/ui/dom.ts`). Bez Preacta paczka jest mniejsza i nie ma zależności do aktualizowania. Jeśli formularze w A3 zrobią się zbyt zawiłe, dołożę Preacta (ok. 4 kB).

## A-002 (2026-12-14) Źródło protokołu
Protokół v1 według `docs/PROTOCOL.md` z ad5940_firmware @ `f9d5c01` (2026-12-12). Aplikacja sprawdza `proto` w `info` i ostrzega, gdy jest inny niż 1. Nieznane pola i typy linii są pomijane, jak wymaga PROTOCOL.md.

## A-003 (2026-12-14) Wersje narzędzi
Node 22, TypeScript 5.9 (wersja 7 jest nowym kompilatorem i na razie ją pomijam), Vite 8, Vitest 5. Wersje są zablokowane w `package-lock.json`.

## A-004 (2026-12-14) Ścieżki względne w buildzie
`base: './'` w Vite, więc `dist/` działa z dowolnego folderu i podścieżki serwera (np. GitHub Pages pod `/ad5940_app/`). Web Serial wymaga https albo localhost.

## A-005 (2026-12-14) Klient protokołu jak potctl
- Każda komenda dostaje nowe `id`.
- Na odpowiedź czeka naraz jedna komenda, a kolejne czekają w kolejce. Tylko `abort` jest wysyłany od razu i czyści kolejkę.
- Limity czasu jak w D-067: odpowiedź 5 s, self-test 30 s, pomiar `duration_ms` × 1,2 + 10 s, potem klient sam wysyła `abort` i czeka 5 s.
- `hello` po pierwszej odpowiedzi oznacza restart urządzenia.
- Punkty pomiaru nie są trzymane w kliencie, tylko przekazywane dalej, bo pomiar może trwać do 24 h.

## A-006 (2026-12-14) Język
Domyślnie angielski, przełącznik na polski. Wybór zapisuje się w `localStorage`. Oba słowniki muszą mieć te same klucze i te same zmienne `{x}` (test).

## A-007 (2026-12-14) Wybór portu i prędkość
Okno wyboru portu pokazuje domyślnie tylko urządzenia z VID 2E8A (Raspberry Pi, D-067). Pole „wszystkie porty” zdejmuje filtr na wypadek zmiany VID/PID. Prędkość to 115200: w USB CDC nie ma znaczenia, ale 1200 przełącza RP2040 w bootloader.

## A-008 (2026-12-14) Log komunikacji
Najwyżej 5000 wpisów w pamięci i 1500 wierszy na stronie. Linie `pt` są domyślnie ukryte i tylko liczone, bo pomiar może ich wysłać tysiące.

## A-009 (2026-12-14) Test w przeglądarce z simdev
`tools/smoke-simdev.mjs` uruchamia `dist/` w Chromium i podmienia `navigator.serial` na most do procesu `simdev`. Nie działa w CI, bo `simdev` buduje się z prywatnego repo firmware. W CI testy działają na sesjach nagranych z simdev (A2).

## A-010 (2026-12-14) Gałąź robocza
Pracuję na `claude/vibrant-wright-5ru74x`. Repo było puste, więc pierwszy push zrobił z tej gałęzi domyślną. `main` powstanie przy pierwszym scaleniu, za zgodą Miłosza.

## A-011 (2026-12-14) Licencja, publikacja i CI
- Licencja MIT (Q-A01).
- Publikacja na GitHub Pages przez workflow `deploy` przy pushu do `main`, z domeną `potentiostat.wavecross.eu` (Q-A02). Gałęzie robocze się nie publikują, żeby na stronie była tylko wersja zatwierdzona przez Miłosza.
- Workflow `ci` działa na push do `main` i `claude/**`, na PR i ręcznie.

## A-012 (2026-12-14) Nagrane sesje jako dane testowe
- Format `.session`: linie `>>` i `<<` w kolejności, w jakiej przyszły. Czyta je człowiek (jak przykłady z PROTOCOL.md) i test.
- Scenariusze są w `sessions.json`, wspólne dla nagrywania i testu. Rejestrator nadaje `id` od 1 w tej samej kolejności co `DeviceClient`.
- Odtwarzanie jest ścisłe. Każda wysłana linia musi być dokładnie tą z nagrania i przyjść w tym samym miejscu rozmowy. Odpowiedzi idą po jednej, więc test wykrywa błędy kolejki i `abort` (sprawdzone dwiema celowo wprowadzonymi usterkami).
- Nagrania są w repo, więc CI nie potrzebuje firmware ani `simdev`.

## A-013 (2026-12-14) Wykresy w uPlot
- CV, LSV, DPV i SWV rysuję w trybie 2 uPlot (pary x–y), bo E w CV rośnie i maleje. Linię rysuje własna funkcja: wbudowana w uPlot łączy punkty w kolumny pikseli i zakłada rosnące x. Zakresy osi ustawia aplikacja, bo tryb 2 sam ich nie przelicza.
- CA: I(t) z E(t) na drugiej osi. OCP: E(t). EIS: Nyquist z równą skalą osi (półokrąg jest okrągły) i Bode (|Z| log, faza) obok siebie.
- Jednostka prądu (nA, µA, mA) zależy od największej wartości. Przy zmianie jednostki wykres tworzy się od nowa, bo uPlot nie zmienia opisu osi.
- Powyżej 20 000 punktów wykres rysuje co k-ty punkt, a dane zostają w całości. Odświeżanie najwyżej raz na klatkę ekranu.

## A-014 (2026-12-14) Walidacja parametrów sprawdzana na firmware
Walidacja (`src/tech/validate.ts`) przepisuje reguły z `src/tech/tech.c` i `eis.c` firmware, łącznie z liczbą punktów i czasem z `ack`. `tools/record-validation.mjs` wysyła do simdev 550 zestawów parametrów (granice, tuż za granicami, losowe pary), a test sprawdza, czy aplikacja przyjmuje i odrzuca to samo. Gdy błędnych jest kilka pól, aplikacja może wskazać inne pole niż firmware, bo firmware zatrzymuje się na pierwszym błędzie.

## A-015 (2026-12-14) Formularz
- Liczby można wpisać z kropką albo z przecinkiem (`0,5`). Spacja w środku liczby to błąd, a nie separator tysięcy.
- Puste pole opcjonalne nie jest wysyłane, więc działa wartość domyślna firmware, pokazana w podpowiedzi pola.
- Wartości startowe pasują do sztucznej celki 10 kΩ.
- Formularz każdej techniki zapamiętuje się w `localStorage`.
- Przycisk Start działa tylko przy poprawnych polach i gdy nic innego nie trwa. Stop wysyła `abort`.

## A-016 (2026-12-15) Pliki pomiarów: CSV jak w potctl i JSON
- CSV ma ten sam układ co potctl (firmware D-068): na górze `# klucz: wartość`, potem nagłówek `n,t_us,...` i jeden wiersz na punkt, z tymi samymi kolumnami i prefiksami `info.`, `ack.`, `done.`. Dzięki temu potctl czyta pliki z aplikacji, a aplikacja pliki z potctl (sprawdzone na plikach nagranych z `simdev`).
- Aplikacja oznacza swoje pliki kluczem `ad5940app_csv: 1` (wersja układu) i dopisuje `app`, `app_git`, `name`, `note`. Nieznane metadane z pliku (np. `sim_cell`, `port`) przechodzą bez zmian przy ponownym zapisie.
- JSON to jeden obiekt z metadanymi i kolumnami (`format: ad5940app-measurement`, `version: 1`). Służy do skryptów i do wczytania bez strat; NaN zapisuje się jako `null`.

## A-017 (2026-12-15) Wariant CSV pod polski Excel
Firmware Q-012 pyta o średnik i przecinek dziesiętny. W aplikacji to tylko opcja „Format CSV” (domyślnie standardowy, jak w potctl), więc niczego nie przesądza. Wariant Excel ma też BOM, żeby Excel rozpoznał UTF-8. Odczyt rozpoznaje wariant po nagłówku.

## A-018 (2026-12-15) Pamięć przy długich pomiarach
Pomiar trzyma w pamięci najwyżej 1 000 000 wierszy (ok. 60 MB). Po przekroczeniu zostawia co drugi wiersz i dalej zapisuje co drugi punkt, potem co czwarty itd. Wykres i plik zapisany po pomiarze mają wtedy równomiernie przerzedzone dane, a plik dostaje `keep_every` i `points_received`. Aplikacja pokazuje ostrzeżenie. Pełne dane długiego pomiaru daje zapis na żywo (A-019).

## A-019 (2026-12-15) Zapis do pliku w trakcie pomiaru
Opcja przy Start: punkty trafiają od razu do pliku CSV wybranego na dysku (File System Access API, Chrome/Edge), zapis co ok. 1 s jak w potctl. Metadane początku są na górze, a koniec (`result`, `done.*`) po wierszach, bo pliku nie da się dopisać od góry. potctl i pandas (`comment="#"`) czytają to tak samo. Błąd zapisu nie przerywa pomiaru, tylko jest zgłaszany w logu.

## A-020 (2026-12-15) Porównanie pomiarów na wykresie
Lista „Pomiary” trzyma pomiary z tej strony i z plików. Na wykresie mogą być naraz tylko pomiary jednego rodzaju wykresu (I–E, I–t, E–t, EIS); zaznaczenie innego rodzaju zastępuje poprzednie. Nowy pomiar pokazuje się sam, starsze dokłada się checkboxem. Kolory: zieleń aplikacji, potem paleta Okabe–Ito (czytelna przy daltonizmie). PNG to płótno wykresu z tytułem, legendą i stopką (wersja aplikacji, FW, numer seryjny, data).

## A-021 (2026-12-15) Panel „Kalibracja i serwis”
- Kalibracja RTIA startuje dopiero po zaznaczeniu „Celka jest odłączona od J2” w oknie potwierdzenia. Dopiero wtedy aplikacja wysyła `"no_cell":true` (firmware D-065: to pole jest świadomym potwierdzeniem, a nie ustawieniem domyślnym).
- Lista zakresów RTIA do kalibracji pojedynczego zakresu pochodzi zawsze z `cal_get` urządzenia, a nie z aplikacji, żeby nie zgadywać wartości.
- Po udanej kalibracji aplikacja sama czyta `cal_get`, czyli to, czego używają pomiary. Raport CSV ma nagłówek `# klucz: wartość` jak pliki pomiarów i kolumny `rtia_ohm,nom_ohm,cal_ohm,eff_ohm,dev_pct,ok,low_accuracy,msg`.
- 3V3_AUX włącza się tylko kliknięciem i po potwierdzeniu (CLAUDE.md: nigdy bez komendy). Wyłączenie nie pyta, bo to stan bezpieczny.
- `reboot` i `reboot_bootsel` pytają o potwierdzenie. Zniknięcie portu po nich to komunikat informacyjny, a nie błąd „utracono połączenie”.
- `wdt_test` nie ma przycisku: to test dla programisty, dostępny z linii komend w logu.

## A-022 (2026-12-15) Firmware na stronie aplikacji (Q-A06)
- Repo firmware zostaje prywatne (decyzja Miłosza). Najnowszy firmware płytki leży w `public/firmware/` i trafia na Pages razem z aplikacją: `ad5941_pot-<wersja>.uf2`, `latest.json` (wersja, commit, rozmiar, SHA-256) i `THIRD_PARTY_LICENSES.txt`.
- Plik licencji jest potrzebny, bo publikacja `.uf2` to dystrybucja binarna: Pico SDK (BSD-3), TinyUSB (MIT), ad5940lib i przykłady ADI wymagają dołączenia informacji o prawach autorskich i licencji (firmware `docs/LICENSES.md`). Licencja przykładów ADI jest dołączona w całości, na wszelki wypadek.
- Na stronie jest tylko najnowszy plik. `tools/publish-firmware.mjs` sprawdza go przed publikacją (UF2, RP2040, nazwa płytki, brak modelu SIM, wersja i commit w pliku), a test pilnuje, że `latest.json` zgadza się z plikiem.
- Pierwsze wydanie: 0.1.0 (f9d5c01310), artefakt CI z `main` firmware z 12.12.2026.


## A-023 (2026-12-15) Tryb demo: firmware SIM przeniesione do przeglądarki
- Demo to `Transport` jak port USB (`src/demo/`), więc reszta aplikacji nie wie, że rozmawia z symulacją. Logika to wierna kopia firmware SIM 0.1.0 (`tech.c`, `eis.c`, `runner.c`, `cal.c`, `engine_sim.c`, `sim_cell.c`, `lpdac.c`), z tymi samymi komunikatami błędów, generatorem szumu i jego ziarnem.
- Wybrałem przeniesienie do TypeScriptu, a nie kompilację firmware do WebAssembly: nie trzeba źródeł prywatnego repo w CI aplikacji ani narzędzi emscripten, a zgodność pilnują testy na nagraniach z `simdev` i na `validation.json`.
- Różnice względem SIM: płytka `demo`, `git` `demo`; bez kolejki wyjść; kalibracja RTIA trwa 60 ms na zakres (w SIM natychmiast), a jej wynik żyje tylko do zamknięcia strony; `wdt_test` odpowiada `not_available`; `late_max_us` w czasie rzeczywistym (przy przyspieszonym zegarze); każdy DFT w EIS zaczyna się dokładnie, gdy skończy się poprzedni.
- Zegar demo da się przyspieszyć (1×, 10×, 100×); znaczniki czasu w danych zostają takie jak w prawdziwym pomiarze.

## A-024 (2026-12-15) Wejście do demo
- Przycisk „Demo” obok „Połącz” działa w każdej przeglądarce, także bez Web Serial. Adres `?demo` (np. `https://app.potentiostat.wavecross.eu/?demo`) łączy z demo od razu, do pokazywania aplikacji na stronie.
- W trybie demo pod paskiem jest żółty pasek „to nie są prawdziwe pomiary”, a pliki mają `info.board: demo` i `sim_cell`, więc nie da się ich pomylić z pomiarem z płytki.
- Dla urządzenia SIM aplikacja po `info` pyta też o `status`, żeby znać sztuczną celkę (pole wyboru w panelu urządzenia).

## A-025 (2026-12-15) Licencje na stronie
- Analiza licencji ADI jest w `ad5940_firmware/docs/LICENSES.md` (dokładne teksty obu plików `LICENSE`). Publiczne udostępnienie `.uf2` jest dozwolone. Warunki: pełne teksty licencji obok pliku, tylko z produktami ADI, bez GPL, bez reklamy nazwą ADI.
- Obok `.uf2` leży `firmware/LICENSE-ADI.txt`: nagłówek, że firmware jest wyłącznie dla płytki z AD5941, a pod nim oba pliki `LICENSE` ADI bez zmian. `latest.json` ma pole `license_adi`, a test sprawdza, że plik zawiera oba teksty w całości.
- Stopka ma link „Licencje”: okno z zakładkami. W nim MIT aplikacji, MIT biblioteki uPlot (wbudowanej w aplikację, więc jej licencja też musi być dołączona) i licencje firmware (ADI oraz Pico SDK/TinyUSB), wczytywane z plików na stronie. Adres `#licenses` otwiera okno od razu.

## A-026 (2026-12-15) Firmware „pre-release” i lista zainteresowanych
- `latest.json` ma pole `hw_tested` (domyślnie `false`). Bez niego aplikacja pokazuje przy pliku znaczek „pre-release – nie testowany na sprzęcie” i zdanie o ryzyku. `publish-firmware.mjs --hw-tested` zdejmuje oznaczenie dopiero po uruchomieniu na płytce.
- Lista zainteresowanych to `mailto:` (decyzja Miłosza): bez serwera, bez przechowywania danych na stronie. Adres jest stałą w `src/config.ts` (Q-A08). Pusty adres ukrywa formularz, żeby strona nie miała martwego przycisku. Adres przechodzi przez ścisły wzorzec, żeby nie dało się doklejać nagłówków do linku `mailto:`. Wysyłka klika tymczasowy link `<a href="mailto:…">` zamiast zmieniać `location.href`: strona nie próbuje nawigować, a test w przeglądarce może przechwycić gotowy link i sprawdzić temat i treść.
- Formularz jest w nowym panelu „O urządzeniu” (opis płytki i jej stanu), na dole lewej kolumny.

## A-027 (2026-12-15) Instrukcja użytkownika (A7)
- `docs/GUIDE.md` po polsku, jak reszta dokumentacji, ze zrzutami z trybu demo w `docs/img/`. Zrzuty robi `tools/screenshots.mjs`, więc po zmianie wyglądu wystarczy go uruchomić ponownie. Angielska wersja to `docs/GUIDE.en.md` ze zrzutami w `docs/img/en/` (A-028).
- Zrzuty mają skalę 1 (ok. 1 MB razem), żeby repo nie rosło.

## A-028 (2026-12-15) Instrukcja po angielsku i link w aplikacji
- `docs/GUIDE.en.md` to tłumaczenie `docs/GUIDE.md` z angielskimi nazwami przycisków. Zrzuty EN robi ten sam skrypt (`--lang en`) do `docs/img/en/`, więc obie wersje odtwarza się tak samo.
- Stopka aplikacji ma link „Instrukcja obsługi” / „User guide” do pliku na GitHubie w bieżącym języku strony. Repo jest publiczne, a GitHub sam wyświetla Markdown ze zrzutami, więc nie trzeba osobnej strony HTML ani kopiowania instrukcji do `dist/`.

## A-029 (2026-12-15) Odczyt wartości na wykresie
- Po najechaniu myszką aplikacja szuka najbliższego punktu pomiaru na ekranie (w obu kierunkach), a nie najbliższego x. W CV ten sam potencjał występuje dwa razy (tam i z powrotem), więc szukanie po samym x wskazywałoby złą gałąź.
- Linie, znaczniki na osiach i okienko to zwykłe elementy HTML nad wykresem (`src/ui/hover.ts`), więc eksport PNG ich nie zawiera. Wbudowany kursor uPlot (linie przez cały wykres i wartości w legendzie według najbliższego x) jest wyłączony, żeby nie pokazywał innego punktu niż okienko.

## A-030 (2026-12-20) Interfejs prosty i zaawansowany (A8)
- Tryb jest w ⚙ Ustawienia i w `localStorage` (`ad5940app.mode`), domyślnie prosty. Tryby różnią się tylko widokiem: protokół, walidacja i pliki są te same, więc pomiar z trybu prostego jest identyczny z zaawansowanym.
- W prostym nie ma zakładek Urządzenie/Serwis/Log ani szczegółów RTIA i kodów błędów. Komenda `abort` działa zawsze: Stop w panelu techniki i zamknięcie połączenia.

## A-031 (2026-12-20) Motyw jasny, ciemny i systemowy
- Kolory są w zmiennych CSS (`--surface`, `--ink`, `--accent`, `--plot-*`), motyw ustawia `data-theme` na `<html>`. Wykresy uPlot rysują się od nowa po zmianie motywu, a kolory pomiarów zamieniają się na jaśniejsze odpowiedniki w ciemnym (`displayColor`), żeby zostały czytelne. W pliku zostaje kolor oryginalny.
- Jeden kolor akcentu (zielony); czerwony tylko dla Stop i błędów, żółty tylko dla demo i ostrzeżeń. Kolory pomiarów to w większości paleta Okabe-Ito, czytelna przy daltonizmie.

## A-032 (2026-12-20) Lista zakresów prądu i sekundy w trybie prostym
- Pole I max to w prostym lista ±1 µA … ±3 mA (wartości z istniejących progów RTIA, bez zmian w walidacji). Czasy CA, OCP i oczekiwania EIS są w sekundach i zamieniane na ms przed walidacją, więc granice i komunikaty pochodzą z tej samej funkcji `validate`. W zaawansowanym zostają ms i nA.

## A-033 (2026-12-20) EIS przy OCP po stronie aplikacji
- Protokół v1 przyjmuje tylko bezwzględne `E_dc_mV`, więc aplikacja robi dwa pomiary: OCP 10 s (co 100 ms), potem EIS z `E_dc_mV` = średnia z ostatnich 2 s OCP, zaokrąglona do 1 mV. Jeśli taki E dc nie przechodzi walidacji EIS, EIS nie startuje i aplikacja mówi dlaczego.
- Oba pomiary trafiają na listę; EIS ma w metadanych `eis_at_ocp`. Między OCP a EIS mija kilkadziesiąt ms (odpowiedź `done`, nowa komenda), co przy celkach w równowadze nie ma znaczenia. Propozycja zrobienia tego w firmware: Q-A09.

## A-034 (2026-12-20) Presety
- Wbudowane: test celki 10 kΩ (CV), test Randlesa (EIS), ferri/ferro w KCl (CV, ±1 mA, także dla quasi-Ag/AgCl i elektrody grafitowej), EIS przy OCP, OCP 60 s. Wartości przechodzą tę samą walidację co formularz (test). W demo preset testowy przełącza sztuczną celkę.
- Własne zestawy są w `localStorage` (`ad5940app.presets`, najwyżej 30), przy wczytaniu każdy jest sprawdzany i zepsute są pomijane.

## A-035 (2026-12-20) Zrozumiałe komunikaty
- Każdy błąd i ostrzeżenie ma tytuł i „co zrobić” po ludzku (`src/friendly.ts`, klucze `msg.<id>` i `msg.<id>.todo`). Kod błędu firmware, treść `msg` i nazwa pola są tylko w trybie zaawansowanym i w logu. Problemy z połączeniem pokazują się w rogu ekranu, wyniki pomiaru pod Start.

## A-036 (2026-12-20) Nyquist w równej skali
- Osie Z′ i −Z″ mają tę samą liczbę omów na piksel i zaczynają się od 0, więc półokrąg Randlesa jest okrągły. Wcześniej zakres liczyła uPlot osobno dla każdej osi, co przy samym rezystorze dawało mylącą skalę (błąd sprzed A8).

## A-037 (2026-12-21) Adres aplikacji i strona produktu
- Aplikacja jest pod `https://app.potentiostat.wavecross.eu`, a `https://potentiostat.wavecross.eu` to osobna strona produktu (PL, `/en/` po angielsku). Adresy są w `src/config.ts` (`APP_URL`, `PRODUCT_URL`), a `public/CNAME` zapisuje domenę aplikacji (test sprawdza zgodność).
- Aplikacja linkuje stronę produktu w stopce i w panelu „O urządzeniu”, w języku strony. Starsze wpisy w PROGRESS zostają z dawnym adresem, bo opisują stan z tamtego dnia.

## A-038 (2026-12-25) Obwody do dopasowania EIS (A9)
- „R + RC” i „Randles” bez Warburga to matematycznie ten sam obwód: Rs + (Rct ∥ Cdl). W trybie prostym jest więc jeden (Randles), a R + RC z neutralnymi nazwami (R0, R1, C1) jest w zaawansowanym razem z własnym obwodem. Dwie karty z tym samym wynikiem tylko myliłyby początkującego.
- Własny obwód ma zapis z impedance.py (`R0-p(R1,C1)`), żeby można go było przenieść między programami. Najwyżej 12 parametrów.

## A-039 (2026-12-25) Dopasowanie i niepewność
- Zespolone najmniejsze kwadraty z wagą 1/|Z|, Levenberg–Marquardt na logarytmach wartości (R, C, Q, σ rozciągają się na wiele dekad i muszą być dodatnie), α między 0,3 a 1. 12 startów dla gotowych obwodów, 40 dla własnego, z ustalonym ziarnem: te same dane dają zawsze ten sam wynik.
- ± to 1 σ z macierzy kowariancji. Wartość dostaje ostrzeżenie, gdy: błąd > 30 % (α: 0,1), dane jej nie widzą, doszła do granicy szukania, inny start daje równie dobre dopasowanie z inną wartością albo szczyt półokręgu jest poza zakresem. Gdy dane w ogóle nie widzą parametru, liczby nie pokazujemy.
- Pojemność z CPE: wzór Hsu i Mansfelda (2001), oznaczona „≈”.

## A-040 (2026-12-25) Kontrola danych Lin-KK
- M dobiera kryterium μ ≤ 0,85 z pracy Schönlebera i in. (2014). Dla jednego idealnego RC, czyli dla naszej sztucznej celki, kończy ono szukanie za wcześnie (odchylenia ponad 20 % przy doskonałych danych; impedance.py daje to samo). Dlatego gdy odchylenia są za duże, M rośnie dalej, do 4 elementów na dekadę, także z kondensatorem w szeregu. Taki model nadal spełnia relacje Kramersa–Kroniga, więc jego zgodność z danymi dowodzi tego samego.
- Dopuszczalne odchylenie: 1 % |Z| albo 4,5 × szum danych, jeśli to więcej. Miejsce problemu to najmniejsza liczba punktów, po których usunięciu (od dołu, od góry albo pojedynczo) reszta jest spójna.
- Ograniczenie: powolny, jednostajny dryf o ok. 10 % może przejść niezauważony. Instrukcja o tym mówi.

## A-041 (2026-12-25) Gdzie jest wynik analizy
- W JSON pomiaru, pole `analysis` (wersja formatu bez zmian, starsza aplikacja je pomija). Uszkodzona analiza jest pomijana, a dane wczytują się normalnie. CSV pomiaru zostaje bez zmian (potctl). Wartości i krzywa mają osobne pliki CSV bez klucza `command`, więc nikt nie weźmie ich za pomiar.
- Obliczenia idą w Web Workerze (osobny wątek przeglądarki), więc nie wstrzymują odbioru danych ani wykresu.

## A-042 (2026-12-25) Sprawdzenie analizy EIS
- `tools/eis-reference.py` liczy wzorce w impedance.py 1.7.1 (`tests/fixtures/eis/reference.json`). Aplikacja nie używa tej biblioteki. Błędy standardowe wzorca są liczone osobno z modelu impedance.py, bo scipy podaje złe, gdy w jednym obwodzie są 100 kΩ i 1 nF (brak skalowania).

## A-043 (2026-12-25) Linia bazowa pików
- Dwa rodzaje: **prosta między stopami** piku (DPV, SWV, warstwa na elektrodzie w CV) i **przedłużenie odcinka przed pikiem** (CV substancji w roztworze, gdzie prąd za pikiem opada powoli i nie wraca do tła). Program wybiera sam, można zmienić.
- Ograniczenie: na mocno wygiętym tle prosta zaniża mały pik (w teście `swv_bent` 31 zamiast 40 nA). Potencjał piku pozostaje dobry. Instrukcja o tym mówi.

## A-044 (2026-12-25) Kiedy coś jest pikiem
- Musi wystawać ponad dolną otoczkę krzywej o 6 σ szumu i o 3 % zakresu prądu w CV albo 1 % w DPV i SWV. W CV prąd musi za szczytem spaść; w DPV i SWV krzywa musi wyginać się w drugą stronę po obu stronach szczytu. Dzięki temu rezystor, sam szum i rozkład rozpuszczalnika nie dają pików.
- Stopy w DPV i SWV leżą 4 połówkowe szerokości od szczytu, a nie w najniższych punktach, bo te przy szumie zawyżają wysokość (przy 15 σ o ok. 10 %, teraz o 1–7 %).
- CV: analizowany jest ostatni cykl, można wybrać inny.

## A-045 (2026-12-25) Stosunek pików w CV
- Główna liczba to stosunek wysokości z liniami bazowymi. W trybie zaawansowanym i w CSV jest też wzór Nicholsona (Anal. Chem. 38 (1966) 1406), który nie potrzebuje linii bazowej drugiego piku. Oryginału pracy nie miałem w ręku; wzór daje 1,02 na symulowanej, idealnie odwracalnej krzywej bez tła i 1,06 z tłem pojemnościowym.

## A-046 (2026-12-25) Krzywa kalibracyjna
- Prosta najmniejszych kwadratów, LOD = 3,3·s/|b|, LOQ = 10·s/|b|, s to odchylenie reszt (ICH Q2(R1), punkty 6.3 i 7.3). Ostrzeżenie przy mniej niż 5 stężeniach (ICH Q2(R1), punkt 2), przy LOD powyżej najniższego wzorca i gdy nachylenie ginie w rozrzucie.
- Stężenie jest zapisane przy pikach pomiaru w JSON. Ten sam pik to ten sam kierunek i najwyżej 100 mV różnicy. Zmiana jednostki nie przelicza wpisanych liczb; pliki z inną jednostką są przeliczane (molowe osobno, masowe osobno).
