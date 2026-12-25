# Plan prac

Etapy po kolei. Każdy kończy się testami, wpisem w PROGRESS, commitem i pushem na gałąź roboczą.

- [x] **A1 Szkielet i połączenie.** Vite + TS, Web Serial, komendy `info`, `status`, `selftest`, `abort`, log komunikacji z wpisywaniem komend, przełącznik EN/PL, CI.
- [x] **A2 Warstwa protokołu i testy.** Parser JSON Lines, kolejka komend z `id`, limity czasu, `abort`, restart i zerwanie połączenia. Testy Vitest na sesjach nagranych z `simdev` (`tests/fixtures`), skrypt do nagrywania.
- [x] **A3 Techniki.** Formularze CV, LSV, CA, DPV, SWV, OCP, EIS z walidacją jak w firmware (D-039, D-050), start i stop, wykres na żywo w uPlot (CV/LSV/DPV/SWV: I–E, CA/OCP: I–t albo E–t, EIS: Nyquist + Bode), ostrzeżenia z `ack` (`warn`, `low_accuracy`).
- [x] **A4 Zapis i odczyt.** CSV (układ potctl, wariant Excel PL) i JSON z metadanymi (parametry, wersja FW, numer seryjny, data), otwieranie plików aplikacji i potctl, zapis do pliku w trakcie pomiaru, PNG wykresu, kilka pomiarów na jednym wykresie.
- [x] **A5 Kalibracja i serwis.** `cal_rtia`, `cal_get`, `cal_clear`, `aux_power`, `i2c_scan`, `reboot_bootsel`, instrukcja aktualizacji firmware.
- [x] **A6 Tryb demo.** Wbudowany model sztucznej celki jak w SIM, bez urządzenia.
- [x] **A7 Dokumentacja i wydanie.** README, instrukcja ze zrzutami ekranu, build do `dist/`.
- [x] **A8 Prostszy interfejs (UX).** Tryb prosty (domyślny) i zaawansowany, trzy kolumny, karty technik, presety i własne zestawy, przewodnik pierwszego uruchomienia, zrozumiałe komunikaty, motyw jasny i ciemny, EIS przy OCP.
- [x] **A9 Analiza EIS.** Dopasowanie obwodu zastępczego (Randles, z CPE, z Warburgiem, dwie stałe czasowe, R + RC, własny) z niepewnością i ostrzeżeniami, kontrola danych Lin-KK, krzywa na Nyquiście i Bodem, wynik w JSON, PNG i osobnym CSV, obliczenia w osobnym wątku.
- [ ] **A10 Analiza CV, DPV, SWV.** Piki (linia bazowa, potencjał, wysokość, pole, w CV odległość i stosunek), automatycznie i z ręczną poprawką; krzywa kalibracyjna z R² i granicą wykrywalności.
