/**
 * Firmware update: where the .uf2 file is and what it is called. The names
 * come from the firmware README ("Wgrywanie": build/ad5941_pot.uf2; SIM on a
 * Pico: ad5941_pot_sim_pico.uf2). The download page is an open question
 * (OPEN_QUESTIONS Q-A06): the firmware repo has no public releases yet.
 */
export const FIRMWARE_RELEASES_URL = 'https://github.com/tutu5909/ad5940_firmware/releases/latest';
export const FIRMWARE_UF2 = 'ad5941_pot.uf2';
export const FIRMWARE_SIM_UF2 = 'ad5941_pot_sim_pico.uf2';
/** USB drive of the RP2040 bootloader (PROTOCOL.md, reboot_bootsel). */
export const BOOTSEL_DRIVE = 'RPI-RP2';
