import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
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

  assert.equal(warnings.length, 10);
  assert.match(warnings.join(' '), /note del relatore/);
  assert.match(warnings.join(' '), /grafici/i);
  assert.match(warnings.join(' '), /Animazioni/);
  assert.match(warnings.join(' '), /Audio e video/);
  assert.match(warnings.join(' '), /collegamenti ipertestuali/);
  assert.match(warnings.join(' '), /gruppi di forme/);
  assert.match(warnings.join(' '), /segnaposto/);
  assert.match(warnings.join(' '), /nascoste/);
  assert.match(warnings.join(' '), /Riempimenti/);
  assert.match(warnings.join(' '), /Tema, master/);
});

test('non avvisa su una diapositiva non panoramica che ora viene conservata', () => {
  const warnings = inspectPptxRoundTrip({ width: 10, height: 10, paths: [], xml: '<p:sld/>' });
  assert.deepEqual(warnings, []);
  assert.match(pptxExportWarning(warnings), /Continuare/);
  assert.doesNotMatch(pptxExportWarning(warnings), /16:9/);
});

test('non inventa perdite specifiche in un file panoramico semplice', () => {
  assert.deepEqual(inspectPptxRoundTrip({ width: 16, height: 9, paths: [], xml: '<p:sld/>' }), []);
});

test('non segnala come perdita il blipFill di una normale immagine', () => {
  assert.deepEqual(inspectPptxRoundTrip({ width: 16, height: 9, paths: [], xml: '<p:sld><p:pic><p:blipFill><a:blip r:embed="rId2"/></p:blipFill></p:pic></p:sld>' }), []);
  const shapeWarnings = inspectPptxRoundTrip({ width: 16, height: 9, paths: [], xml: '<p:sld><p:sp><p:spPr><a:blipFill/></p:spPr></p:sp></p:sld>' });
  assert.ok(shapeWarnings.some((warning) => /Riempimenti/.test(warning)));
});

test('importa ed esporta una fixture PPTX con testo, forma e immagine PNG', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/rS8AAAAASUVORK5CYII=';
  const bytes = await exportPptx({
    name: 'Fixture',
    slides: [{
      id: 'slide-1',
      background: '#ffffff',
      objects: [
        { id: 'text-1', type: 'text', text: 'Contenuto modificato', x: 10, y: 15, w: 40, h: 20, fontSize: 30, bold: true, hyperlink: 'https://example.com/?a=1&b=2' },
        { id: 'shape-1', type: 'shape', shape: 'ellipse', x: 60, y: 40, w: 20, h: 15, fill: '#ffcc00', hyperlink: 'javascript:alert(1)' },
        { id: 'image-1', type: 'image', data: 'data:image/png;base64,' + png, x: 2, y: 3, w: 12, h: 8, hyperlink: 'mailto:studio@example.com' }
      ]
    }]
  });
  const archive = await JSZip.loadAsync(new Uint8Array(await bytes.arrayBuffer()));
  const slideXml = await archive.file('ppt/slides/slide1.xml').async('text');
  const masterXml = await archive.file('ppt/slideMasters/slideMaster1.xml').async('text');
  assert.match(slideXml, /<p:nvGrpSpPr><p:cNvPr id="1" name=""\/><p:cNvGrpSpPr\/>/, 'La radice della diapositiva deve usare proprietà di gruppo OOXML valide.');
  assert.match(masterXml, /<p:sldLayoutId id="2147483649" r:id="rId1"\/>/, 'Il layout deve avere un identificativo nell’intervallo OOXML valido.');
  const imported = await importPptx(new File([bytes], 'Fixture.pptx'));
  const objects = imported.slides[0].objects;

  assert.equal(imported.slides.length, 1);
  assert.equal(objects[0].text, 'Contenuto modificato');
  assert.equal(objects[0].hyperlink, 'https://example.com/?a=1&b=2');
  assert.equal(objects[1].shape, 'ellipse');
  assert.equal(objects[1].hyperlink, undefined);
  assert.equal(objects[2].data, 'data:image/png;base64,' + png);
  assert.equal(objects[2].hyperlink, 'mailto:studio@example.com');
  assert.equal(imported.importWarnings.some((warning) => /collegamenti ipertestuali/.test(warning)), false);
});

test('importa un PPTX Strict con namespace OOXML non transitional', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/rS8AAAAASUVORK5CYII=';
  const source = await exportPptx({
    name: 'Strict',
    slides: [{ id: 'strict-slide', background: '#ffffff', objects: [
      { id: 'strict-text', type: 'text', text: 'Strict Office', x: 10, y: 15, w: 40, h: 20, hyperlink: 'https://example.com' },
      { id: 'strict-shape', type: 'shape', shape: 'ellipse', x: 60, y: 40, w: 20, h: 15 },
      { id: 'strict-image', type: 'image', data: 'data:image/png;base64,' + png, x: 2, y: 3, w: 12, h: 8 }
    ] }]
  });
  const archive = await JSZip.loadAsync(new Uint8Array(await source.arrayBuffer()));
  const namespaces = [
    ['http://schemas.openxmlformats.org/drawingml/2006/main', 'http://purl.oclc.org/ooxml/drawingml/main'],
    ['http://schemas.openxmlformats.org/presentationml/2006/main', 'http://purl.oclc.org/ooxml/presentationml/main'],
    ['http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'http://purl.oclc.org/ooxml/officeDocument/relationships'],
    ['http://schemas.openxmlformats.org/package/2006/relationships', 'http://purl.oclc.org/ooxml/package/relationships']
  ];
  for (const [path, entry] of Object.entries(archive.files)) {
    if (entry.dir || !/(?:\.xml|\.rels)$/i.test(path)) continue;
    let xml = await entry.async('text');
    for (const [transitional, strict] of namespaces) xml = xml.replaceAll(transitional, strict);
    archive.file(path, xml);
  }

  const strictBytes = await archive.generateAsync({ type: 'uint8array' });
  const imported = await importPptx(new File([strictBytes], 'Strict.pptx'));
  const objects = imported.slides[0].objects;
  assert.equal(imported.slides.length, 1);
  assert.equal(objects[0].text, 'Strict Office');
  assert.equal(objects[0].hyperlink, 'https://example.com/');
  assert.equal(objects[1].shape, 'ellipse');
  assert.equal(objects[2].type, 'image');
});

test('importa i grafici area del campione Strict come SVG statici esportabili', async () => {
  const bytes = await readFile(new URL('../../../test/fixtures/office-samples/openxml-2d-area-chart.pptx', import.meta.url));
  const imported = await importPptx(new File([bytes], '2D-Area-Strict.pptx'));

  assert.equal(imported.slides.length, 3);
  assert.equal(imported.width, 10, 'La larghezza 4:3 del campione va mantenuta in pollici.');
  assert.equal(imported.height, 7.5, 'L’altezza 4:3 del campione va mantenuta in pollici.');
  const charts = imported.slides.map((slide) => slide.objects.filter((object) => object.type === 'image'));
  assert.deepEqual(charts.map((items) => items.length), [1, 1, 1]);
  assert.ok(charts.every((items) => /^data:image\/svg\+xml;base64,/.test(items[0].data)));
  assert.ok(charts.every((items) => items[0].alt.includes('Series 1') && items[0].alt.includes('Series 2')));
  assert.ok(imported.importWarnings.some((warning) => /grafici sono importati come immagini statiche/.test(warning)));
  assert.equal(imported.importWarnings.some((warning) => /grafici OOXML non hanno dati cache supportati/.test(warning)), false);
  assert.equal(imported.importWarnings.some((warning) => /16:9/.test(warning)), false);

  const roundTrip = await exportPptx(imported);
  const archive = await JSZip.loadAsync(new Uint8Array(await roundTrip.arrayBuffer()));
  const presentationXml = await archive.file('ppt/presentation.xml').async('text');
  assert.match(presentationXml, /<p:sldSz cx="9144000" cy="6858000"\/>/, 'L’export deve mantenere la misura 4:3 del PPTX importato.');
  const svgMedia = Object.keys(archive.files).filter((path) => /^ppt\/media\/.*\.svg$/i.test(path));
  const contentTypes = await archive.file('[Content_Types].xml').async('text');
  assert.equal(svgMedia.length, 3, 'Ogni grafico deve diventare un’immagine SVG incorporata.');
  assert.match(contentTypes, /Extension="svg" ContentType="image\/svg\+xml"/);
  for (const path of svgMedia) {
    const svg = await archive.file(path).async('text');
    assert.match(svg, /Series 1/);
    assert.match(svg, /Series 2/);
  }
  const reopened = await importPptx(new File([await roundTrip.arrayBuffer()], '2D-Area-static-roundtrip.pptx'));
  assert.equal(reopened.slides.length, 3);
  assert.equal(reopened.width, 10);
  assert.equal(reopened.height, 7.5);
  assert.deepEqual(reopened.slides.map((slide) => slide.objects.filter((object) => object.type === 'image').length), [1, 1, 1]);
});

test('esporta posizioni e dimensioni degli oggetti con le misure personalizzate della diapositiva', async () => {
  const source = {
    name: 'Quattro a tre', width: 10, height: 7.5,
    slides: [{ id: 'slide-4-3', background: '#ffffff', objects: [
      { id: 'text-4-3', type: 'text', text: 'Misura', x: 10, y: 20, w: 30, h: 40 }
    ] }]
  };
  const blob = await exportPptx(source);
  const archive = await JSZip.loadAsync(new Uint8Array(await blob.arrayBuffer()));
  const slideXml = await archive.file('ppt/slides/slide1.xml').async('text');
  assert.match(slideXml, /<a:off x="914400" y="1371600"\/><a:ext cx="2743200" cy="2743200"\/>/);

  const imported = await importPptx(new File([await blob.arrayBuffer()], 'Quattro-a-tre.pptx'));
  assert.equal(imported.width, 10);
  assert.equal(imported.height, 7.5);
  assert.deepEqual(
    { x: imported.slides[0].objects[0].x, y: imported.slides[0].objects[0].y, w: imported.slides[0].objects[0].w, h: imported.slides[0].objects[0].h },
    { x: 10, y: 20, w: 30, h: 40 }
  );
});

test('mantiene ordine, sfondo e testo di più diapositive nel round-trip', async () => {
  const source = {
    name: 'Multi slide',
    slides: [
      { id: 'slide-1', background: '#ffffff', objects: [{ id: 'title-1', type: 'text', text: 'Prima diapositiva', x: 8, y: 8, w: 60, h: 18 }] },
      { id: 'slide-2', background: '#eaf2ff', objects: [{ id: 'title-2', type: 'text', text: 'Seconda diapositiva', x: 8, y: 8, w: 60, h: 18 }] }
    ]
  };

  const firstExport = await exportPptx(source);
  const imported = await importPptx(new File([await firstExport.arrayBuffer()], 'Multi-slide.pptx'));
  assert.equal(imported.slides.length, 2);
  assert.equal(imported.slides[0].objects[0].text, 'Prima diapositiva');
  assert.equal(imported.slides[1].objects[0].text, 'Seconda diapositiva');
  assert.equal(imported.slides[1].background, '#EAF2FF');

  const secondExport = await exportPptx(imported);
  const reopened = await importPptx(new File([await secondExport.arrayBuffer()], 'Multi-slide-roundtrip.pptx'));
  assert.equal(reopened.slides.length, 2);
  assert.equal(reopened.slides[1].objects[0].text, 'Seconda diapositiva');
  assert.equal(reopened.slides[1].background, '#EAF2FF');
});

test('propaga gli avvisi di conversione dal pacchetto PPTX importato', async () => {
  const blob = await exportPptx({ name: 'Avvisi', slides: [{ id: 'slide-1', background: '#ffffff', objects: [{ id: 'text-1', type: 'text', text: 'Titolo', x: 10, y: 10, w: 40, h: 20 }] }] });
  const archive = await JSZip.loadAsync(new Uint8Array(await blob.arrayBuffer()));
  const slidePath = 'ppt/slides/slide1.xml';
  const slideXml = await archive.file(slidePath).async('text');
  archive.file(slidePath, slideXml.replace('</p:sld>', '<p:timing/><p:transition/></p:sld>'));
  const relsPath = 'ppt/slides/_rels/slide1.xml.rels';
  const relsXml = await archive.file(relsPath).async('text');
  archive.file(relsPath, relsXml.replace('</Relationships>', '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com" TargetMode="External"/></Relationships>'));

  const fixture = await archive.generateAsync({ type: 'uint8array' });
  const imported = await importPptx(new File([fixture], 'Avvisi.pptx'));
  assert.ok(imported.importWarnings.some((warning) => /Animazioni e transizioni/.test(warning)));
  assert.ok(imported.importWarnings.some((warning) => /collegamenti ipertestuali/.test(warning)));
});

