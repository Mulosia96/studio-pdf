import test from 'node:test';
import assert from 'node:assert/strict';
import mammoth from 'mammoth';
import { Document, ExternalHyperlink, Paragraph, Packer, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { createDocxPageProperties, docxExportWarning, inspectDocxRoundTrip, readDocxPageSettings } from '../src/renderer/src/docx-roundtrip.js';

test('rileva le parti DOCX che non restano editabili nella copia ricostruita', async () => {
  const document = {
    _package: {
      _zip: { files: {
        'word/comments.xml': {},
        'word/footnotes.xml': {},
        'word/charts/chart1.xml': {},
        'word/styles.xml': {}
      } },
      load: async () => '<w:document><w:body><w:sdt/><w:instrText>PAGE</w:instrText><w:txbxContent/><w:ins/><w:sectPr/><w:sectPr/></w:body></w:document>'
    },
    parts: []
  };
  const warnings = await inspectDocxRoundTrip(document);

  assert.equal(warnings.length, 9);
  assert.match(warnings.join(' '), /commenti Word/);
  assert.match(warnings.join(' '), /note a piè/);
  assert.match(warnings.join(' '), /Grafici/);
  assert.match(warnings.join(' '), /Campi modulo/);
  assert.match(warnings.join(' '), /campi automatici/i);
  assert.match(warnings.join(' '), /revisioni/);
  assert.match(warnings.join(' '), /più sezioni/);
  assert.match(warnings.join(' '), /Temi/);
});

test('non segnala perdite specifiche in un DOCX lineare e conferma comunque la ricostruzione', async () => {
  const warnings = await inspectDocxRoundTrip({
    _package: { _zip: { files: {} }, load: async () => '<w:document><w:body><w:p/><w:sectPr/></w:body></w:document>' },
    parts: []
  });

  assert.deepEqual(warnings, []);
  assert.match(docxExportWarning(warnings), /non conserva integralmente/);
  assert.match(docxExportWarning(warnings), /Continuare/);
});

test('importa formato pagina, orientamento e margini DOCX standard', async () => {
  const document = {
    _package: { load: async () => '<w:document><w:body><w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr></w:body></w:document>' }
  };

  assert.deepEqual(await readDocxPageSettings(document), {
    pageSize: 'A4', orientation: 'landscape', margins: 'narrow', warnings: []
  });
  assert.deepEqual(await inspectDocxRoundTrip(document), []);
});

test('genera proprietà DOCX nel formato richiesto per pagina, orientamento e margini', () => {
  assert.deepEqual(createDocxPageProperties('A4', 'landscape', 'narrow'), {
    size: { width: 11906, height: 16838, orientation: 'landscape' },
    margin: { top: 720, right: 720, bottom: 720, left: 720 }
  });
  assert.deepEqual(createDocxPageProperties('Letter', 'portrait', 'wide'), {
    size: { width: 12240, height: 15840, orientation: 'portrait' },
    margin: { top: 2160, right: 2160, bottom: 2160, left: 2160 }
  });
});

test('segnala formato e margini DOCX personalizzati che non verranno conservati', async () => {
  const document = {
    _package: { load: async () => '<w:document><w:body><w:sectPr><w:pgSz w:w="15000" w:h="19000" w:orient="landscape"/><w:pgMar w:top="800" w:right="1200" w:bottom="800" w:left="1600"/></w:sectPr></w:body></w:document>' }
  };
  const settings = await readDocxPageSettings(document);
  const warnings = await inspectDocxRoundTrip(document);

  assert.deepEqual({ pageSize: settings.pageSize, orientation: settings.orientation, margins: settings.margins }, {
    pageSize: null, orientation: 'landscape', margins: null
  });
  assert.match(warnings.join(' '), /formato pagina DOCX/);
  assert.match(warnings.join(' '), /margini personalizzati o asimmetrici/);
});

test('importa e ricrea testo, grassetto, hyperlink e tabella in una fixture DOCX', async () => {
  const source = await Packer.toBuffer(new Document({
    sections: [{
      children: [
        new Paragraph({ children: [new TextRun('Testo iniziale '), new TextRun({ text: 'in grassetto', bold: true }), new TextRun(' e '), new ExternalHyperlink({ link: 'https://example.com/guida', children: [new TextRun('una guida')] })] }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [new TableRow({ children: [
            new TableCell({ children: [new Paragraph('Voce')] }),
            new TableCell({ children: [new Paragraph('Valore')] })
          ] })]
        })
      ]
    }]
  }));
  const imported = await mammoth.convertToHtml({ buffer: Buffer.from(source) }, {
    externalFileAccess: false,
    includeEmbeddedStyleMap: false
  });

  assert.match(imported.value, /Testo iniziale/);
  assert.match(imported.value, /<strong>in grassetto<\/strong>/);
  assert.match(imported.value, /<a href="https:\/\/example\.com\/guida">una guida<\/a>/);
  assert.match(imported.value, /<table>/);
  assert.match(imported.value, /Voce/);
  assert.match(imported.value, /Valore/);

  const edited = await Packer.toBuffer(new Document({
    sections: [{
      children: [
        new Paragraph({ children: [new TextRun('Testo modificato '), new TextRun({ text: 'in grassetto', bold: true }), new TextRun(' e '), new ExternalHyperlink({ link: 'https://example.com/guida', children: [new TextRun('una guida')] })] }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [new TableRow({ children: [
            new TableCell({ children: [new Paragraph('Voce aggiornata')] }),
            new TableCell({ children: [new Paragraph('Nuovo valore')] })
          ] })]
        })
      ]
    }]
  }));
  const reopened = await mammoth.convertToHtml({ buffer: Buffer.from(edited) }, {
    externalFileAccess: false,
    includeEmbeddedStyleMap: false
  });

  assert.match(reopened.value, /Testo modificato/);
  assert.match(reopened.value, /<strong>in grassetto<\/strong>/);
  assert.match(reopened.value, /<a href="https:\/\/example\.com\/guida">una guida<\/a>/);
  assert.match(reopened.value, /Voce aggiornata/);
  assert.match(reopened.value, /Nuovo valore/);
});


