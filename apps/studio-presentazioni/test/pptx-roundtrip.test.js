import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser as XmlDomParser } from '@xmldom/xmldom';
import { inspectPptxRoundTrip, pptxExportWarning } from '../src/renderer/src/pptx-roundtrip.js';
import { exportPptx, importPptx } from '../src/renderer/src/pptx.js';

globalThis.DOMParser = XmlDomParser;
globalThis.FileReader = class {
  async readAsDataURL(blob) {
    const bytes = Buffer.from(await blob.arrayBuffer());
    this.result = 'data:' + blob.type + ';base64,' + bytes.toString('base64');
    this.onload?.();
  }
};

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

test('importa ed esporta una fixture PPTX con testo, forma e immagine PNG', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/rS8AAAAASUVORK5CYII=';
  const bytes = await exportPptx({
    name: 'Fixture',
    slides: [{
      id: 'slide-1',
      background: '#ffffff',
      objects: [
        { id: 'text-1', type: 'text', text: 'Contenuto modificato', x: 10, y: 15, w: 40, h: 20, fontSize: 30, bold: true },
        { id: 'shape-1', type: 'shape', shape: 'ellipse', x: 60, y: 40, w: 20, h: 15, fill: '#ffcc00' },
        { id: 'image-1', type: 'image', data: 'data:image/png;base64,' + png, x: 2, y: 3, w: 12, h: 8 }
      ]
    }]
  });
  const imported = await importPptx(new File([bytes], 'Fixture.pptx'));
  const objects = imported.slides[0].objects;

  assert.equal(imported.slides.length, 1);
  assert.equal(objects[0].text, 'Contenuto modificato');
  assert.equal(objects[1].shape, 'ellipse');
  assert.equal(objects[2].data, 'data:image/png;base64,' + png);
});

