import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const PUBLIC_DIR = resolve(import.meta.dirname, '../public');

type Manifest = {
  display: string;
  start_url: string;
  icons: { src: string; sizes: string; purpose?: string }[];
};

const manifest = JSON.parse(readFileSync(resolve(PUBLIC_DIR, 'manifest.json'), 'utf8')) as Manifest;

describe('web app manifest', () => {
  it('opens the overview without browser UI', () => {
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
  });

  it('offers the icons that browsers need for the installation', () => {
    expect(manifest.icons.map(({ sizes, purpose }) => [sizes, purpose])).toEqual([
      ['192x192', undefined],
      ['512x512', undefined],
      ['512x512', 'maskable'],
    ]);
  });

  it.each(manifest.icons)('declares the real size of $src', ({ src, sizes }) => {
    const png = readFileSync(resolve(PUBLIC_DIR, `.${src}`));

    // Width and height are stored at a fixed position in the PNG header.
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes);
  });
});
