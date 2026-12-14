# Postęp prac

Najnowszy wpis na górze. Każdy wpis: data, co zrobione, co dalej, co niepewne.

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
