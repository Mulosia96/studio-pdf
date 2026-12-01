import test from 'node:test';
import assert from 'node:assert/strict';
import mammoth from 'mammoth';
import { Document, Paragraph, Packer, TextRun } from 'docx';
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

test('le librerie DOCX usate dall’app aprono e ricreano testo e grassetto in una fixture', async () => {
  const source = await Packer.toBuffer(new Document({
    sections: [{
      children: [
        new Paragraph({ children: [new TextRun('Testo iniziale '), new TextRun({ text: 'in grassetto', bold: true })] })
      ]
    }]
  }));
  const imported = await mammoth.convertToHtml({ buffer: Buffer.from(source) }, {
    externalFileAccess: false,
    includeEmbeddedStyleMap: false
  });

  assert.match(imported.value, /Testo iniziale/);
  assert.match(imported.value, /<strong>in grassetto<\/strong>/);

  const edited = await Packer.toBuffer(new Document({
    sections: [{
      children: [
        new Paragraph({ children: [new TextRun('Testo modificato '), new TextRun({ text: 'in grassetto', bold: true })] })
      ]
    }]
  }));
  const reopened = await mammoth.convertToHtml({ buffer: Buffer.from(edited) }, {
    externalFileAccess: false,
    includeEmbeddedStyleMap: false
  });

  assert.match(reopened.value, /Testo modificato/);
  assert.match(reopened.value, /<strong>in grassetto<\/strong>/);
});

