/**
 * Firmware update (OPEN_QUESTIONS Q-A06, DECISIONS A-022): the newest board
 * firmware is published with this site in firmware/ (tools/publish-firmware.mjs):
 * firmware/ad5941_pot-<fw>.uf2 and firmware/latest.json with its version and
 * SHA-256. File names from the firmware README ("Wgrywanie").
 */
import type { Msg } from '../proto/protocol';

/** Folder of the firmware files, relative to the page (vite base './'). */
export const FIRMWARE_DIR = 'firmware/';
export const FIRMWARE_LATEST = `${FIRMWARE_DIR}latest.json`;
export const FIRMWARE_UF2 = 'ad5941_pot.uf2';
export const FIRMWARE_SIM_UF2 = 'ad5941_pot_sim_pico.uf2';
/** USB drive of the RP2040 bootloader (PROTOCOL.md, reboot_bootsel). */
export const BOOTSEL_DRIVE = 'RPI-RP2';

export interface FirmwareRelease {
  board: string;
  fw: string;
  git: string;
  proto: number;
  /** File name inside FIRMWARE_DIR. */
  file: string;
  size: number;
  sha256: string;
  published: string;
  licenses: string;
  /** Licences of the Analog Devices code in the firmware (firmware docs/LICENSES.md). */
  licenseAdi: string;
  /** False until this firmware has run on a real board: shown as a pre-release. */
  hwTested: boolean;
}

/** Check latest.json; throws with a short reason. */
export function parseLatest(v: unknown): FirmwareRelease {
  if (!v || typeof v !== 'object') throw new Error('not an object');
  const o = v as Record<string, unknown>;
  if (o.format !== 'ad5940app-firmware' || o.version !== 1) throw new Error('unknown format');
  const str = (k: string): string => {
    if (typeof o[k] !== 'string' || !o[k]) throw new Error(`no ${k}`);
    return o[k] as string;
  };
  const file = str('file');
  // Only a plain file name in the firmware folder.
  if (!/^ad5941_pot-[0-9A-Za-z.+-]+\.uf2$/.test(file)) throw new Error('bad file name');
  const sha256 = str('sha256');
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('bad sha256');
  const size = Number(o.size);
  if (!Number.isInteger(size) || size <= 0 || size % 512 !== 0) throw new Error('bad size');
  const plain = (k: string): string => (typeof o[k] === 'string' && /^[\w.-]+$/.test(o[k] as string) ? (o[k] as string) : '');
  return {
    board: str('board'),
    fw: str('fw'),
    git: str('git'),
    proto: Number(o.proto ?? 1),
    file,
    size,
    sha256,
    published: typeof o.published === 'string' ? o.published : '',
    licenses: plain('licenses'),
    licenseAdi: plain('license_adi'),
    hwTested: o.hw_tested === true,
  };
}

export async function fetchLatest(fetchFn: typeof fetch = fetch): Promise<FirmwareRelease> {
  const r = await fetchFn(FIRMWARE_LATEST, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return parseLatest(await r.json());
}

export type FwCompare = 'same' | 'other' | 'sim' | 'unknown';

/** The device's firmware against the published one (by git revision, else by version). */
export function compareFirmware(info: Msg | null, rel: FirmwareRelease): FwCompare {
  if (!info) return 'unknown';
  if (info.sim === true) return 'sim';
  const git = typeof info.git === 'string' ? info.git : '';
  if (git && rel.git) return git.startsWith(rel.git) || rel.git.startsWith(git) ? 'same' : 'other';
  return typeof info.fw === 'string' ? (info.fw === rel.fw ? 'same' : 'other') : 'unknown';
}
