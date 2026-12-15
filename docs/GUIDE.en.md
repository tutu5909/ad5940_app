# User guide

App: https://potentiostat.wavecross.eu · without a device: https://potentiostat.wavecross.eu/?demo

Polish version: [GUIDE.md](GUIDE.md).

The screenshots come from the demo mode. Run `node tools/screenshots.mjs --lang en` to make them again (README).

![Start screen](img/en/01-start.png)

## 1. What you need
- **With the board:** Chrome or Edge on a desktop computer (Windows, macOS, Linux) and a USB-C cable. Firefox, Safari and mobile browsers have no **Web Serial**, the browser feature that lets a web page talk to a USB serial port.
- **Without the board:** any browser and the **Demo** button.
- Nothing to install. The page sends no measurements to any server: everything stays in your browser until you save a file yourself.

The **Polski / English** button in the top right corner switches the language.

## 2. Connecting
![Connection bar](img/en/02-topbar.png)

1. Plug the board in over USB.
2. Press **Connect** and pick the board's port in the browser's window. The list shows only Raspberry Pi (RP2040) devices. If the board is not on it, tick **show all serial ports**.
3. The bar shows "Connected", the board name, the firmware version (FW) and the serial number (SN).

**Disconnect** closes the port. Disconnecting or closing the tab stops a running measurement, and the firmware then disconnects the electrodes.

## 3. Demo mode
**Demo** starts a simulated potentiostat in the browser. It is the same model the SIM build of the firmware uses: a dummy cell with a little noise. A yellow bar reminds you that the data are not real measurements. Files from the demo have `info.board: demo` in their header.

In the **Device** panel you choose:
- **Dummy cell:** a 10 kΩ resistor (current = voltage / 10 kΩ) or a **Randles circuit**. That is the simplest model of an electrochemical cell: solution resistance 100 Ω in series with a charge-transfer resistance of 10 kΩ, which has the 100 nF double-layer capacitance in parallel.
- **Demo speed:** 1×, 10× or 100×. The run is shorter, but the timestamps in the data are those of a real measurement.

## 4. Measuring
![CV form](img/en/04-form.png)

1. In the **Measurement** panel pick a technique:

   | Short | Technique | What it measures |
   |---|---|---|
   | CV | cyclic voltammetry | current while the potential is swept forth and back |
   | LSV | linear sweep voltammetry | the same in one direction |
   | DPV | differential pulse voltammetry | the current difference before a pulse and at its end (sharp peaks, low background) |
   | SWV | square wave voltammetry | the current difference between the two halves of the wave (fast and sensitive) |
   | CA | chronoamperometry | current over time at a fixed potential (up to 8 steps) |
   | OCP | open circuit potential | the cell voltage with no current flowing |
   | EIS | impedance spectroscopy | the cell's AC resistance (impedance) against frequency |

2. Enter the parameters. Numbers may use a dot or a comma. Under the buttons you see how many points the run has and how long it takes.
3. **More parameters** holds the fields you change less often, e.g. **I max**: the largest current you expect. It sets the current range (the RTIA resistor). A smaller I max gives a finer resolution, but a current above the range is clipped (`ovl` in the data).
4. **Start** runs the measurement, **Stop** ends it. **Defaults** brings back the starting values.

The app checks the parameters the same way the firmware does, before it sends anything. A wrong field is marked and Start is disabled:

![Wrong parameter](img/en/05-invalid.png)

Safety limit: |E| ≤ 1000 mV. After the start the chosen current range shows under the buttons. If the firmware warns, e.g. that the current may not settle between points, the warning shows there and in the log.

**Conventions:** E is the potential of the working electrode (WE) against the reference (RE), in mV. I is in nA, and anodic current (oxidation) is positive (IUPAC).

## 5. Plots
![CV](img/en/03-cv.png)

The plot is drawn live and the axes fit the data by themselves. **PNG** saves an image of the plot with its title and legend.

**Reading values:** move the mouse over the plot. The nearest measured point gets a circle, and dashed lines run from it to the axes: down to the x axis, and across to the axis of that quantity (current to the left, the CA potential to the right). The exact values show on the axes and in a box next to the point. In CA the box also shows the potential at that moment, in Bode the phase at that frequency, and in Nyquist the frequency of the point. With several measurements compared, the box names the measurement. During a run the read-out follows the new points.

EIS has two plots:

![EIS](img/en/08-eis.png)

- **Nyquist:** the real part of the impedance Z′ on the horizontal axis, minus the imaginary part −Z″ on the vertical one. A Randles circuit gives a semicircle: its left end is the solution resistance (100 Ω), its diameter the charge-transfer resistance (10 kΩ).
- **Bode:** the magnitude |Z| and the phase angle φ against frequency (log scales).

## 6. Measurements, comparing, files
![Measurement list](img/en/07-data.png)

Every measurement goes to the **Measurements** list. There you can:
- give it a name and a note;
- tick several measurements of the same technique to see them on one plot;
- save it as **CSV** or **JSON**;
- remove it from the list (×).

![Two CV runs compared](img/en/06-compare.png)

- **CSV** starts with metadata in `# key: value` lines, then the columns (`n, t_us, E_mV, I_nA, ...`). It opens in Python (`pandas.read_csv(file, comment="#")`), Origin or Excel.
- **CSV format "Excel PL"** (semicolon and decimal comma) opens with a double click in a Polish-locale Excel.
- **JSON** keeps everything and loads back without loss.
- **Open files…** (or dropping a file on the Measurements panel) loads earlier measurements, also files from the `potctl` program.
- **Save to a file while measuring** (the box under Start) writes every point to the disk at once. It is safer for long runs: the page keeps at most 1 million points per measurement in memory, and past that it keeps every second one.

The list is gone when you close the page. Save what you need.

## 7. Device
![Device panel](img/en/09-device.png)

- **Info:** firmware version, serial number.
- **Status:** whether something is running, the self-test result, power of the J3 connector.
- **Self-test:** checks the supply voltages, the reference voltage, the temperature and the measuring resistor. PASS means everything is within limits.
- **Abort:** stops everything, always. The firmware then disconnects the electrodes.

## 8. RTIA calibration
![Calibration](img/en/10-calibration.png)

RTIA is the resistor that turns the cell current into a voltage. There are 26 of them (200 Ω to 512 kΩ), and their real values differ a bit from the nominal ones. Calibration measures them against the built-in reference resistor and stores them in the board's memory. Measurements then use them: the start reply shows "calibration: yes".

1. **Disconnect the cell from the J2 connector.** Calibration drives a current into the SE0 input.
2. Press **Calibrate all…** and confirm in the dialog that the cell is disconnected.
3. The table shows the nominal value, the measured one and the deviation in %. **Save report** saves it as CSV.

The calibration stays after power-off and after a firmware update. **Clear…** goes back to the nominal values. The 200 Ω range is marked as less accurate: without calibration its error is about −8 … +15 %.

## 9. J3 connector
**Expansion connector J3** has the 3V3_AUX supply and an I2C bus for extra sensors. The supply turns on only with its button, after you confirm. **Scan I2C** shows the addresses of the devices found (hexadecimal).

## 10. Firmware update
![Firmware](img/en/11-firmware.png)

The page offers the newest firmware for the board. Until it first runs on a real board it is marked **pre-release – not tested on hardware**.

1. **Download** the `.uf2` file. If you like, compare its SHA-256 with the one shown. It is the file's "fingerprint": it lets you check you got exactly this file.
2. **Restart to bootloader…** (or, without a connection: hold SW1, press and release SW2, release SW1).
3. A drive **RPI-RP2** appears. Copy the `.uf2` file onto it.
4. The board starts with the new firmware. Connect and check the version (Info).

## 11. Communication log
![Log](img/en/12-log.png)

The log shows every line sent to the board (`>>`) and received (`<<`). Data points are hidden by default. **Save** writes the log to a file, which helps when reporting a bug. In the box at the bottom you can type a command by hand, e.g. `status` or `{"type":"cmd","cmd":"led","mode":"blink"}`. The commands are described in `docs/PROTOCOL.md` in the firmware repository.

## 12. Licenses
![Licenses](img/en/13-licenses.png)

The **Licenses** link in the footer shows the licence of the app (MIT), of the uPlot plotting library (MIT) and of the code inside the firmware file: Analog Devices, Pico SDK and TinyUSB. The Analog Devices code may be used only with their chips, i.e. with the AD5941 on the board.

## 13. Interest list
![About the device](img/en/14-about.png)

The **About the device** panel (at the bottom of the left column) has the form "Write to join the list". You can add what you would use the board for. The button opens your e-mail program with a ready message to `potentiostat@wavecross.eu`. The subject and text are in the page language. If no e-mail program opens, write to that address yourself: the link is under the button. The page stores nothing.

## 14. When something does not work
| Symptom | What to do |
|---|---|
| Red bar "This browser has no Web Serial API" | Use Chrome or Edge on a desktop computer. The page must be opened over `https://`. |
| The board is not in the port list | Check the cable (some USB cables only charge). Tick "show all serial ports". Linux: add your user to the `dialout` group and log in again. |
| "The port opened, but the device does not answer" | Another program uses the port (e.g. a terminal or `potctl`): close it. Then unplug and plug the board in again. |
| "Connection lost" during a measurement | The board restarted or the cable moved. The measurement is stopped; the points so far stay on the list. |
| Points with `ovl` or flat clipped parts on the plot | The current went over the range: raise **I max** in "More parameters". |
| "settling" warning | The current may not settle between points: make the time step longer or raise I max (smaller RTIA). |
