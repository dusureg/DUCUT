import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { thirdPartyNotices } from '../build/third-party-notices.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const installed = (name) => JSON.parse(read(`node_modules/${name}/package.json`));
const notices = read('THIRD_PARTY_NOTICES.md');
const rowOf = (name) => notices.split('\n').find((line) => line.startsWith('|') && line.includes(`\`${name}\``));

// Packages whose code ends up in the built application besides the ones named in package.json: read-excel-file needs them.
// (Checked against the source maps of the production build: crypto-js, fflate, jsbarcode, lucide, qrcode-generator,
// read-excel-file and worker-f appear there.)
const BRINGS_ALONG = ['fflate', 'worker-f'];

describe('third-party notices', () => {
  const direct = Object.keys(JSON.parse(read('package.json')).dependencies);

  it.each([...direct, ...BRINGS_ALONG])('%s is listed with the version that is installed', (name) => {
    const row = rowOf(name);
    expect(row, `${name} is missing from THIRD_PARTY_NOTICES.md`).toBeDefined();
    expect(row).toContain(` ${installed(name).version} `);
  });

  it.each([...direct, ...BRINGS_ALONG])('%s is listed under the licence its package declares', (name) => {
    const declared = installed(name).license;
    const wording = { 'OFL-1.1': 'SIL Open Font License 1.1' }[declared] ?? declared;
    expect(rowOf(name)).toContain(`| ${wording} |`);
  });

  it('carries the licence texts exactly as the packages ship them', () => {
    const squash = (text) => text.replace(/\s+/g, ' ').trim();
    const ofl = read('node_modules/@fontsource/tajawal/LICENSE');
    expect(squash(notices)).toContain(squash(ofl.slice(ofl.indexOf('SIL OPEN FONT LICENSE Version 1.1'))));
    const lucide = read('node_modules/lucide/LICENSE');
    expect(squash(notices)).toContain(squash(lucide.slice(lucide.indexOf('Permission to use, copy'), lucide.indexOf('---'))));
    expect(squash(notices)).toContain(squash(lucide.slice(lucide.indexOf('Permission is hereby granted'))));
  });

  it('names the copyright holder of the font as the font files record it', () => {
    expect(notices).toContain('Boutros International');
  });

  it('is published next to the built application as THIRD_PARTY_NOTICES.txt', () => {
    const emitted = [];
    thirdPartyNotices().generateBundle.call({ emitFile: (file) => emitted.push(file) });
    expect(emitted).toEqual([{ type: 'asset', fileName: 'THIRD_PARTY_NOTICES.txt', source: notices }]);
  });

  it('is part of the build configuration', () => {
    expect(read('vite.config.js')).toContain('thirdPartyNotices()');
  });
});
