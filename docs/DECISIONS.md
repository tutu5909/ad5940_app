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
