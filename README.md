# ad5940_app

Aplikacja w przeglądarce do potencjostatu AD5941 + RP2040. Łączy się z płytką przez USB (Web Serial API), bez instalowania programów i bez serwera. Protokół opisuje `docs/PROTOCOL.md` w repo `ad5940_firmware`.

**Przeglądarka:** Chrome albo Edge na komputerze (Windows, macOS, Linux). Firefox i Safari nie mają Web Serial. Strona musi być otwarta przez `https://` albo `http://localhost`.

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
`simdev` to firmware SIM uruchomione na PC (repo `ad5940_firmware`, `tools/simdev`). Skrypt uruchamia aplikację w Chromium i zamiast portu USB podłącza `simdev`:
```bash
NODE_PATH=$(npm root -g) node tools/smoke-simdev.mjs --simdev ../ad5940_firmware/build-tests/simdev/simdev --shot smoke.png
```
Potrzebny jest Playwright zainstalowany globalnie (`npm i -g playwright`).

## Dokumentacja
- `docs/ROADMAP.md`: etapy prac,
- `docs/PROGRESS.md`: co zrobione,
- `docs/DECISIONS.md`: decyzje i ich powody,
- `docs/OPEN_QUESTIONS.md`: pytania do właściciela.
