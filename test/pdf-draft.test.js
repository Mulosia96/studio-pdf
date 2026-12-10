import test from 'node:test';
import assert from 'node:assert/strict';
import { deserializePdfDraft, serializePdfDraft } from '../src/renderer/src/pdf-draft.js';

test('salva una bozza PDF senza oggetti runtime e conserva file, modifiche e immagini', () => {
  const sourceBytes = new Uint8Array([37, 80, 68, 70]);
  const imageBytes = new Uint8Array([137, 80, 78, 71]);
  const saved = serializePdfDraft({
    documentId: 'pdf-1', title: 'Verbale.pdf', sources: [{ name: 'Verbale.pdf', bytes: sourceBytes }],
    pageOrder: [{ id: 'page-1', sourceIndex: 0, pageNumber: 1, rotation: 90 }],
    annotations: new Map([['0:1', [{ kind: 'signature', text: 'Firma' }]]]),
    textEdits: new Map([['0:1', [{ text: 'Testo aggiornato', replacesText: true }]]]),
    images: new Map([['0:1', [{ id: 'image-1', name: 'logo.png', mimeType: 'image/png', bytes: imageBytes, previewUrl: 'blob:runtime-only', x: 1, y: 2, width: 30, height: 20, aspectRatio: 1.5 }]]])
  });

  sourceBytes[0] = 0;
  imageBytes[0] = 0;
  assert.deepEqual([...saved.sources[0].bytes], [37, 80, 68, 70]);
  assert.deepEqual([...saved.images[0][1][0].bytes], [137, 80, 78, 71]);
  assert.equal('previewUrl' in saved.images[0][1][0], false);

  const reopened = deserializePdfDraft(saved);
  assert.equal(reopened.pageOrder[0].rotation, 90);
  assert.equal(reopened.annotations[0][1][0].text, 'Firma');
  assert.equal(reopened.textEdits[0][1][0].text, 'Testo aggiornato');
  assert.equal(reopened.images[0][1][0].name, 'logo.png');
});

test('rifiuta bozze PDF con riferimenti pagina o dati immagine non validi', () => {
  const base = { schemaVersion: 1, documentId: 'pdf-1', sources: [{ name: 'file.pdf', bytes: new Uint8Array([1]) }], pageOrder: [{ id: 'p1', sourceIndex: 0, pageNumber: 1, rotation: 0 }] };
  assert.throws(() => deserializePdfDraft({ ...base, pageOrder: [{ ...base.pageOrder[0], sourceIndex: 1 }] }), /pagina non valida/);
  assert.throws(() => deserializePdfDraft({ ...base, pageOrder: [{ ...base.pageOrder[0], rotation: 45 }] }), /pagina non valida/);
  assert.throws(() => deserializePdfDraft({ ...base, images: [['0:1', [{ mimeType: 'image/svg+xml', bytes: new Uint8Array([1]), x: 0, y: 0, width: 1, height: 1, aspectRatio: 1 }]]] }), /immagine inserita non valida/);
});
