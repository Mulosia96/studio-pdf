import assert from 'node:assert/strict';
import test from 'node:test';
import { cropBounds, normalizePayload, sanitizeSvg, sniffMime } from '../src/renderer/src/image-utils.js';

const bytes = (...values) => Uint8Array.from(values);
const textBytes = value => new TextEncoder().encode(value);

test('normalizza buffer, viste con offset e payload serializzati senza includere byte esterni', () => {
  const source = bytes(9, 1, 2, 3, 8);
  assert.deepEqual(normalizePayload(source.subarray(1, 4)), bytes(1, 2, 3));
  assert.deepEqual(normalizePayload({ buffer: source.buffer, byteOffset: 1, byteLength: 3 }), bytes(1, 2, 3));
  assert.deepEqual(normalizePayload({ data: [4, 5, 6] }), bytes(4, 5, 6));
  assert.deepEqual(normalizePayload(new Uint16Array([0x0201])), bytes(1, 2));
  assert.throws(() => normalizePayload(null), /dati immagine leggibili/);
});

test('riconosce le firme dei formati raster più comuni', () => {
  assert.equal(sniffMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), 'image/png');
  assert.equal(sniffMime(bytes(0xff, 0xd8, 0xff)), 'image/jpeg');
  assert.equal(sniffMime(textBytes('GIF89a')), 'image/gif');
  assert.equal(sniffMime(textBytes('BM')), 'image/bmp');
  assert.equal(sniffMime(textBytes('RIFF0000WEBP')), 'image/webp');
  assert.equal(sniffMime(textBytes('II*\0')), 'image/tiff');
  assert.equal(sniffMime(bytes(0, 0, 1, 0)), 'image/x-icon');
});

test('distingue AVIF e HEIC dal brand ISO-BMFF', () => {
  assert.equal(sniffMime(textBytes('0000ftypavifxxxx')), 'image/avif');
  assert.equal(sniffMime(textBytes('0000ftypheicxxxx')), 'image/heic');
});

test('riconosce SVG, MIME dichiarati ed estensioni quando manca una firma', () => {
  assert.equal(sniffMime(textBytes('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>')), 'image/svg+xml');
  assert.equal(sniffMime(bytes(1, 2, 3), 'IMAGE/PNG'), 'image/png');
  assert.equal(sniffMime(bytes(1, 2, 3), '', 'foto.HEIF'), 'image/heic');
  assert.equal(sniffMime(bytes(1, 2, 3), '', 'sconosciuto.bin'), '');
});

test('sanitizza SVG rimuovendo script, eventi, oggetti incorporati e collegamenti remoti', () => {
  const input = textBytes('<!DOCTYPE svg><svg onload="alert(1)"><script>alert(1)</script><foreignObject>bad</foreignObject><image href="https://example.test/a.png"/><image href="#local"/><image href="data:image/png;base64,AA=="/></svg>');
  const output = new TextDecoder().decode(sanitizeSvg(input));
  assert.doesNotMatch(output, /DOCTYPE|<script|foreignObject|onload|https:\/\//i);
  assert.match(output, /href="#local"/);
  assert.match(output, /href="data:image\/png/);
});

test('ritaglia in entrambe le direzioni e limita il rettangolo alle dimensioni del documento', () => {
  assert.deepEqual(cropBounds({ x: 90, y: 80 }, { x: 20, y: 10 }, 100, 100), { x: 20, y: 10, width: 70, height: 70 });
  assert.deepEqual(cropBounds({ x: -20, y: 15 }, { x: 120, y: 120 }, 100, 80), { x: 0, y: 15, width: 100, height: 65 });
  assert.deepEqual(cropBounds({ x: 30, y: 20 }, { x: 30, y: 20 }, 100, 80), { x: 30, y: 20, width: 0, height: 0 });
});
