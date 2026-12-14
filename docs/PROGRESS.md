# Postęp prac

Najnowszy wpis na górze. Każdy wpis: data, co zrobione, co dalej, co niepewne.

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
