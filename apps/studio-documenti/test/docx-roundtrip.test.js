import test from 'node:test';
import assert from 'node:assert/strict';
import mammoth from 'mammoth';
import { Document, ExternalHyperlink, Paragraph, Packer, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { docxExportWarning, inspectDocxRoundTrip } from '../src/renderer/src/docx-roundtrip.js';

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


