# Otwarte pytania

## Q-A01 Licencja aplikacji
Repo nie ma licencji, więc domyślnie nikt poza właścicielem nie może używać kodu. Jeśli aplikacja ma być pokazywana publicznie (A6), trzeba wybrać licencję, np. MIT. Decyzja należy do Miłosza.

## Q-A02 Hosting
Gdzie ma stać aplikacja: GitHub Pages (wymaga publicznego repo albo płatnego planu dla prywatnego), własny serwer, czy tylko plik zip z `dist/`? Web Serial działa tylko przez https albo localhost.

## Q-A03 Format linii `pt` (Q-005 w firmware)
Firmware oznacza format `pt` jako domyślny wariant, który czeka na potwierdzenie. Aplikacja go używa. Zmiana formatu w firmware wymaga zmiany parsera wykresów (A3) i zapisu plików (A4).

## Q-A04 USB VID/PID
Płytka ma domyślne VID:PID Pico SDK (2E8A:000A). Filtr portów szuka tylko VID 2E8A. Jeśli płytka dostanie własny VID/PID, trzeba zmienić `RPI_USB_VID` w `src/serial/webserial.ts`.
