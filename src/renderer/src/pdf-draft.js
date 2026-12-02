function copyBytes(value, label) {
  if (value instanceof Uint8Array) return value.slice();
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  throw new Error(`${label} non contiene dati binari validi.`);
}

function cloneValue(value) {
  return structuredClone(value);
}

function mapEntries(value, label) {
  if (value instanceof Map) return [...value.entries()];
  if (Array.isArray(value)) return value;
  if (value == null) return [];
  throw new Error(`La sezione ${label} della bozza PDF non è valida.`);
}

function normalizeMap(value, label) {
  return mapEntries(value, label).map(([key, items]) => {
    if (typeof key !== 'string' || !/^\d+:\d+$/.test(key) || !Array.isArray(items)) {
      throw new Error(`La sezione ${label} della bozza PDF non è valida.`);
    }
    return [key, items.map(cloneValue)];
  });
}

export function serializePdfDraft({ documentId, title, sources = [], pageOrder = [], annotations = new Map(), textEdits = new Map(), images = new Map(), activeIndex = 0 }) {
  if (!Array.isArray(sources) || !Array.isArray(pageOrder)) throw new Error('Il documento PDF non è valido per il salvataggio locale.');
  return {
    schemaVersion: 1,
    documentId: String(documentId || ''),
    title: String(title || 'Documento PDF'),
    sources: sources.map((source, index) => ({
      name: String(source?.name || `Documento ${index + 1}.pdf`),
      bytes: copyBytes(source?.bytes, 'Il file PDF')
    })),
    pageOrder: pageOrder.map((item) => ({
      id: String(item?.id || ''),
      sourceIndex: Number(item?.sourceIndex),
      pageNumber: Number(item?.pageNumber),
      rotation: item?.rotation == null ? 0 : Number(item.rotation)
    })),
    annotations: normalizeMap(annotations, 'annotazioni'),
    textEdits: normalizeMap(textEdits, 'modifiche del testo'),
    images: mapEntries(images, 'immagini').map(([key, items]) => {
      if (typeof key !== 'string' || !/^\d+:\d+$/.test(key) || !Array.isArray(items)) {
        throw new Error('La sezione immagini della bozza PDF non è valida.');
      }
      return [key, items.map((image) => {
        const { previewUrl: _previewUrl, ...savedImage } = image || {};
        return { ...cloneValue(savedImage), bytes: copyBytes(image?.bytes, 'L’immagine inserita') };
      })];
    }),
    activeIndex: Math.max(0, Math.trunc(Number(activeIndex) || 0))
  };
}

export function deserializePdfDraft(draft) {
  if (!draft || typeof draft !== 'object' || draft.schemaVersion !== 1) throw new Error('La bozza PDF salvata non è valida o usa una versione non supportata.');
  const saved = serializePdfDraft(draft);
  if (!saved.documentId) throw new Error('La bozza PDF salvata non ha un identificativo valido.');
  for (const [index, source] of saved.sources.entries()) {
    if (!source.bytes.byteLength) throw new Error(`Il file PDF ${index + 1} salvato è vuoto.`);
  }
  const seenPages = new Set();
  for (const item of saved.pageOrder) {
    if (!item.id || !Number.isInteger(item.sourceIndex) || item.sourceIndex < 0 || item.sourceIndex >= saved.sources.length
      || !Number.isInteger(item.pageNumber) || item.pageNumber < 1 || ![0, 90, 180, 270].includes(item.rotation)) {
      throw new Error('La bozza PDF contiene una pagina non valida.');
    }
    if (seenPages.has(item.id)) throw new Error('La bozza PDF contiene pagine duplicate.');
    seenPages.add(item.id);
  }
  for (const [, items] of saved.images) {
    for (const image of items) {
      if (!['image/png', 'image/jpeg'].includes(image.mimeType) || !image.bytes.byteLength
        || ![image.x, image.y, image.width, image.height, image.aspectRatio].every(Number.isFinite)
        || image.width <= 0 || image.height <= 0 || image.aspectRatio <= 0) {
        throw new Error('La bozza PDF contiene un’immagine inserita non valida.');
      }
    }
  }
  return saved;
}
