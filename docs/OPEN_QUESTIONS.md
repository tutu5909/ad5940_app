# Otwarte pytania

## Q-A01 Licencja aplikacji: zamknięte (2026-12-14)
MIT, autor Miłosz Krzyżewski (plik LICENSE).

## Q-A02 Hosting: zamknięte (2026-12-14)
GitHub Pages z domeną `potentiostat.wavecross.eu` (A-011). Rekord CNAME `potentiostat` → `tutu5909.github.io.` jest w DNS Hostido.
**Zmiana (2026-12-21):** aplikacja jest teraz pod `app.potentiostat.wavecross.eu` (CNAME `app.potentiostat` → `tutu5909.github.io.`), a główna domena to strona produktu (A-037).

## Q-A03 Format linii `pt` (Q-005 w firmware)
Firmware oznacza format `pt` jako domyślny wariant, który czeka na potwierdzenie. Aplikacja go używa. Zmiana formatu w firmware wymaga zmiany parsera wykresów (A3) i zapisu plików (A4).

## Q-A04 USB VID/PID
Płytka ma domyślne VID:PID Pico SDK (2E8A:000A). Filtr portów szuka tylko VID 2E8A. Jeśli płytka dostanie własny VID/PID, trzeba zmienić `RPI_USB_VID` w `src/serial/webserial.ts`.

## Q-A05 Postęp kalibracji RCAL w EIS (propozycja do firmware, bez zmian po stronie firmware)
W EIS przez mniej więcej połowę czasu (kalibracja na RCAL) nie przychodzą żadne linie. Aplikacja pokazuje „kalibracja na RCAL, pierwszy punkt po ok. ½ czasu” na podstawie `duration_ms`. Gdyby firmware wysyłał np. linię `{"type":"prog","phase":"rcal","n":k}`, pasek postępu byłby dokładny. To tylko propozycja: obecny protokół wystarcza.

## Q-A06 Skąd pobierać .uf2: zamknięte (2026-12-15)
Repo firmware zostaje prywatne. Plik `.uf2` z `latest.json` (wersja, SHA-256) hostujemy na Pages razem z aplikacją (DECISIONS A-022, README „Nowe wydanie firmware na stronie”).

## Q-A07 http → https na Pages: zamknięte (2026-12-15)
Miłosz włącza „Enforce HTTPS” w Settings → Pages.

## Q-A08 Adres listy zainteresowanych (2026-12-15) ✅ zamknięte
Na jaki adres e-mail mają przychodzić zgłoszenia z formularza „Napisz, by zapisać się na listę” (panel „O urządzeniu”)? Formularz otwiera program pocztowy odwiedzającego (`mailto:`), więc adres będzie widoczny publicznie w kodzie strony. Możesz chcieć osobny adres, np. alias, zamiast prywatnego.
**Odpowiedź (Miłosz, 2026-12-15):** `potentiostat@wavecross.eu` (skrzynka działa, odbiór i wysyłka sprawdzone). Wpisane w `src/config.ts`, formularz jest widoczny. Test `tools/smoke-demo.mjs` sprawdza adresata, temat i treść maila po angielsku i po polsku.
**Na później (RODO):** przy samym `mailto:` strona nic nie przechowuje. Listę maili trzymasz u siebie w poczcie. Przy wysyłce informacji zostaw w mailu sposób na wypisanie się.

## Q-A09 EIS przy OCP w firmware (propozycja do firmware, 2026-12-20): zaakceptowane, do zrobienia po testach płytki rev A
Aplikacja robi „EIS przy OCP” jako dwa pomiary (A-033). Prościej i dokładniej byłoby, gdyby firmware przyjmował `"E_dc_mV":"ocp"` (albo pole `dc_at_ocp:true` z czasem `t_ocp_ms`): sam mierzy OCP tuż przed EIS, bez przerwy między komendami, i podaje zmierzony potencjał w `ack` lub w `done` (np. `"E_dc_mV":12`). Walidacja |E dc| + 1,414 × E ac ≤ 1000 mV musiałaby się odbywać po pomiarze OCP, z błędem `bad_param` gdy się nie mieści. To tylko propozycja: obecny protokół wystarcza.
**Decyzja (Miłosz, 2026-12-21):** zaakceptowane. Do zrobienia w firmware po testach płytki rev A (styczeń 2027). Do tego czasu firmware się nie zmienia, a aplikacja robi EIS przy OCP sama (A-033). Gdy firmware dostanie tę opcję, aplikacja może z niej korzystać, jeśli `info` poda nową wersję protokołu, a przy starszym firmware zostać przy dwóch pomiarach.
