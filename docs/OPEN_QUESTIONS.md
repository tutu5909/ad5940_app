# Otwarte pytania

## Q-A01 Licencja aplikacji: zamknięte (2026-12-14)
MIT, autor Miłosz Krzyżewski (plik LICENSE).

## Q-A02 Hosting: zamknięte (2026-12-14)
GitHub Pages z domeną `potentiostat.wavecross.eu` (A-011). Rekord CNAME `potentiostat` → `tutu5909.github.io.` jest w DNS Hostido.

## Q-A03 Format linii `pt` (Q-005 w firmware)
Firmware oznacza format `pt` jako domyślny wariant, który czeka na potwierdzenie. Aplikacja go używa. Zmiana formatu w firmware wymaga zmiany parsera wykresów (A3) i zapisu plików (A4).

## Q-A04 USB VID/PID
Płytka ma domyślne VID:PID Pico SDK (2E8A:000A). Filtr portów szuka tylko VID 2E8A. Jeśli płytka dostanie własny VID/PID, trzeba zmienić `RPI_USB_VID` w `src/serial/webserial.ts`.

## Q-A05 Postęp kalibracji RCAL w EIS (propozycja do firmware, bez zmian po stronie firmware)
W EIS przez mniej więcej połowę czasu (kalibracja na RCAL) nie przychodzą żadne linie. Aplikacja pokazuje „kalibracja na RCAL, pierwszy punkt po ok. ½ czasu” na podstawie `duration_ms`. Gdyby firmware wysyłał np. linię `{"type":"prog","phase":"rcal","n":k}`, pasek postępu byłby dokładny. To tylko propozycja: obecny protokół wystarcza.

## Q-A06 (2026-12-15) Skąd użytkownik pobiera plik .uf2?
Instrukcja aktualizacji w aplikacji linkuje do `https://github.com/tutu5909/ad5940_firmware/releases/latest`, ale repo firmware jest prywatne i nie ma wydań (Releases), więc dla innych link dziś nie działa. Do wyboru:
- upublicznić repo firmware i wydawać `.uf2` jako Release (CI już buduje plik);
- kopiować `.uf2` do aplikacji (`public/firmware/`) i hostować go na Pages razem z nią;
- zostawić prywatnie (link tylko dla Ciebie).

To Twoja decyzja (licencja i co publikujesz). **Domyślnie:** link do Releases; zmiana to jedna stała `FIRMWARE_RELEASES_URL` w `src/service/firmware.ts`.

## Q-A07 (2026-12-15) http → https na Pages
`http://potentiostat.wavecross.eu` nie przekierowuje na `https://`. Na `http://` przeglądarka wyłącza Web Serial, więc aplikacja nie połączy się z płytką. Włącz w Settings → Pages opcję „Enforce HTTPS” (z sesji nie mam dostępu do ustawień Pages).

