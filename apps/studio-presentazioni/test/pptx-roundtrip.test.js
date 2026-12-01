import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectPptxRoundTrip, pptxExportWarning } from '../src/renderer/src/pptx-roundtrip.js';

test('rileva le parti PPTX semplificate o non importate', () => {
  const warnings = inspectPptxRoundTrip({
    paths: [
      'ppt/notesSlides/notesSlide1.xml',
      'ppt/charts/chart1.xml',
      'ppt/slideMasters/slideMaster1.xml',
      'ppt/theme/theme1.xml'
    ],
    xml: '<p:sld show="0"><p:grpSp/><p:ph/><p:timing/><p:transition/><p:graphicFrame/><a:hlinkClick/><a:gradFill/><a:audioFile/></p:sld>',
    width: 10,
    height: 7.5
  });

  assert.equal(warnings.length, 11);
  assert.match(warnings.join(' '), /note del relatore/);
  assert.match(warnings.join(' '), /Grafici/);
  assert.match(warnings.join(' '), /Animazioni/);
  assert.match(warnings.join(' '), /Audio e video/);
  assert.match(warnings.join(' '), /collegamenti ipertestuali/);
  assert.match(warnings.join(' '), /gruppi di forme/);
  assert.match(warnings.join(' '), /segnaposto/);
  assert.match(warnings.join(' '), /nascoste/);
  assert.match(warnings.join(' '), /Riempimenti/);
  assert.match(warnings.join(' '), /Tema, master/);
});

test('avvisa sul formato non panoramico e permette di annullare una conversione', () => {
  const warnings = inspectPptxRoundTrip({ width: 10, height: 10, paths: [], xml: '<p:sld/>' });
  assert.equal(warnings.length, 1);
  assert.match(pptxExportWarning(warnings), /Continuare/);
  assert.match(pptxExportWarning(warnings), /16:9/);
});

test('non inventa perdite specifiche in un file panoramico semplice', () => {
  assert.deepEqual(inspectPptxRoundTrip({ width: 16, height: 9, paths: [], xml: '<p:sld/>' }), []);
});
