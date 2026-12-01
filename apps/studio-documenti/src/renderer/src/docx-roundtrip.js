function hasTag(xml, name) {
  return new RegExp('<(?:[A-Za-z0-9_.-]+:)?' + name + '\\b', 'i').test(xml);
}

export async function inspectDocxRoundTrip(document) {
  const zipFiles = Object.keys(document?._package?._zip?.files || {}).filter((path) => !path.endsWith('/'));
  const paths = [...zipFiles, ...(document?.parts || []).map((part) => part.path || '')].map((path) => path.toLowerCase());
  let documentXml = '';
  try {
    documentXml = await document?._package?.load?.('word/document.xml', 'string') || '';
  } catch {
    // The preview has already opened the file; a package scan failure should only
    // reduce the specificity of the warning, never block editing.
  }

  const warnings = [];
  const add = (message) => { if (!warnings.includes(message)) warnings.push(message); };
  if (paths.some((path) => /word\/comments(?:extended)?\.xml$/.test(path)) || document?.commentsPart?.comments?.length) {
    add('I commenti Word possono essere mostrati in anteprima ma non restano collegati come revisioni.');
  }
  if (paths.some((path) => /word\/(?:footnotes|endnotes)\.xml$/.test(path)) || document?.footnotesPart || document?.endnotesPart) {
    add('Le note a piè di pagina o di chiusura possono perdere posizione e collegamento al testo.');
  }
  if (paths.some((path) => /^word\/(?:charts|diagrams|embeddings|activex)\//.test(path)) || /<w:(?:chart|object|oleObject)\b/i.test(documentXml)) {
    add('Grafici, diagrammi e oggetti incorporati non sono conservati nella copia DOCX ricostruita.');
  }
  if (paths.some((path) => /vbaproject\.bin$/.test(path))) {
    add('Il file contiene macro; l’esportazione DOCX non le conserva.');
  }
  if (hasTag(documentXml, 'txbxContent')) {
    add('Le caselle di testo Word possono perdere posizione e impaginazione.');
  }
  if (hasTag(documentXml, 'sdt') || hasTag(documentXml, 'customXml')) {
    add('Campi modulo e contenuti strutturati Word diventano contenuto ordinario o possono essere omessi.');
  }
  if (hasTag(documentXml, 'instrText') || hasTag(documentXml, 'fldSimple')) {
    add('I campi automatici Word (indici, riferimenti, date e numeri) non vengono aggiornati come campi.');
  }
  if (hasTag(documentXml, 'ins') || hasTag(documentXml, 'del') || hasTag(documentXml, 'moveFrom') || hasTag(documentXml, 'moveTo')) {
    add('Le revisioni con modifiche tracciate non vengono mantenute come revisioni.');
  }
  const sectionCount = (documentXml.match(/<(?:[A-Za-z0-9_.-]+:)?sectPr\b/gi) || []).length;
  if (sectionCount > 1) add('Il documento usa più sezioni; orientamento e impaginazione possono cambiare.');
  if (paths.some((path) => /^word\/(?:styles|theme)\//.test(path) || /word\/(?:styles|theme)\.xml$/.test(path))) {
    add('Temi, stili complessi e caratteri possono variare nella copia esportata.');
  }
  return warnings;
}

export function docxExportWarning(warnings = []) {
  const details = warnings.slice(0, 4);
  const extraCount = Math.max(0, warnings.length - details.length);
  const specific = details.length ? details.map((message) => '• ' + message).join('\n') : 'Il documento verrà ricostruito dai contenuti modificabili; temi e impaginazione complessa potrebbero variare.';
  const extra = extraCount ? '\n• Altri ' + extraCount + ' elementi rilevati.' : '';
  return 'L’esportazione ricostruisce un nuovo DOCX e non conserva integralmente la struttura originale. Controlla la copia prima di condividerla.\n\n' + specific + extra + '\n\nContinuare con l’esportazione?';
}
