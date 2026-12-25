# User guide

App: https://app.potentiostat.wavecross.eu · without a device: https://app.potentiostat.wavecross.eu/?demo · product page: https://potentiostat.wavecross.eu/en/

Polish version: [GUIDE.md](GUIDE.md).

The screenshots come from the demo mode. Run `node tools/screenshots.mjs --lang en` to make them again (README).

![First start](img/en/01-start.png)

## 1. What you need
- **With the board:** Chrome or Edge on a desktop computer (Windows, macOS, Linux) and a USB-C cable. Firefox, Safari and mobile browsers have no **Web Serial**, the browser feature that lets a web page talk to a USB serial port.
- **Without the board:** any browser and the **Try the demo** button.
- Nothing to install. The page sends no measurements to any server: everything stays in your browser until you save a file yourself.

On the first visit a four-step **guide** opens: connecting the board, the electrodes, the cell test and where things are. You can skip it; it comes back from **⚙ Settings → Show the guide**.

![Electrodes in socket J2](img/en/02-guide-electrodes.png)

The electrode cable goes to the DE-9 socket **J2**: **WE** (working electrode) pin 5, green; **RE** (reference) pin 3, white; **CE** (counter electrode) pin 1, red; **GND** (ground and shield) pins 2, 4, 7, 8, 9, black. The dummy cell on the board works with the jumper **JP1** on "CV" (a 10 kΩ resistor) or "EIS" (a Randles circuit).

## 2. Screen and settings
The screen has three columns:
- **left:** the technique, ready settings, parameters, and at the bottom **Start / Stop** and the messages;
- **centre:** a large plot;
- **right:** the list of measurements with the save buttons.

![Settings](img/en/16-settings.png)

**⚙ Settings** (top right corner):
- **Interface: Simple / Advanced.** Simple (the default) shows only what a measurement needs. Advanced adds the **Device**, **Service** and **Log** tabs, every parameter in protocol units (ms, nA) and the technical details (RTIA, error codes). The choice is kept after a reload.
- **Theme:** light, dark or system (as the operating system).
- **Language:** English / Polski.
- **CSV format:** standard or "Excel PL" (section 6).
- **Show all serial ports:** when the board is not in the port list.
- Links: the guide, this manual, "About the device", licences.

## 3. Connecting
![Top bar](img/en/02-topbar.png)

1. Plug the board in over USB.
2. Press **Connect** and pick the board's port in the browser's window. The list shows only Raspberry Pi (RP2040) devices. If the board is not on it, turn on **⚙ → show all serial ports**.
3. The bar shows "Connected" and the board name. The advanced interface also shows the firmware version (FW) and the serial number (SN).

**Disconnect** closes the port. Disconnecting or closing the tab stops a running measurement, and the firmware then disconnects the electrodes.

**Try the demo** starts a simulated potentiostat in the browser. It is the same model the SIM build of the firmware uses: a dummy cell with a little noise. A yellow **Demo** badge reminds you that the data are not real measurements; next to it you choose the cell: a **10 kΩ resistor** or a **Randles circuit** (solution resistance 100 Ω in series with a charge-transfer resistance of 10 kΩ, which has the 100 nF double-layer capacitance in parallel). Files from the demo have `info.board: demo` in their header. The demo speed (1×, 10×, 100×) is in the advanced interface, Device tab.

## 4. Measuring
![Technique cards](img/en/15-cards.png)

1. **Choose a technique** on its card. The small drawing shows how the potential changes in time:

   | Short | Technique | What it measures |
   |---|---|---|
   | CV | cyclic voltammetry | current while the potential goes back and forth |
   | LSV | linear sweep voltammetry | the same in one direction |
   | DPV | differential pulse voltammetry | the current difference before a pulse and at its end (clear peaks, low background) |
   | SWV | square wave voltammetry | the current difference between the two halves of the wave (fast and sensitive) |
   | CA | chronoamperometry | current over time at a constant potential (up to 8 steps) |
   | OCP | open circuit potential | the cell voltage with no current flowing |
   | EIS | impedance spectroscopy | the AC resistance (impedance) of the cell against frequency |

   After the choice the cards fold into a bar; **Change** opens them again.

2. Or choose **ready settings** (all parameters at once):

   | Settings | What it does |
   |---|---|
   | Test: dummy cell 10 kΩ (CV) | 0 → +500 → −500 → 0 mV, 100 mV/s, range ±100 µA. Jumper JP1 on "CV". A straight line up to ±50 µA; the app gives R from its slope. |
   | Test: Randles cell (EIS) | 100 kHz → 1 Hz, 10 points per decade, 10 mV rms, E dc = 0. Jumper JP1 on "EIS". A semicircle about 10 kΩ wide. |
   | Ferri/ferrocyanide in KCl (CV) | 0 → +600 → −200 → 0 mV vs Ag/AgCl, 50 mV/s, range ±1 mA. E.g. 5 mM K₃[Fe(CN)₆] + 5 mM K₄[Fe(CN)₆] in 0.1 M KCl. Also fits a quasi-reference Ag/AgCl (chloridized silver wire) and a graphite electrode (pencil lead): the peaks may shift by tens of mV and be wider. |
   | EIS 1 Hz – 100 kHz at OCP | first 10 s of OCP, then EIS at the measured potential (section 4.1) |
   | OCP 60 s | the cell voltage for a minute, a point every 0.1 s |

   In the demo the test settings switch the dummy cell themselves. **Save as my own…** keeps the present parameters under your name (in this browser); they appear in the "Your own" group.

3. Adjust the parameters. The unit is inside the field. Numbers may use a dot or a comma. In the simple interface:
   - **Current range** is a list: ±1 µA, ±10 µA, ±100 µA, ±1 mA, ±3 mA. Choose the largest current you expect. Too small a range clips the current; too large a range gives more noise.
   - **Times** (CA, OCP, the wait in EIS) are in seconds.
   - Fields changed less often are under **More options**.

   Under the fields you see how many points the run will have and how long it takes.
4. **Start** runs the measurement, **Stop** ends it. **Defaults** restores the initial values.

![Form after the cell test](img/en/04-form.png)

The app checks the parameters as the firmware does, before it sends anything. A wrong field is marked and gives the allowed range, and Start is disabled:

![Invalid parameter](img/en/05-invalid.png)

Safety limit: |E| ≤ 1000 mV.

**Messages** say what happened and what to do, e.g. "The current went over the range in 12 points: choose a larger current range (e.g. ±1 mA) and measure again". Connection problems appear in the bottom right corner. The technical details (the firmware's error code, RTIA) are in the advanced interface and in the log.

**Cell test:** after a CV or LSV that gave a straight line, the app gives the resistance from the slope, e.g. "R = 10.03 kΩ". Until the RTIA is calibrated on the board the reading can differ from the true value by about −5 … +20 %.

**Conventions:** E is the potential of the working electrode (WE) against the reference (RE), in mV. I is in nA, and the anodic (oxidation) current is positive (IUPAC).

### 4.1. EIS at OCP
![EIS at OCP](img/en/17-eis-ocp.png)

EIS is usually measured at the rest potential of the cell (OCP). The **At OCP** box (on by default) does it in two steps:
1. OCP for 10 s (a point every 0.1 s);
2. EIS with the DC potential (E dc) equal to the mean of the last 2 s of the OCP, rounded to 1 mV.

Both measurements go to the list: "OCP before EIS" and "EIS at OCP (E dc = … mV)". **Stop** ends the whole sequence. If the measured OCP does not fit the EIS limits (|E dc| + 1.414 × amplitude ≤ 1000 mV), the EIS does not start and the app says why. Turn **At OCP** off to give the DC potential yourself.

## 5. Plots
![CV](img/en/03-cv.png)

The plot is drawn live and the axes follow the data. **PNG** saves a picture of the plot with a title and a legend (in the colours of the theme).

**Reading values:** move the mouse over the plot. The nearest measured point gets a circle, and dashed lines run from it to the axes: a vertical one down, a horizontal one to the axis of that quantity (current to the left, the CA potential to the right). The axes show the exact values, and a box next to the point lists them. In CA the box also gives the potential at that moment, in Bode the phase at that frequency, and in Nyquist the frequency of the point. With several measurements compared, the box names the measurement. During a run the read-out follows the new points.

EIS has two plots, one above the other:

![EIS](img/en/08-eis.png)

- **Nyquist:** the real part of the impedance Z′ on the horizontal axis, minus the imaginary part −Z″ on the vertical one, in the same scale on both axes, so a semicircle is round. A Randles circuit gives a semicircle: its left end is the solution resistance (100 Ω), its diameter the charge-transfer resistance (10 kΩ).
- **Bode:** the magnitude |Z| and the phase angle φ against frequency (log scales).

### 5.1. EIS analysis: fitting a circuit
With an EIS measurement on the plot, the panel **EIS analysis** stands above the list of measurements. It turns the curve into numbers. The program looks for the resistances and capacitances with which an **equivalent circuit** (a simple electronic circuit that behaves like the cell) gives the same curve as the measurement.

![Choice of the circuit](img/en/20-circuits.png)

1. Choose a circuit. If you do not know which, start with **Randles**.

   | Circuit | What it is | When |
   |---|---|---|
   | Randles | solution resistance Rs, charge-transfer resistance Rct and double-layer capacitance Cdl | one round semicircle; the dummy cell |
   | Randles with CPE | a **CPE**, an “imperfect capacitor”, instead of Cdl | flattened semicircle (graphite, screen-printed electrodes) |
   | Randles with diffusion | also a **Warburg** element (σ): the reaction waits for substance to arrive | a straight tail at about 45° after the semicircle |
   | Two time constants | two processes, each with its own R and C | two semicircles, or a deformed one |

2. Press **Fit circuit**. The calculation takes a fraction of a second and does not disturb a running measurement.

![Result of the fit](img/en/21-eis-fit.png)

The points on the plots are the measurement, the line is the fit. The panel shows:
- **Whether the curve follows the data**, and the mean deviation in % of |Z|. If it does not, the values mean nothing: try another circuit.
- **The values** with their standard error (±). This is the uncertainty from the scatter of the points, without the error of the instrument itself. A yellow note under a value means that you must not rely on it: the data do not determine it, or the top of the semicircle lies outside the measured range. “Not determined” instead of a number means that the data say nothing about it, e.g. when you look for diffusion that was not there.
- **Data check.** The Kramers–Kronig test (Lin-KK method) checks whether a cell that does not change in time could give such a curve at all. The result is a sentence: “The data are consistent” or e.g. “The data are inconsistent below 1 Hz. The sample probably changed during the measurement”. The test cannot find everything: a very slow change can look like an ordinary curve.

**Saving the result:** **Copy** gives a table to paste into a spreadsheet, **CSV** a separate file with the values (`…_fit.csv`). The result is also in the **JSON** of the measurement (it comes back when you open the file) and on the **PNG**. The CSV file of the measurement itself does not change.

**The advanced interface** adds:
- **R + RC**: the same formula as Randles, with neutral names;
- **an own circuit** written as `R0-p(R1-W1,CPE1)`: “-” is a series connection, `p(a,b)` a parallel one; elements R, C, L, CPE, W, Wo, Ws;
- the frequency range for the fit, e.g. without the inconsistent points below 1 Hz;
- the details (χ², Lin-KK, strongly linked parameters) and the file **CSV: curve** with the curve and the deviations.

![Dark theme](img/en/18-dark.png)

### 5.2. CV, DPV and SWV analysis: peaks
With a CV, DPV or SWV measurement on the plot, the panel **Peaks** stands above the list of measurements. Press **Find peaks**. The dummy cell is a resistor, so it has no peaks and the program says so. The pictures below show simulated curves.

![Peaks in CV](img/en/22-peaks.png)

Each peak has a number on the plot, and in the panel:
- the **potential** of its top, which tells *what* reacts;
- the **height**: the current from the **baseline** (dashed: the current there would be without the peak) to the top. It tells *how much* there is;
- the **area** under the peak (DPV, SWV) or the **charge** (CV).

In CV the program joins an oxidation and a reduction peak into a **pair**:
- **ΔEp**, the distance of the peaks. About 59 mV means a fast one-electron reaction. More: the reaction is slow or the solution has a high resistance;
- **E½**, the midpoint, close to the formal potential (a property of the substance);
- the **ratio of the heights**. Close to 1: everything that was oxidised could be reduced again.

**Adjusting by hand.** Press **Adjust** at a peak. Two handles appear on the plot. Drag them, type numbers in the panel, or use the arrow keys (10 mV steps with Shift). The results follow at once.

![Bounds of a peak](img/en/23-peak-bounds.png)

There are two kinds of baseline:

| Baseline | Where the handles go | When |
|---|---|---|
| Straight line between the feet of the peak | on both sides, where the current is back at the background | DPV, SWV; in CV a substance fixed on the electrode |
| Extended from the part before the peak | on the flat part before the peak | CV of a dissolved substance |

You can also **add** or **remove a peak**. **Back to automatic** undoes the changes by hand. With several CV cycles the program takes the last; choose another from the list.

On a strongly bent background a straight baseline makes small peaks too low. Then compare only measurements made under the same conditions.

**Saving:** **Copy** gives a table for a spreadsheet, **CSV** a separate file (`…_peaks.csv`). The peaks are also in the **JSON** of the measurement and on the **PNG**. The CSV file of the measurement itself does not change.

### 5.3. Calibration line: how much of the substance
The height of a peak grows with the concentration. Measure several solutions of known concentration (**standards**), and the program draws a line through them and reads the concentration of an unknown sample from it.

![Calibration line](img/en/24-calibration.png)

1. Measure the standards with the same technique and the same settings. At least 5 concentrations are recommended, the minimum is 3 measurements.
2. In the panel **Peaks** open **Calibration line**, choose the unit and type the concentrations. The program finds the peaks itself.
3. Leave the unknown sample empty, choose it and press **Find peaks**. Its concentration is in the row **c**.

The result:
- **R²**: how well the points lie on the line (1 = perfectly);
- **LOD, limit of detection** = 3.3·s/|b|: the smallest concentration that can be told from zero;
- **LOQ, limit of quantification** = 10·s/|b|: the smallest concentration that can be measured sensibly.

In the formulas b is the slope of the line and s the scatter of the points around it. They come from the ICH Q2 guideline. A yellow note says when not to trust the result, e.g. with too few concentrations. The concentrations are saved in the **JSON** of each measurement.

## 6. Measurements, comparing, files
![Measurement list](img/en/07-data.png)

Each measurement goes to the **Measurements** list (right column). There you can:
- give it a name and a note;
- tick several measurements of the same technique to see them on one plot;
- save **CSV** or **JSON**;
- remove a measurement from the list (×).

![Two CVs compared](img/en/06-compare.png)

- **CSV** starts with metadata in `# key: value` lines, then the columns (`n, t_us, E_mV, I_nA, ...`). Open it in Python (`pandas.read_csv(file, comment="#")`), in Origin or in Excel.
- **⚙ → CSV format "Excel PL"** (semicolon and decimal comma) opens with a double click in a Polish Excel.
- **JSON** keeps everything and loads back without loss.
- **Open files…** (or dropping a file on the list) loads earlier measurements, files of the `potctl` program too.
- **Save to a file while measuring** (advanced interface, under Start) writes each point to the disk as it comes. For long runs this is safer: the page keeps at most 1 million points per measurement in memory, and after that keeps every second one.

The list is gone when the page closes. Save what you need.

## 7. Advanced interface: Device
![Advanced interface](img/en/19-advanced.png)

The right column has the tabs **Measurements / Device / Service / Log**. Under Start you see the chosen RTIA resistor, the full current range and whether the run uses the calibration.

![Device panel](img/en/09-device.png)

- **Info:** firmware version, serial number.
- **Status:** whether something runs, the self-test result, the power of connector J3.
- **Self-test:** checks the supply voltages, the reference voltage, the temperature and the measuring resistor. PASS means all is in order.
- **Abort:** stops everything, always. The firmware then disconnects the electrodes.
- **Demo speed** (demo only).

## 8. Service: RTIA calibration
![Calibration](img/en/10-calibration.png)

RTIA is the resistor that turns the cell current into a voltage. There are 26 of them (200 Ω to 512 kΩ), and their true values differ a little from the nominal ones. The calibration measures them against a built-in reference resistor and stores them in the board's memory. Measurements then use them: under Start you see "calibration: yes".

1. **Disconnect the cell from connector J2.** The calibration drives a current into the SE0 input.
2. **Calibrate all…**, confirm in the window that the cell is disconnected.
3. The table shows the nominal value, the measured one and the deviation in %. **Save report** writes it to a CSV.

The calibration stays after power-off and after a firmware update. **Clear…** goes back to the nominal values. The 200 Ω range is marked as less accurate: without a calibration its error is about −8 … +15 %.

## 9. Service: connector J3
**Expansion connector J3** has the 3V3_AUX supply and an I2C bus for extra sensors. The supply turns on only with its button, after a confirmation. **Scan I2C** shows the addresses of the devices found (hexadecimal).

## 10. Service: firmware update
![Firmware](img/en/11-firmware.png)

The site offers the newest firmware of the board. Until it has run on a real board it is marked **pre-release – not tested on hardware**.

1. **Download** the `.uf2` file. If you like, compare its SHA-256 with the one shown. That is the file's "fingerprint": it shows you got exactly this file.
2. **Restart to bootloader** (or without a connection: hold SW1, press and release SW2, release SW1).
3. A drive **RPI-RP2** appears. Copy the `.uf2` file to it.
4. The board starts with the new firmware. Connect and check the version (Info).

## 11. Communication log
![Log](img/en/12-log.png)

The log shows every line sent to the board (`>>`) and received (`<<`). Measurement points are hidden by default. **Save** writes the log to a file, which helps when reporting a problem. In the field at the bottom you can type a command by hand, e.g. `status` or `{"type":"cmd","cmd":"led","mode":"blink"}`. The commands are described in `docs/PROTOCOL.md` of the firmware repository.

## 12. Licences
![Licences](img/en/13-licenses.png)

The **Licenses** link in the footer (or in ⚙) shows the licence of the app (MIT), of the uPlot plot library (MIT) and of the code in the firmware file: Analog Devices, Pico SDK and TinyUSB. The Analog Devices code may be used only with their chips, i.e. the AD5941 on the board.

## 13. Interest list
![About the device](img/en/14-about.png)

The "About the device" panel (under the measurement list; **⚙ → About the device** scrolls to it) has a form "Write to join the list". You can add what you would use the board for. The button opens your e-mail program with a ready e-mail to `potentiostat@wavecross.eu`. The subject and text are in the language of the page. If no e-mail program opens, write to that address yourself: the link is under the button. The page stores nothing.

## 14. When something does not work
| Message | What to do |
|---|---|
| "This browser cannot connect to the board" | Use Chrome or Edge on a computer. The page must be opened over `https://`. |
| The board is not in the port list | Check the cable (some USB cables only charge). Turn on ⚙ → show all serial ports. Linux: add your user to the `dialout` group and log in again. |
| "The selected port does not answer" | Another program uses the port (e.g. a terminal or `potctl`): close it. Then unplug and plug in the board. |
| "The board disconnected during the measurement" | The board restarted or the cable moved. The points measured so far stay in the list. |
| "The current went over the range in N points" | Choose a larger **current range**. |
| "The current may not keep up with the potential" | Lower the scan rate (CA: sample less often) or choose a larger current range. |
| "This current range is less accurate" | The ±3 mA range (RTIA 200 Ω) has an error of about −8 … +15 % without calibration. With smaller currents choose a smaller range. |
| "The OCP before the EIS failed" | Check the electrodes, or turn off "At OCP" and give the DC potential yourself. |
