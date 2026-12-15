/**
 * The firmware published with the site (Q-A06): latest.json must match the
 * .uf2 next to it, and the .uf2 must be a board image for the RP2040.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareFirmware, parseLatest } from '../src/service/firmware';

const DIR = resolve(__dirname, '../public/firmware');

describe('published firmware', () => {
  const latest = parseLatest(JSON.parse(readFileSync(resolve(DIR, 'latest.json'), 'utf8')));
  const data = readFileSync(resolve(DIR, latest.file));

  it('latest.json matches the file', () => {
    expect(data.length).toBe(latest.size);
    expect(createHash('sha256').update(data).digest('hex')).toBe(latest.sha256);
    expect(latest.file).toBe(`ad5941_pot-${latest.fw}.uf2`);
    expect(existsSync(resolve(DIR, latest.licenses))).toBe(true);
    // Only the newest .uf2 is on the site.
    expect(readdirSync(DIR).filter((f) => f.endsWith('.uf2'))).toEqual([latest.file]);
  });

  it('carries the full Analog Devices licences and is marked as not tested on hardware', () => {
    expect(latest.licenseAdi).toBe('LICENSE-ADI.txt');
    const adi = readFileSync(resolve(DIR, latest.licenseAdi), 'utf8');
    // ad5940lib LICENSE and ad5940-examples LICENSE (firmware docs/LICENSES.md), both complete.
    expect(adi).toContain('Copyright (c) 2019 Analog Devices, Inc.  All rights reserved.');
    expect(adi).toContain('2019-01-10-7CBSD SLA');
    expect(adi).toContain('Source Code Software License Agreement');
    expect(adi).toContain('(h) This license shall be governed by the laws of Massachusetts');
    expect(adi).toContain('IAR Source License');
    expect(adi).toContain('solely and exclusively for use with processors/products manufactured by or for Analog Devices');
    // Until the board has run it (user decision 2026-12-15).
    expect(latest.hwTested).toBe(false);
  });

  it('is a UF2 image of the board firmware for the RP2040', () => {
    const blocks = data.length / 512;
    const parts: Buffer[] = [];
    for (let i = 0; i < blocks; i++) {
      const b = data.subarray(i * 512, (i + 1) * 512);
      // UF2 spec (github.com/microsoft/uf2): magic numbers, family flag, RP2040 family ID.
      expect([b.readUInt32LE(0), b.readUInt32LE(4), b.readUInt32LE(508)]).toEqual([0x0a324655, 0x9e5d5157, 0x0ab16f30]);
      expect(b.readUInt32LE(8) & 0x2000).toBe(0x2000);
      expect(b.readUInt32LE(28)).toBe(0xe48bff56);
      expect([b.readUInt32LE(20), b.readUInt32LE(24)]).toEqual([i, blocks]);
      parts.push(b.subarray(32, 32 + b.readUInt32LE(16)));
    }
    const image = Buffer.concat(parts);
    for (const s of [latest.fw, latest.git, 'ad5941_pot\0']) expect(image.includes(Buffer.from(s)), s).toBe(true);
    expect(image.includes(Buffer.from('randles\0'))).toBe(false);
  });

  it('licence file names every component of the image', () => {
    const text = readFileSync(resolve(DIR, latest.licenses), 'utf8');
    for (const s of ['Raspberry Pi Pico SDK', 'TinyUSB', 'ad5940lib', 'ad5940-examples', 'BSD', 'MIT']) expect(text).toContain(s);
  });
});

describe('firmware helpers', () => {
  const rel = parseLatest({ format: 'ad5940app-firmware', version: 1, board: 'ad5941_pot', fw: '0.1.0', git: 'f9d5c01310', proto: 1, file: 'ad5941_pot-0.1.0.uf2', size: 1024, sha256: 'a'.repeat(64) });

  it('rejects bad latest.json', () => {
    const ok = { format: 'ad5940app-firmware', version: 1, board: 'b', fw: '1', git: 'abc1234', file: 'ad5941_pot-1.uf2', size: 512, sha256: 'b'.repeat(64) };
    expect(() => parseLatest(ok)).not.toThrow();
    expect(() => parseLatest({ ...ok, file: '../x.uf2' })).toThrow(/file/);
    expect(() => parseLatest({ ...ok, file: 'https://evil/ad5941_pot-1.uf2' })).toThrow(/file/);
    expect(() => parseLatest({ ...ok, sha256: 'xyz' })).toThrow(/sha256/);
    expect(() => parseLatest({ ...ok, size: 100 })).toThrow(/size/);
    expect(() => parseLatest({ ...ok, format: 'x' })).toThrow(/format/);
    expect(parseLatest({ ...ok, licenses: '../x' }).licenses).toBe('');
    expect(parseLatest({ ...ok, license_adi: '../x' }).licenseAdi).toBe('');
    expect(parseLatest(ok).hwTested).toBe(false);
    expect(parseLatest({ ...ok, hw_tested: true }).hwTested).toBe(true);
    expect(parseLatest({ ...ok, hw_tested: 'yes' }).hwTested).toBe(false);
  });

  it('compares the device with the published firmware', () => {
    expect(compareFirmware(null, rel)).toBe('unknown');
    expect(compareFirmware({ type: 'ack', fw: '0.1.0', git: 'f9d5c01310', sim: false }, rel)).toBe('same');
    expect(compareFirmware({ type: 'ack', fw: '0.1.0', git: 'f9d5c01', sim: false }, rel)).toBe('same');
    expect(compareFirmware({ type: 'ack', fw: '0.1.0', git: '22177e608c', sim: false }, rel)).toBe('other');
    expect(compareFirmware({ type: 'ack', fw: '0.0.9', sim: false }, rel)).toBe('other');
    expect(compareFirmware({ type: 'ack', fw: '0.1.0', git: 'f9d5c01310', sim: true }, rel)).toBe('sim');
  });
});
