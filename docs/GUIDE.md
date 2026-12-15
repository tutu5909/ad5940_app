# Instrukcja użytkownika

Aplikacja: https://potentiostat.wavecross.eu · bez urządzenia: https://potentiostat.wavecross.eu/?demo

Wersja angielska: [GUIDE.en.md](GUIDE.en.md).

Zrzuty ekranu pochodzą z trybu demo. Można je odtworzyć poleceniem `node tools/screenshots.mjs --lang pl` (README).

![Ekran startowy](img/01-start.png)

## 1. Czego potrzebujesz
- **Z płytką:** Chrome albo Edge na komputerze (Windows, macOS, Linux) i kabel USB-C. Firefox, Safari i przeglądarki na telefonie nie mają **Web Serial**, czyli funkcji, przez którą strona rozmawia z portem USB.
- **Bez płytki:** dowolna przeglądarka i przycisk **Demo**.
- Niczego nie instalujesz. Strona nie wysyła pomiarów na żaden serwer: wszystko zostaje w Twojej przeglądarce, dopóki sam nie zapiszesz pliku.

Przycisk **English / Polski** w prawym górnym rogu zmienia język.

## 2. Połączenie
![Pasek połączenia](img/02-topbar.png)

1. Podłącz płytkę przez USB.
2. Naciśnij **Połącz** i w oknie przeglądarki wybierz port płytki. Lista pokazuje tylko urządzenia Raspberry Pi (RP2040). Jeśli płytki nie ma na liście, zaznacz **pokaż wszystkie porty**.
3. Pasek pokazuje „Połączono”, nazwę płytki, wersję firmware (FW) i numer seryjny (SN).

**Rozłącz** zamyka port. Rozłączenie albo zamknięcie karty przerywa trwający pomiar: firmware wtedy odłącza elektrody.

## 3. Tryb demo
**Demo** uruchamia symulowany potencjostat w przeglądarce. To ten sam model, którego używa firmware w wersji SIM: sztuczna celka z odrobiną szumu. Żółty pasek przypomina, że to nie są prawdziwe pomiary. Pliki z demo mają w nagłówku `info.board: demo`.

W panelu **Urządzenie** wybierasz:
- **Sztuczna celka:** rezystor 10 kΩ (prąd = napięcie / 10 kΩ) albo **obwód Randlesa**. To najprostszy model celki elektrochemicznej: opór roztworu 100 Ω w szeregu z oporem przeniesienia ładunku 10 kΩ, a równolegle do niego pojemność warstwy podwójnej 100 nF.
- **Prędkość demo:** 1×, 10× albo 100×. Pomiar trwa krócej, ale czasy w danych są takie jak w prawdziwym pomiarze.

## 4. Pomiar
![Formularz CV](img/04-form.png)

1. W panelu **Pomiar** wybierz technikę:

   | Skrót | Technika | Co mierzy |
   |---|---|---|
   | CV | woltamperometria cykliczna | prąd przy potencjale zmienianym tam i z powrotem |
   | LSV | woltamperometria liniowa | to samo w jedną stronę |
   | DPV | woltamperometria pulsowa różnicowa | różnicę prądu przed impulsem i na końcu impulsu (wyraźne piki, mały prąd tła) |
   | SWV | woltamperometria fali prostokątnej | różnicę prądu w dwóch połówkach fali (szybka i czuła) |
   | CA | chronoamperometria | prąd w czasie przy stałym potencjale (do 8 kroków) |
   | OCP | potencjał obwodu otwartego | napięcie celki bez przepływu prądu |
   | EIS | spektroskopia impedancyjna | opór zmienny (impedancję) celki w funkcji częstotliwości |

2. Wpisz parametry. Liczby możesz pisać z kropką albo przecinkiem. Pod przyciskami widać, ile będzie punktów i jak długo potrwa pomiar.
3. **Więcej parametrów** zawiera rzadziej zmieniane pola, np. **I max**: największy spodziewany prąd. Od niego zależy zakres pomiaru prądu (rezystor RTIA). Mniejszy I max daje lepszą rozdzielczość, ale prąd powyżej zakresu zostanie obcięty (`ovl` w danych).
4. **Start** uruchamia pomiar, **Stop** go przerywa. **Domyślne** przywraca wartości początkowe.

Aplikacja sprawdza parametry tak samo jak firmware, zanim cokolwiek wyśle. Błędne pole jest podświetlone, a Start jest wyłączony:

![Błędny parametr](img/05-invalid.png)

Limit bezpieczeństwa: |E| ≤ 1000 mV. Po starcie pod przyciskami pojawia się wybrany zakres prądu. Jeśli firmware ostrzega, np. że prąd nie zdąży się ustalić między punktami, ostrzeżenie widać tam i w logu.

**Konwencje:** E to potencjał elektrody pracującej (WE) względem odniesienia (RE), w mV. I jest w nA, a prąd anodowy (utlenianie) jest dodatni (IUPAC).

## 5. Wykresy
![CV](img/03-cv.png)

Wykres rysuje się na żywo, a osie dopasowują się same do danych. **PNG** zapisuje obrazek wykresu z tytułem i legendą.

**Odczyt wartości:** najedź myszką na wykres. Najbliższy punkt pomiaru dostaje kółko, a od niego przerywane linie biegną do osi: pionowa w dół, pozioma do osi tej wielkości (prąd w lewo, potencjał w CA w prawo). Na osiach pojawiają się dokładne wartości, a obok punktu okienko z wartościami. W CA okienko pokazuje też potencjał w tej chwili, w Bode fazę przy tej częstotliwości, a w Nyquiście częstotliwość punktu. Przy kilku porównywanych pomiarach okienko podaje nazwę pomiaru. Podczas pomiaru odczyt nadąża za nowymi punktami.

EIS ma dwa wykresy:

![EIS](img/08-eis.png)

- **Nyquist:** część rzeczywista impedancji Z′ na osi poziomej, minus część urojona −Z″ na osi pionowej. Obwód Randlesa daje półkole: lewy koniec to opór roztworu (100 Ω), średnica to opór przeniesienia ładunku (10 kΩ).
- **Bode:** moduł |Z| i kąt fazowy φ w funkcji częstotliwości (skale logarytmiczne).

## 6. Pomiary, porównywanie, pliki
![Lista pomiarów](img/07-data.png)

Każdy pomiar trafia na listę **Pomiary**. Tam możesz:
- nadać nazwę i notatkę;
- zaznaczyć kilka pomiarów tej samej techniki, żeby zobaczyć je na jednym wykresie;
- zapisać **CSV** albo **JSON**;
- usunąć pomiar z listy (×).

![Porównanie dwóch CV](img/06-compare.png)

- **CSV** ma na początku metadane w liniach `# klucz: wartość`, potem kolumny (`n, t_us, E_mV, I_nA, ...`). Otworzysz go w Pythonie (`pandas.read_csv(plik, comment="#")`), w Originie albo w Excelu.
- **Format CSV „Excel PL”** (średnik i przecinek dziesiętny) otwiera się dwuklikiem w polskim Excelu.
- **JSON** zachowuje wszystko i wczytuje się z powrotem bez strat.
- **Otwórz pliki…** (albo przeciągnięcie pliku na panel Pomiary) wczytuje wcześniejsze pomiary, także pliki z programu `potctl`.
- **Zapisuj do pliku w trakcie pomiaru** (pole pod Start) zapisuje każdy punkt od razu na dysk. Przy długich pomiarach to bezpieczniej: strona trzyma w pamięci najwyżej 1 mln punktów na pomiar, a po przekroczeniu zostawia co drugi.

Lista znika po zamknięciu strony. Zapisz to, czego potrzebujesz.

## 7. Urządzenie
![Panel urządzenia](img/09-device.png)

- **Info:** wersja firmware, numer seryjny.
- **Stan:** czy coś trwa, wynik self-testu, zasilanie złącza J3.
- **Self-test:** sprawdza napięcia zasilania, napięcie odniesienia, temperaturę i rezystor pomiarowy. PASS oznacza, że wszystko jest w normie.
- **Przerwij:** zatrzymuje wszystko, zawsze. Firmware odłącza wtedy elektrody.

## 8. Kalibracja RTIA
![Kalibracja](img/10-calibration.png)

RTIA to rezystor, który zamienia prąd celki na napięcie. Jest ich 26 (od 200 Ω do 512 kΩ), a ich prawdziwe wartości różnią się trochę od nominalnych. Kalibracja mierzy je na wbudowanym rezystorze wzorcowym i zapisuje w pamięci płytki. Pomiary potem z nich korzystają: odpowiedź startu pokazuje „kalibracja: tak”.

1. **Odłącz celkę od złącza J2.** Kalibracja podaje prąd na wejście SE0.
2. **Kalibruj wszystkie…**, potwierdź w okienku, że celka jest odłączona.
3. Tabela pokazuje wartość nominalną, zmierzoną i odchyłkę w %. **Zapisz raport** zapisuje ją do CSV.

Kalibracja zostaje po wyłączeniu płytki i po aktualizacji firmware. **Skasuj…** wraca do wartości nominalnych. Zakres 200 Ω jest oznaczony jako mniej dokładny: bez kalibracji jego błąd to ok. −8 … +15 %.

## 9. Złącze J3
**Złącze rozszerzeń J3** ma zasilanie 3V3_AUX i magistralę I2C dla dodatkowych czujników. Zasilanie włącza się tylko przyciskiem, po potwierdzeniu. **Skanuj I2C** pokazuje adresy znalezionych urządzeń (szesnastkowo).

## 10. Aktualizacja firmware
![Firmware](img/11-firmware.png)

Strona udostępnia najnowszy firmware płytki. Do czasu pierwszego uruchomienia na prawdziwej płytce jest oznaczony jako **pre-release – nie testowany na sprzęcie**.

1. **Pobierz** plik `.uf2`. Jeśli chcesz, porównaj jego SHA-256 z podanym. To „odcisk palca” pliku: pozwala sprawdzić, że pobrałeś dokładnie ten plik.
2. **Restart do bootloadera** (albo bez połączenia: przytrzymaj SW1, naciśnij i puść SW2, puść SW1).
3. Pojawi się dysk **RPI-RP2**. Skopiuj na niego plik `.uf2`.
4. Płytka uruchomi się z nowym firmware. Połącz się i sprawdź wersję (Info).

## 11. Log komunikacji
![Log](img/12-log.png)

Log pokazuje każdą linię wysłaną do płytki (`>>`) i odebraną (`<<`). Punkty pomiaru są domyślnie ukryte. **Zapisz** zapisuje log do pliku, co przydaje się przy zgłaszaniu błędu. W polu na dole możesz wpisać komendę ręcznie, np. `status` albo `{"type":"cmd","cmd":"led","mode":"blink"}`. Opis komend: `docs/PROTOCOL.md` w repo firmware.

## 12. Licencje
![Licencje](img/13-licenses.png)

Link **Licencje** w stopce pokazuje licencję aplikacji (MIT), biblioteki wykresów uPlot (MIT) i licencje kodu w pliku firmware: Analog Devices, Pico SDK i TinyUSB. Kod Analog Devices wolno używać tylko z ich układami, czyli z AD5941 na płytce.

## 13. Lista zainteresowanych
![O urządzeniu](img/14-about.png)

Panel „O urządzeniu” (na dole lewej kolumny) ma formularz „Napisz, by zapisać się na listę”. Możesz dopisać, do czego chcesz użyć płytki. Przycisk otwiera Twój program pocztowy z gotowym mailem na `potentiostat@wavecross.eu`. Temat i treść są w języku strony. Jeśli program pocztowy się nie otworzy, napisz na ten adres sam: link jest pod przyciskiem. Strona niczego nie zapisuje.

## 14. Gdy coś nie działa
| Objaw | Co zrobić |
|---|---|
| Czerwony pasek „Ta przeglądarka nie ma Web Serial API” | Użyj Chrome albo Edge na komputerze. Strona musi być otwarta przez `https://`. |
| Płytki nie ma na liście portów | Sprawdź kabel (niektóre kable USB tylko ładują). Zaznacz „pokaż wszystkie porty”. Linux: dodaj użytkownika do grupy `dialout` i zaloguj się ponownie. |
| „Port jest otwarty, ale urządzenie nie odpowiada” | Port używa inny program (np. terminal albo `potctl`): zamknij go. Potem odłącz i podłącz płytkę. |
| „Połączenie przerwane” w trakcie pomiaru | Płytka zrestartowała się albo kabel się poruszył. Pomiar jest przerwany; dotychczasowe punkty zostają na liście. |
| Punkty z `ovl` albo płaskie odcięcia na wykresie | Prąd przekroczył zakres: zwiększ **I max** w „Więcej parametrów”. |
| Ostrzeżenie „settling” | Prąd może nie zdążyć się ustalić między punktami: wydłuż krok czasowy albo zwiększ I max (mniejszy RTIA). |
