# ad5940_app

[![ci](https://github.com/tutu5909/ad5940_app/actions/workflows/ci.yml/badge.svg)](https://github.com/tutu5909/ad5940_app/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

**Aplikacja:** https://app.potentiostat.wavecross.eu · **Strona produktu:** https://potentiostat.wavecross.eu · **Licencja:** MIT, © 2026 Miłosz Krzyżewski (plik [LICENSE](LICENSE))

Aplikacja w przeglądarce do potencjostatu AD5941 + RP2040. Łączy się z płytką przez USB (Web Serial API), bez instalowania programów i bez serwera. Protokół opisuje `docs/PROTOCOL.md` w repo `ad5940_firmware`.

**Przeglądarka:** Chrome albo Edge na komputerze (Windows, macOS, Linux). Firefox i Safari nie mają Web Serial. Strona musi być otwarta przez `https://` albo `http://localhost`.

**Bez płytki:** przycisk **Wypróbuj demo** albo https://app.potentiostat.wavecross.eu/?demo uruchamia symulowany potencjostat w każdej przeglądarce.

**Instrukcja użytkownika ze zrzutami ekranu:** po polsku [docs/GUIDE.md](docs/GUIDE.md), po angielsku [docs/GUIDE.en.md](docs/GUIDE.en.md). Aplikacja linkuje w stopce wersję w swoim bieżącym języku.

![Aplikacja w trybie demo: EIS obwodu Randlesa](docs/img/08-eis.png)

Co umie: CV, LSV, DPV, SWV, chronoamperometria, OCP i EIS (także „przy OCP”: najpierw OCP, potem EIS przy zmierzonym potencjale) z wykresami na żywo, gotowe ustawienia (presety) i własne zestawy parametrów, porównywanie pomiarów, pliki CSV (zgodne z `potctl`), JSON i PNG, dopasowanie obwodu zastępczego do EIS z kontrolą danych (Kramers–Kronig), piki w CV, DPV i SWV, krzywa kalibracyjna, self-test, kalibracja RTIA, złącze J3, aktualizacja firmware i tryb demo. Interfejs po angielsku albo po polsku, jasny albo ciemny.

**Dwa tryby interfejsu** (⚙ Ustawienia, wybór zapamiętany w przeglądarce): **Prosty** (domyślny, dla chemika albo studenta: technika, parametry, Start/Stop, wykres, zapis) i **Zaawansowany** (zakładki Urządzenie, Serwis i Log, wszystkie parametry w jednostkach protokołu, szczegóły techniczne). Przy pierwszym wejściu pokazuje się krótki przewodnik.

## Uruchomienie (dla programisty)
Potrzebny Node.js 22.
```bash
npm ci
```
```bash
npm run dev
```
Otwórz adres z konsoli (np. http://localhost:5173), naciśnij **Connect** i wybierz port płytki.

## Testy i build
```bash
npm run typecheck
```
```bash
npm test
```
```bash
npm run build
```
Gotowa aplikacja trafia do `dist/`. To zwykłe pliki: można je wgrać na dowolny serwer https.

## Test w przeglądarce bez płytki
`simdev` to firmware SIM uruchomione na PC (repo `ad5940_firmware`, `tools/simdev`). Skrypt uruchamia aplikację w Chromium i zamiast portu USB podłącza `simdev`. Ustawia interfejs zaawansowany i przechodzi kolejno przez self-test, CV z formularza, błędne pole, EIS (przy OCP, czyli dwa pomiary), przerwany CA, a potem pliki: CSV, PNG, porównanie, otwarcie plików potctl i zapis na żywo, a na koniec kalibrację RTIA, 3V3_AUX, I2C i restart do bootloadera. Z `--shots` zapisuje zrzut ekranu po każdym kroku:
```bash
NODE_PATH=$(npm root -g) node tools/smoke-simdev.mjs --simdev ../ad5940_firmware/build-tests/simdev/simdev --shots zrzuty
```
Potrzebny jest Playwright zainstalowany globalnie (`npm i -g playwright`).

## Tryb demo (bez urządzenia)
Przycisk **Wypróbuj demo** obok „Połącz” uruchamia symulowany potencjostat w przeglądarce: sztuczną celkę (rezystor 10 kΩ albo obwód Randlesa) z odrobiną szumu, tak jak firmware SIM. Działa w każdej przeglądarce, także bez Web Serial. Adres z `?demo` łączy od razu: https://app.potentiostat.wavecross.eu/?demo

Celkę wybierasz w żółtej plakietce „Demo” na górnym pasku (presety testowe przełączają ją same), a prędkość zegara (1×, 10×, 100×) w interfejsie zaawansowanym, zakładka Urządzenie. Wyniki z demo nie są prawdziwymi pomiarami: pliki mają w nagłówku `info.board: demo`.

Test w przeglądarce bez Web Serial (przewodnik, oba tryby, presety, EIS przy OCP, analiza EIS, piki i kalibracja, motyw ciemny, serwis, licencje):
```bash
NODE_PATH=$(npm root -g) node tools/smoke-demo.mjs --shots zrzuty
```

## Zrzuty ekranu do instrukcji
Zrzuty robi skrypt z trybu demo: polskie do `docs/img/`, angielskie do `docs/img/en/`. Okno ma 1440×900. Po zmianie wyglądu wystarczy go uruchomić ponownie:
```bash
npm run build
```
```bash
NODE_PATH=$(npm root -g) node tools/screenshots.mjs --lang pl
```
```bash
NODE_PATH=$(npm root -g) node tools/screenshots.mjs --lang en
```

## Pliki pomiarów
- **CSV** ma układ potctl (`# klucz: wartość`, potem kolumny `n,t_us,...`), więc pliki z aplikacji czyta potctl i odwrotnie. Python: `pandas.read_csv(plik, comment="#")`.
- **Format CSV „Excel PL”** (średnik, przecinek dziesiętny) otwiera się dwuklikiem w polskim Excelu. Aplikacja czyta oba warianty.
- **JSON** zawiera wszystkie metadane i dane w kolumnach; wczytuje się z powrotem bez strat.
- **Format CSV** wybierasz w ⚙ Ustawienia.
- **Zapis w trakcie pomiaru** (pole pod Start, interfejs zaawansowany) zapisuje każdy punkt od razu do pliku. Przydaje się przy długich pomiarach, bo pamięć strony trzyma najwyżej 1 mln punktów na pomiar.
- Przykładowe pliki potctl: `tests/fixtures/potctl/`.

## Kalibracja i serwis
Zakładka „Serwis” (interfejs zaawansowany): kalibracja RTIA (przed nią odłącz celkę od J2), zasilanie 3V3_AUX i skan I2C złącza J3, restart i aktualizacja firmware (plik `ad5941_pot.uf2`, dysk RPI-RP2).

## Nowe wydanie firmware na stronie
Strona udostępnia najnowszy firmware płytki w `public/firmware/`: plik `ad5941_pot-<wersja>.uf2`, opis `latest.json` (wersja, commit, rozmiar, SHA-256, czy był testowany na sprzęcie), `LICENSE-ADI.txt` (pełne licencje kodu Analog Devices) i `THIRD_PARTY_LICENSES.txt` (Pico SDK, TinyUSB). Dlaczego wolno publikować plik z kodem ADI: `docs/LICENSES.md` w repo firmware. SHA-256 to „odcisk palca” pliku: pozwala sprawdzić, że pobrany plik jest dokładnie tym opublikowanym. Aplikacja pokazuje wersję, link i to, czy podłączona płytka ma ten sam firmware. Repo firmware zostaje prywatne.

Podmiana przy nowym wydaniu:
1. W `ad5940_firmware` podnieś wersję firmware (pole `fw` w `info`), jeśli zmienił się kod. Skrypt nie nadpisze pliku o tej samej wersji i innej zawartości bez `--force`.
2. Gdy CI na `main` firmware jest zielone, pobierz artefakt `firmware-<commit>` z tego uruchomienia (Actions → uruchomienie → Artifacts) i rozpakuj. Albo poleceniem `gh` (numer uruchomienia jest w adresie strony Actions):
   ```bash
   gh run download <numer-uruchomienia> -R tutu5909/ad5940_firmware -D fw
   ```
3. W tym repo uruchom (wersja i 10 znaków commitu, takie jak w `info`):
   ```bash
   node tools/publish-firmware.mjs --uf2 fw/firmware-<commit>/ad5941_pot.uf2 --fw 0.1.1 --git 0123456789
   ```
   Skrypt sprawdza, że to obraz UF2 dla RP2040 i firmware płytki (nie SIM), oraz że wersja i commit są w pliku. Usuwa stary `.uf2` i zapisuje `latest.json`.
   Bez `--hw-tested` aplikacja oznacza plik jako „pre-release – nie testowany na sprzęcie”. Dodaj `--hw-tested` dopiero wtedy, gdy ten firmware działał na prawdziwej płytce.
4. Jeśli w firmware zmieniła się wersja Pico SDK, TinyUSB albo bibliotek ADI, zaktualizuj `public/firmware/THIRD_PARTY_LICENSES.txt` i `public/firmware/LICENSE-ADI.txt` według `docs/LICENSES.md` firmware.
5. `npm test` (sprawdza zgodność `latest.json` z plikiem), commit, PR do `main`. Po scaleniu Pages publikuje nowy plik.

## Nagrane sesje do testów
Testy protokołu (`tests/sessions.test.ts`) odtwarzają rozmowy nagrane z `simdev`. Plik `tests/fixtures/<nazwa>.session` to linie `>>` (aplikacja → urządzenie) i `<<` (urządzenie → aplikacja), tak jak w przykładach z PROTOCOL.md. Scenariusze opisuje `tests/fixtures/sessions.json`. Po zmianie firmware albo scenariusza nagraj je od nowa:
```bash
node tools/record-sim.mjs --simdev ../ad5940_firmware/build-tests/simdev/simdev
```
Jeden scenariusz: dopisz `--only cv_r10k`. Potem `npm test` i commit nowych plików `.session`.

Walidację parametrów technik test porównuje z odpowiedziami firmware na 550 zestawów parametrów (`tests/fixtures/validation.json`). Po zmianie granic w firmware nagraj je od nowa:
```bash
node tools/record-validation.mjs --simdev ../ad5940_firmware/build-tests/simdev/simdev
```

Wzorce do testów analizy EIS liczy biblioteka impedance.py (tylko do testów, aplikacja jej nie używa):
```bash
python3 -m venv venv && venv/bin/pip install impedance==1.7.1 pandas matplotlib altair
```
```bash
venv/bin/python tools/eis-reference.py
```
Krzywe o znanych pikach i wzorzec krzywej kalibracyjnej (numpy i scipy):
```bash
venv/bin/python tools/peaks-reference.py
```

## Publikacja (GitHub Pages)
Każdy push do `main` uruchamia workflow `deploy` (`.github/workflows/deploy.yml`): testy, build i wgranie `dist/` na GitHub Pages. Workflow można też uruchomić ręcznie (Actions → deploy → Run workflow). Gałęzie robocze i pull requesty sprawdza tylko workflow `ci`, bez publikacji.

Jednorazowe ustawienia:
1. **DNS w panelu Hostido** (strefa `wavecross.eu`): rekord (już jest)
   - typ: `CNAME`,
   - nazwa: `app.potentiostat`,
   - wartość: `tutu5909.github.io.` (z kropką na końcu, jeśli panel jej wymaga),
   - TTL: domyślny.

   CNAME to „przezwisko” domeny: mówi, że `app.potentiostat.wavecross.eu` to ten sam serwer co `tutu5909.github.io`. Zmiana DNS rozchodzi się od kilku minut do kilku godzin. Sprawdzisz ją poleceniem `nslookup app.potentiostat.wavecross.eu`.

   Strona produktu `potentiostat.wavecross.eu` to osobna strona, nie z tego repo. Przekierowuje do aplikacji stare linki z parametrami (np. `?demo`) i z `#licenses`.
2. **GitHub → repo → Settings → Pages:**
   - Source: **GitHub Actions**;
   - Custom domain: wpisz `app.potentiostat.wavecross.eu` i zapisz. Przy publikacji przez Actions GitHub bierze domenę z tego pola, a nie z pliku `public/CNAME` (plik zostaje jako zapis ustawienia);
   - gdy GitHub wystawi certyfikat (do ok. 1 h), zaznacz **Enforce HTTPS**. Web Serial działa tylko przez https.
3. **Settings → General → Default branch: `main`.** Środowisko `github-pages` pozwala publikować tylko z gałęzi domyślnej. Jeśli domyślna jest inna, workflow `deploy` kończy się błędem „Branch main is not allowed to deploy to github-pages”. Zamiast tego można w Settings → Environments → github-pages dodać `main` do „Deployment branches”.
4. Repo musi być publiczne (darmowy plan GitHub nie publikuje Pages z prywatnego repo).

## Lista zainteresowanych
Panel „O urządzeniu” ma formularz „Napisz, by zapisać się na listę”. Otwiera on program pocztowy odwiedzającego z gotowym mailem (`mailto:`), więc strona nic nie zbiera ani nie zapisuje. Adres to stała `INTEREST_EMAIL` w `src/config.ts`, obecnie `potentiostat@wavecross.eu` (Q-A08). Pusta stała ukrywa formularz.

## Dokumentacja
- `docs/GUIDE.md`, `docs/GUIDE.en.md`: instrukcja użytkownika (PL, EN),
- `docs/ROADMAP.md`: etapy prac,
- `docs/PROGRESS.md`: co zrobione,
- `docs/DECISIONS.md`: decyzje i ich powody,
- `docs/OPEN_QUESTIONS.md`: pytania do właściciela.
