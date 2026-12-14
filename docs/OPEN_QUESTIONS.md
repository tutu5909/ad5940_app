# Otwarte pytania

## Q-A01 Licencja aplikacji: zamknięte (2026-12-14)
MIT, autor Miłosz Krzyżewski (plik LICENSE).

## Q-A02 Hosting: zamknięte (2026-12-14), z jedną niejasnością
GitHub Pages z własną domeną (A-011). Polecenie podawało dwie domeny: `potentiostat.wavecross.eu` i `app.wavecross.eu` (CNAME i rekord DNS). Ustawiłem `app.wavecross.eu`. **Do potwierdzenia przez Miłosza.** Zmiana to jedna linia w `public/CNAME`, pole Custom domain w Settings → Pages i nazwa rekordu w DNS.

## Q-A03 Format linii `pt` (Q-005 w firmware)
Firmware oznacza format `pt` jako domyślny wariant, który czeka na potwierdzenie. Aplikacja go używa. Zmiana formatu w firmware wymaga zmiany parsera wykresów (A3) i zapisu plików (A4).

## Q-A04 USB VID/PID
Płytka ma domyślne VID:PID Pico SDK (2E8A:000A). Filtr portów szuka tylko VID 2E8A. Jeśli płytka dostanie własny VID/PID, trzeba zmienić `RPI_USB_VID` w `src/serial/webserial.ts`.
