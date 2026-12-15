#!/usr/bin/env node
// Put a firmware release on the site (OPEN_QUESTIONS Q-A06, DECISIONS A-022):
// copies the .uf2 to public/firmware/ad5941_pot-<fw>.uf2, removes the older
// ones and writes public/firmware/latest.json with the version and SHA-256.
//
//   node tools/publish-firmware.mjs --uf2 path/ad5941_pot.uf2 --fw 0.1.0 --git f9d5c01310 [--proto 1] [--hw-tested] [--force]
//
// --hw-tested: only once this firmware has run on a real board; without it
// the app marks the file "pre-release, not tested on hardware".
// LICENSE-ADI.txt and THIRD_PARTY_LICENSES.txt must be in public/firmware/
// (update them when the firmware's libraries change: firmware docs/LICENSES.md).
//
// Checks: every block is a valid UF2 block for the RP2040 (family 0xE48BFF56,
// UF2 spec github.com/microsoft/uf2), and the --fw and --git strings are in
// the binary (the firmware embeds them for "info"), so a wrong argument or a
// wrong file stops here. The board name "ad5941_pot" must be there too
// (firmware CMakeLists.txt: POT_BOARD_NAME = PICO_BOARD) and the SIM cell
// model names must not (a SIM build would reach real users as a "firmware"). A new file with the same version but other contents
// needs --force (better: raise the firmware version).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const uf2Path = opt('--uf2');
const fw = opt('--fw');
const git = opt('--git');
const proto = Number(opt('--proto') ?? 1);
const force = args.includes('--force');
const hwTested = args.includes('--hw-tested');
const die = (msg) => {
  console.error(`publish-firmware: ${msg}`);
  process.exit(1);
};
if (!uf2Path || !fw || !git) die('usage: --uf2 FILE --fw VERSION --git REV [--proto N] [--hw-tested] [--force]');
if (!/^[0-9A-Za-z.+-]+$/.test(fw)) die(`bad version "${fw}"`);
if (!/^[0-9a-f]{7,40}$/.test(git)) die(`bad git revision "${git}"`);

const UF2_MAGIC0 = 0x0a324655; // "UF2\n"
const UF2_MAGIC1 = 0x9e5d5157;
const UF2_MAGIC_END = 0x0ab16f30;
const UF2_FLAG_FAMILY = 0x2000;
const RP2040_FAMILY = 0xe48bff56;

const data = readFileSync(uf2Path);
if (data.length === 0 || data.length % 512 !== 0) die('not a UF2 file (size is not a multiple of 512)');
const blocks = data.length / 512;
for (let i = 0; i < blocks; i++) {
  const b = data.subarray(i * 512, (i + 1) * 512);
  const u = (o) => b.readUInt32LE(o);
  if (u(0) !== UF2_MAGIC0 || u(4) !== UF2_MAGIC1 || u(508) !== UF2_MAGIC_END) die(`block ${i}: bad UF2 magic`);
  if (!(u(8) & UF2_FLAG_FAMILY) || u(28) !== RP2040_FAMILY) die(`block ${i}: not an RP2040 image`);
  if (u(20) !== i || u(24) !== blocks) die(`block ${i}: numbering ${u(20)}/${u(24)}, want ${i}/${blocks}`);
}
// UF2 payloads: 256 bytes per block from offset 32 (strings may cross blocks).
const image = Buffer.concat(Array.from({ length: blocks }, (_, i) => data.subarray(i * 512 + 32, i * 512 + 32 + data.readUInt32LE(i * 512 + 16))));
for (const s of [fw, git]) if (!image.includes(Buffer.from(s))) die(`"${s}" is not in the binary: wrong file or wrong argument`);
if (!image.includes(Buffer.from('ad5941_pot\0'))) die('board name "ad5941_pot" not in the binary: not the potentiostat firmware');
if (image.includes(Buffer.from('randles\0'))) die('this is a SIM build (dummy cell model inside), not the board firmware');

const dir = resolve('public/firmware');
const file = `ad5941_pot-${fw}.uf2`;
const sha256 = createHash('sha256').update(data).digest('hex');
const target = join(dir, file);
if (existsSync(target) && !force) {
  const old = createHash('sha256').update(readFileSync(target)).digest('hex');
  if (old !== sha256) die(`${file} exists with other contents: raise the firmware version or use --force`);
}
for (const f of readdirSync(dir)) if (/^ad5941_pot-.*\.uf2$/.test(f) && f !== file) rmSync(join(dir, f));
writeFileSync(target, data);
for (const f of ['LICENSE-ADI.txt', 'THIRD_PARTY_LICENSES.txt']) if (!existsSync(join(dir, f))) die(`${f} missing in ${dir}`);
const latest = {
  format: 'ad5940app-firmware',
  version: 1,
  board: 'ad5941_pot',
  fw,
  git,
  proto,
  file,
  size: data.length,
  sha256,
  published: new Date().toISOString().slice(0, 10),
  licenses: 'THIRD_PARTY_LICENSES.txt',
  license_adi: 'LICENSE-ADI.txt',
  hw_tested: hwTested,
};
writeFileSync(join(dir, 'latest.json'), JSON.stringify(latest, null, 2) + '\n');
console.log(`published ${file}: ${blocks} UF2 blocks, ${data.length} B, sha256 ${sha256}`);
