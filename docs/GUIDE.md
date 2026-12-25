# Instrukcja użytkownika

Aplikacja: https://app.potentiostat.wavecross.eu · bez urządzenia: https://app.potentiostat.wavecross.eu/?demo · strona produktu: https://potentiostat.wavecross.eu

Wersja angielska: [GUIDE.en.md](GUIDE.en.md).

Zrzuty ekranu pochodzą z trybu demo. Można je odtworzyć poleceniem `node tools/screenshots.mjs --lang pl` (README).

![Pierwsze uruchomienie](img/01-start.png)

## 1. Czego potrzebujesz
- **Z płytką:** Chrome albo Edge na komputerze (Windows, macOS, Linux) i kabel USB-C. Firefox, Safari i przeglądarki na telefonie nie mają **Web Serial**, czyli funkcji, przez którą strona rozmawia z portem USB.
- **Bez płytki:** dowolna przeglądarka i przycisk **Wypróbuj demo**.
- Niczego nie instalujesz. Strona nie wysyła pomiarów na żaden serwer: wszystko zostaje w Twojej przeglądarce, dopóki sam nie zapiszesz pliku.

Przy pierwszym wejściu otwiera się **przewodnik** w 4 krokach: podłączenie płytki, elektrody, test celki i gdzie co jest. Możesz go pominąć; wraca z **⚙ Ustawienia → Pokaż przewodnik**.

![Elektrody w złączu J2](img/02-guide-electrodes.png)

Kabel elektrod wchodzi do gniazda DE-9 **J2**: **WE** (elektroda pracująca) pin 5, zielony; **RE** (odniesienia) pin 3, biały; **CE** (pomocnicza) pin 1, czerwony; **GND** (masa i ekran) piny 2, 4, 7, 8, 9, czarny. Sztuczna celka na płytce działa ze zworką **JP1** na „CV” (rezystor 10 kΩ) albo „EIS” (obwód Randlesa).

## 2. Ekran i ustawienia
Ekran ma trzy kolumny:
- **po lewej:** technika, gotowe ustawienia, parametry, a na dole **Start / Stop** i komunikaty;
- **na środku:** duży wykres;
- **po prawej:** lista pomiarów z przyciskami zapisu.

![Ustawienia](img/16-settings.png)

**⚙ Ustawienia** (prawy górny róg):
- **Interfejs: Prosty / Zaawansowany.** Prosty (domyślny) pokazuje tylko to, co potrzebne do pomiaru. Zaawansowany dodaje zakładki **Urządzenie**, **Serwis** i **Log**, wszystkie parametry w jednostkach protokołu (ms, nA) i szczegóły techniczne (RTIA, kody błędów). Wybór zostaje po odświeżeniu strony.
- **Motyw:** jasny, ciemny albo systemowy (jak w systemie operacyjnym).
- **Język:** English / Polski.
- **Format CSV:** standardowy albo „Excel PL” (rozdział 6).
- **Pokaż wszystkie porty:** gdy płytki nie ma na liście portów.
- Linki: przewodnik, ta instrukcja, „O urządzeniu”, licencje.

## 3. Połączenie
![Pasek górny](img/02-topbar.png)

1. Podłącz płytkę przez USB.
2. Naciśnij **Połącz** i w oknie przeglądarki wybierz port płytki. Lista pokazuje tylko urządzenia Raspberry Pi (RP2040). Jeśli płytki nie ma na liście, włącz **⚙ → pokaż wszystkie porty**.
3. Pasek pokazuje „Połączono” i nazwę płytki. W interfejsie zaawansowanym także wersję firmware (FW) i numer seryjny (SN).

**Rozłącz** zamyka port. Rozłączenie albo zamknięcie karty przerywa trwający pomiar: firmware wtedy odłącza elektrody.

**Wypróbuj demo** uruchamia symulowany potencjostat w przeglądarce. To ten sam model, którego używa firmware w wersji SIM: sztuczna celka z odrobiną szumu. Żółta plakietka **Demo** przypomina, że to nie są prawdziwe pomiary; obok niej wybierasz celkę: **rezystor 10 kΩ** albo **obwód Randlesa** (opór roztworu 100 Ω w szeregu z oporem przeniesienia ładunku 10 kΩ, a równolegle do niego pojemność warstwy podwójnej 100 nF). Pliki z demo mają w nagłówku `info.board: demo`. Prędkość demo (1×, 10×, 100×) jest w interfejsie zaawansowanym, zakładka Urządzenie.

## 4. Pomiar
![Karty technik](img/15-cards.png)

1. **Wybierz technikę** na karcie. Mały rysunek pokazuje, jak zmienia się potencjał w czasie:

   | Skrót | Technika | Co mierzy |
   |---|---|---|
   | CV | woltamperometria cykliczna | prąd przy potencjale zmienianym tam i z powrotem |
   | LSV | woltamperometria liniowa | to samo w jedną stronę |
   | DPV | woltamperometria pulsowa różnicowa | różnicę prądu przed impulsem i na końcu impulsu (wyraźne piki, mały prąd tła) |
   | SWV | woltamperometria fali prostokątnej | różnicę prądu w dwóch połówkach fali (szybka i czuła) |
   | CA | chronoamperometria | prąd w czasie przy stałym potencjale (do 8 kroków) |
   | OCP | potencjał obwodu otwartego | napięcie celki bez przepływu prądu |
   | EIS | spektroskopia impedancyjna | opór zmienny (impedancję) celki w funkcji częstotliwości |

   Po wyborze karty zwijają się do paska; **Zmień** otwiera je z powrotem.

2. Albo wybierz **gotowe ustawienia** (całe parametry naraz):

   | Ustawienia | Co robi |
   |---|---|
   | Test: sztuczna celka 10 kΩ (CV) | 0 → +500 → −500 → 0 mV, 100 mV/s, zakres ±100 µA. Zworka JP1 na „CV”. Wychodzi prosta do ±50 µA, a aplikacja podaje R z nachylenia. |
   | Test: celka Randlesa (EIS) | 100 kHz → 1 Hz, 10 punktów na dekadę, 10 mV rms, E dc = 0. Zworka JP1 na „EIS”. Półokrąg o szerokości ok. 10 kΩ. |
   | Ferri/ferro w KCl (CV) | 0 → +600 → −200 → 0 mV względem Ag/AgCl, 50 mV/s, zakres ±1 mA. Np. 5 mM K₃[Fe(CN)₆] + 5 mM K₄[Fe(CN)₆] w 0,1 M KCl. Pasuje też do quasi-odniesienia Ag/AgCl (chlorkowany drut srebrny) i elektrody z grafitu (rysik ołówka): piki mogą się przesunąć o kilkadziesiąt mV i być szersze. |
   | EIS 1 Hz – 100 kHz przy OCP | najpierw 10 s OCP, potem EIS przy zmierzonym potencjale (rozdział 4.1) |
   | OCP 60 s | napięcie celki przez minutę, punkt co 0,1 s |

   W demo ustawienia testowe same przełączają sztuczną celkę. **Zapisz jako własne…** zapamiętuje obecne parametry pod Twoją nazwą (w tej przeglądarce); pojawiają się w grupie „Własne”.

3. Popraw parametry. Jednostka jest w polu. Liczby możesz pisać z kropką albo przecinkiem. W interfejsie prostym:
   - **Zakres prądu** to lista: ±1 µA, ±10 µA, ±100 µA, ±1 mA, ±3 mA. Wybierz największy prąd, jakiego się spodziewasz. Za mały zakres obcina prąd, za duży daje więcej szumu.
   - **Czasy** (CA, OCP, czekanie w EIS) są w sekundach.
   - Rzadziej zmieniane pola są w **Więcej opcji**.

   Pod polami widać, ile będzie punktów i jak długo potrwa pomiar.
4. **Start** uruchamia pomiar, **Stop** go przerywa. **Domyślne** przywraca wartości początkowe.

![Formularz po teście celki](img/04-form.png)

Aplikacja sprawdza parametry tak samo jak firmware, zanim cokolwiek wyśle. Błędne pole jest podświetlone i podaje dozwolony zakres, a Start jest wyłączony:

![Błędny parametr](img/05-invalid.png)

Limit bezpieczeństwa: |E| ≤ 1000 mV.

**Komunikaty** mówią, co się stało i co zrobić, np. „Prąd wyszedł poza zakres w 12 punktach: wybierz większy zakres prądu (np. ±1 mA) i powtórz pomiar”. Problemy z połączeniem pokazują się w prawym dolnym rogu. Techniczne szczegóły (kod błędu firmware, RTIA) widać w interfejsie zaawansowanym i w logu.

**Test celki:** po CV albo LSV, które dały prostą, aplikacja podaje opór z nachylenia, np. „R = 10,03 kΩ”. Do czasu kalibracji RTIA na płytce wynik może się różnić od prawdziwego o ok. −5 … +20 %.

**Konwencje:** E to potencjał elektrody pracującej (WE) względem odniesienia (RE), w mV. I jest w nA, a prąd anodowy (utlenianie) jest dodatni (IUPAC).

### 4.1. EIS przy OCP
![EIS przy OCP](img/17-eis-ocp.png)

EIS mierzy się zwykle przy potencjale spoczynkowym celki (OCP). Pole **Przy OCP** (domyślnie włączone) robi to w dwóch krokach:
1. pomiar OCP przez 10 s (punkt co 0,1 s);
2. EIS z potencjałem stałym (E dc) równym średniej z ostatnich 2 s OCP, zaokrąglonej do 1 mV.

Oba pomiary trafiają na listę: „OCP przed EIS” i „EIS przy OCP (E dc = … mV)”. **Stop** przerywa całość. Jeśli zmierzone OCP nie mieści się w granicach EIS (|E dc| + 1,414 × amplituda ≤ 1000 mV), EIS się nie uruchomi i aplikacja powie dlaczego. Wyłącz **Przy OCP**, żeby wpisać potencjał stały sam.

## 5. Wykresy
![CV](img/03-cv.png)

Wykres rysuje się na żywo, a osie dopasowują się same do danych. **PNG** zapisuje obrazek wykresu z tytułem i legendą (w kolorach motywu).

**Odczyt wartości:** najedź myszką na wykres. Najbliższy punkt pomiaru dostaje kółko, a od niego przerywane linie biegną do osi: pionowa w dół, pozioma do osi tej wielkości (prąd w lewo, potencjał w CA w prawo). Na osiach pojawiają się dokładne wartości, a obok punktu okienko z wartościami. W CA okienko pokazuje też potencjał w tej chwili, w Bode fazę przy tej częstotliwości, a w Nyquiście częstotliwość punktu. Przy kilku porównywanych pomiarach okienko podaje nazwę pomiaru. Podczas pomiaru odczyt nadąża za nowymi punktami.

EIS ma dwa wykresy, jeden nad drugim:

![EIS](img/08-eis.png)

- **Nyquist:** część rzeczywista impedancji Z′ na osi poziomej, minus część urojona −Z″ na osi pionowej, w tej samej skali na obu osiach, więc półkole jest okrągłe. Obwód Randlesa daje półkole: lewy koniec to opór roztworu (100 Ω), średnica to opór przeniesienia ładunku (10 kΩ).
- **Bode:** moduł |Z| i kąt fazowy φ w funkcji częstotliwości (skale logarytmiczne).

### 5.1. Analiza EIS: dopasowanie obwodu
Przy pomiarze EIS nad listą pomiarów jest panel **Analiza EIS**. Zamienia on krzywą na liczby. Program szuka takich wartości oporów i pojemności, żeby **obwód zastępczy** (prosty układ elektroniczny, który zachowuje się jak celka) dał tę samą krzywą co pomiar.

![Wybór obwodu](img/20-circuits.png)

1. Wybierz obwód. Jeśli nie wiesz który, zacznij od **Randlesa**.

   | Obwód | Co to jest | Kiedy |
   |---|---|---|
   | Randles | opór roztworu Rs, opór przeniesienia ładunku Rct i pojemność warstwy podwójnej Cdl | jeden okrągły półokrąg; sztuczna celka |
   | Randles z CPE | zamiast Cdl **CPE**, czyli „niedoskonały kondensator” | półokrąg spłaszczony (grafit, elektrody sitodrukowane) |
   | Randles z dyfuzją | dodatkowo element **Warburga** (σ): reakcja czeka na dopływ substancji | za półokręgiem prosty ogon ok. 45° |
   | Dwie stałe czasowe | dwa procesy, każdy z własnym R i C | dwa półokręgi albo jeden zniekształcony |

2. Naciśnij **Dopasuj obwód**. Obliczenia trwają ułamek sekundy i nie przeszkadzają trwającemu pomiarowi.

![Wynik dopasowania](img/21-eis-fit.png)

Punkty na wykresach to pomiar, linia to dopasowanie. W panelu:
- **Czy krzywa pasuje** i średnie odchylenie w % |Z|. Gdy nie pasuje, wartości nic nie znaczą: spróbuj innego obwodu.
- **Wartości** z błędem standardowym (±). To niepewność z rozrzutu punktów, bez błędu samego przyrządu. Żółta uwaga pod wartością oznacza, że nie wolno na niej polegać: dane jej nie wyznaczają albo szczyt półokręgu jest poza zmierzonym zakresem. „Nie wyznaczono” zamiast liczby znaczy, że w danych nic o niej nie ma, np. gdy szukasz dyfuzji, której nie było.
- **Kontrola danych.** Test Kramersa–Kroniga (metoda Lin-KK) sprawdza, czy taką krzywą w ogóle może dać celka, która nie zmienia się w czasie. Wynik to zdanie: „Dane są spójne” albo np. „Dane są niespójne poniżej 1 Hz. Prawdopodobnie próbka zmieniała się w trakcie pomiaru”. Test nie wykryje wszystkiego: bardzo powolna zmiana próbki może wyglądać jak zwykła krzywa.

**Zapis wyniku:** **Kopiuj** daje tabelę do wklejenia do arkusza, **CSV** osobny plik z wartościami (`…_fit.csv`). Wynik jest też w **JSON** pomiaru (po otwarciu pliku wraca do panelu) i na **PNG**. Plik CSV z samym pomiarem się nie zmienia.

**Interfejs zaawansowany** dodaje:
- **R + RC**: ten sam wzór co Randles, z neutralnymi nazwami;
- **własny obwód** w zapisie `R0-p(R1-W1,CPE1)`: „-” to połączenie szeregowe, `p(a,b)` równoległe; elementy R, C, L, CPE, W, Wo, Ws;
- zakres częstotliwości do dopasowania, np. bez niespójnych punktów poniżej 1 Hz;
- szczegóły (χ², Lin-KK, silnie powiązane parametry) i plik **CSV: krzywa** z krzywą i odchyleniami.

![Ciemny motyw](img/18-dark.png)

### 5.2. Analiza CV, DPV i SWV: piki
Przy pomiarze CV, DPV lub SWV nad listą pomiarów jest panel **Piki**. Naciśnij **Znajdź piki**. Sztuczna celka to rezystor, więc pików nie ma i program to powie. Zrzuty poniżej pokazują krzywe symulowane.

![Piki w CV](img/22-peaks.png)

Każdy pik ma numer na wykresie, a w panelu:
- **potencjał** szczytu, który mówi, *co* reaguje;
- **wysokość**, czyli prąd od **linii bazowej** (przerywana linia: prąd, jaki byłby bez piku) do szczytu. Mówi, *ile* tego jest;
- **pole** pod pikiem (DPV, SWV) albo **ładunek** (CV).

W CV program łączy pik utleniania z pikiem redukcji w **parę**:
- **ΔEp**, odległość pików. Około 59 mV oznacza szybką reakcję z jednym elektronem. Więcej: reakcja jest wolna albo roztwór ma duży opór;
- **E½**, środek między pikami, blisko potencjału formalnego (cecha danej substancji);
- **stosunek wysokości**. Blisko 1: wszystko, co się utleniło, dało się zredukować z powrotem.

**Poprawianie ręczne.** Naciśnij **Popraw** przy piku. Na wykresie pojawią się dwa uchwyty. Przeciągnij je, wpisz liczby w panelu albo użyj strzałek (z Shift krok 10 mV). Wyniki zmieniają się na bieżąco.

![Granice piku](img/23-peak-bounds.png)

Linia bazowa ma dwa rodzaje:

| Linia bazowa | Gdzie ustawić uchwyty | Kiedy |
|---|---|---|
| Prosta między stopami piku | po obu stronach piku, tam gdzie prąd wraca do tła | DPV, SWV; w CV substancja osadzona na elektrodzie |
| Przedłużenie odcinka przed pikiem | na płaskim odcinku przed pikiem | CV substancji w roztworze |

Możesz też **dodać** lub **usunąć pik**. **Wróć do automatycznych** cofa ręczne zmiany. Gdy CV ma kilka cykli, program bierze ostatni; inny wybierzesz z listy.

Na mocno wygiętym tle prosta linia bazowa zaniża małe piki. Porównuj wtedy tylko pomiary zrobione w tych samych warunkach.

**Zapis:** **Kopiuj** daje tabelę do arkusza, **CSV** osobny plik (`…_peaks.csv`). Piki są też w **JSON** pomiaru i na **PNG**. Plik CSV z samym pomiarem się nie zmienia.

### 5.3. Krzywa kalibracyjna: ile jest substancji
Wysokość piku rośnie ze stężeniem. Gdy zmierzysz kilka roztworów o znanym stężeniu (**wzorców**), program poprowadzi przez nie prostą i odczyta z niej stężenie nieznanej próbki.

![Krzywa kalibracyjna](img/24-calibration.png)

1. Zmierz wzorce tą samą techniką i z tymi samymi ustawieniami. Zalecane jest co najmniej 5 stężeń, minimum to 3 pomiary.
2. W panelu **Piki** otwórz **Krzywa kalibracyjna**, wybierz jednostkę i wpisz stężenia. Piki program znajdzie sam.
3. Próbkę o nieznanym stężeniu zostaw pustą, wybierz ją i naciśnij **Znajdź piki**. Jej stężenie jest w wierszu **c**.

Wynik:
- **R²**: jak dobrze punkty leżą na prostej (1 = idealnie);
- **LOD, granica wykrywalności** = 3,3·s/|b|: najmniejsze stężenie, które da się odróżnić od zera;
- **LOQ, granica oznaczalności** = 10·s/|b|: najmniejsze stężenie, które da się sensownie zmierzyć.

We wzorach b to nachylenie prostej, a s rozrzut punktów wokół niej. Wzory pochodzą z wytycznych ICH Q2. Żółta uwaga mówi, kiedy wynikowi nie ufać, np. przy zbyt małej liczbie stężeń. Stężenia zapisują się w **JSON** każdego pomiaru.

## 6. Pomiary, porównywanie, pliki
![Lista pomiarów](img/07-data.png)

Każdy pomiar trafia na listę **Pomiary** (prawa kolumna). Tam możesz:
- nadać nazwę i notatkę;
- zaznaczyć kilka pomiarów tej samej techniki, żeby zobaczyć je na jednym wykresie;
- zapisać **CSV** albo **JSON**;
- usunąć pomiar z listy (×).

![Porównanie dwóch CV](img/06-compare.png)

- **CSV** ma na początku metadane w liniach `# klucz: wartość`, potem kolumny (`n, t_us, E_mV, I_nA, ...`). Otworzysz go w Pythonie (`pandas.read_csv(plik, comment="#")`), w Originie albo w Excelu.
- **⚙ → Format CSV „Excel PL”** (średnik i przecinek dziesiętny) otwiera się dwuklikiem w polskim Excelu.
- **JSON** zachowuje wszystko i wczytuje się z powrotem bez strat.
- **Otwórz pliki…** (albo przeciągnięcie pliku na listę) wczytuje wcześniejsze pomiary, także pliki z programu `potctl`.
- **Zapisuj do pliku w trakcie pomiaru** (interfejs zaawansowany, pod Start) zapisuje każdy punkt od razu na dysk. Przy długich pomiarach to bezpieczniej: strona trzyma w pamięci najwyżej 1 mln punktów na pomiar, a po przekroczeniu zostawia co drugi.

Lista znika po zamknięciu strony. Zapisz to, czego potrzebujesz.

## 7. Interfejs zaawansowany: Urządzenie
![Interfejs zaawansowany](img/19-advanced.png)

Prawa kolumna ma zakładki **Pomiary / Urządzenie / Serwis / Log**. Pod Start widać wybrany rezystor RTIA, pełny zakres prądu i to, czy pomiar używa kalibracji.

![Panel urządzenia](img/09-device.png)

- **Info:** wersja firmware, numer seryjny.
- **Stan:** czy coś trwa, wynik self-testu, zasilanie złącza J3.
- **Self-test:** sprawdza napięcia zasilania, napięcie odniesienia, temperaturę i rezystor pomiarowy. PASS oznacza, że wszystko jest w normie.
- **Przerwij:** zatrzymuje wszystko, zawsze. Firmware odłącza wtedy elektrody.
- **Prędkość demo** (tylko w demo).

## 8. Serwis: kalibracja RTIA
![Kalibracja](img/10-calibration.png)

RTIA to rezystor, który zamienia prąd celki na napięcie. Jest ich 26 (od 200 Ω do 512 kΩ), a ich prawdziwe wartości różnią się trochę od nominalnych. Kalibracja mierzy je na wbudowanym rezystorze wzorcowym i zapisuje w pamięci płytki. Pomiary potem z nich korzystają: pod Start widać „kalibracja: tak”.

1. **Odłącz celkę od złącza J2.** Kalibracja podaje prąd na wejście SE0.
2. **Kalibruj wszystkie…**, potwierdź w okienku, że celka jest odłączona.
3. Tabela pokazuje wartość nominalną, zmierzoną i odchyłkę w %. **Zapisz raport** zapisuje ją do CSV.

Kalibracja zostaje po wyłączeniu płytki i po aktualizacji firmware. **Skasuj…** wraca do wartości nominalnych. Zakres 200 Ω jest oznaczony jako mniej dokładny: bez kalibracji jego błąd to ok. −8 … +15 %.

## 9. Serwis: złącze J3
**Złącze rozszerzeń J3** ma zasilanie 3V3_AUX i magistralę I2C dla dodatkowych czujników. Zasilanie włącza się tylko przyciskiem, po potwierdzeniu. **Skanuj I2C** pokazuje adresy znalezionych urządzeń (szesnastkowo).

## 10. Serwis: aktualizacja firmware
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

Link **Licencje** w stopce (albo w ⚙) pokazuje licencję aplikacji (MIT), biblioteki wykresów uPlot (MIT) i licencje kodu w pliku firmware: Analog Devices, Pico SDK i TinyUSB. Kod Analog Devices wolno używać tylko z ich układami, czyli z AD5941 na płytce.

## 13. Lista zainteresowanych
![O urządzeniu](img/14-about.png)

Panel „O urządzeniu” (pod listą pomiarów; **⚙ → O urządzeniu** przewija do niego) ma formularz „Napisz, by zapisać się na listę”. Możesz dopisać, do czego chcesz użyć płytki. Przycisk otwiera Twój program pocztowy z gotowym mailem na `potentiostat@wavecross.eu`. Temat i treść są w języku strony. Jeśli program pocztowy się nie otworzy, napisz na ten adres sam: link jest pod przyciskiem. Strona niczego nie zapisuje.

## 14. Gdy coś nie działa
| Komunikat | Co zrobić |
|---|---|
| „Ta przeglądarka nie połączy się z płytką” | Użyj Chrome albo Edge na komputerze. Strona musi być otwarta przez `https://`. |
| Płytki nie ma na liście portów | Sprawdź kabel (niektóre kable USB tylko ładują). Włącz ⚙ → pokaż wszystkie porty. Linux: dodaj użytkownika do grupy `dialout` i zaloguj się ponownie. |
| „Wybrany port nie odpowiada” | Port używa inny program (np. terminal albo `potctl`): zamknij go. Potem odłącz i podłącz płytkę. |
| „Płytka rozłączyła się w czasie pomiaru” | Płytka zrestartowała się albo kabel się poruszył. Dotychczasowe punkty zostają na liście. |
| „Prąd wyszedł poza zakres w N punktach” | Wybierz większy **zakres prądu**. |
| „Prąd może nie nadążać za zmianą potencjału” | Zmniejsz szybkość skanu (w CA: próbkuj rzadziej) albo wybierz większy zakres prądu. |
| „Ten zakres prądu jest mniej dokładny” | Zakres ±3 mA (RTIA 200 Ω) bez kalibracji ma błąd ok. −8 … +15 %. Przy mniejszych prądach wybierz mniejszy zakres. |
| „Pomiar OCP przed EIS się nie udał” | Sprawdź elektrody albo wyłącz „Przy OCP” i wpisz potencjał stały sam. |
