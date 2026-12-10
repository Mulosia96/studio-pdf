function hasTag(xml, name) {
  return new RegExp('<(?:[A-Za-z0-9_.-]+:)?' + name + '\\b', 'i').test(xml);
}

function readElement(xml, name) {
  return xml.match(new RegExp('<(?:[A-Za-z0-9_.-]+:)?' + name + '\\b[^>]*>', 'i'))?.[0] || '';
}

function readAttribute(element, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = element.match(new RegExp("(?:^|\\s)(?:[A-Za-z0-9_.-]+:)?" + escaped + "\\s*=\\s*[\"']([^\"']+)[\"']", 'i'));
  return match?.[1] ?? null;
}

function pageSettingsFromXml(xml) {
  const settings = { pageSize: null, orientation: null, margins: null, warnings: [] };
  const pageSize = readElement(xml, 'pgSz');
  const width = Number(readAttribute(pageSize, 'w'));
  const height = Number(readAttribute(pageSize, 'h'));
  if (pageSize && Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
    settings.orientation = readAttribute(pageSize, 'orient') === 'landscape' || width > height ? 'landscape' : 'portrait';
    const short = Math.min(width, height);
    const long = Math.max(width, height);
    const candidates = { A4: [11906, 16838], Letter: [12240, 15840], Legal: [12240, 20160] };
    settings.pageSize = Object.entries(candidates).find(([, [candidateShort, candidateLong]]) => Math.abs(short - candidateShort) <= 80 && Math.abs(long - candidateLong) <= 80)?.[0] || null;
    if (!settings.pageSize) settings.warnings.push('Il formato pagina DOCX non è tra A4, Letter o Legal; la copia userà A4.');
  }

  const pageMargins = readElement(xml, 'pgMar');
  const margins = ['top', 'right', 'bottom', 'left'].map((side) => Number(readAttribute(pageMargins, side)));
  if (pageMargins && margins.every((value) => Number.isFinite(value) && value >= 0)) {
    const presets = { narrow: 720, normal: 1440, wide: 2160 };
    settings.margins = Object.entries(presets).find(([, preset]) => margins.every((value) => Math.abs(value - preset) <= 40))?.[0] || null;
    if (!settings.margins) settings.warnings.push('Il documento usa margini personalizzati o asimmetrici; la copia userà margini normali.');
  }
  return settings;
}

export function createDocxPageProperties(pageSize = 'A4', orientation = 'portrait', margins = 'normal') {
  const sizes = { A4: [11906, 16838], Letter: [12240, 15840], Legal: [12240, 20160] };
  const marginPresets = { normal: 1440, narrow: 720, wide: 2160 };
  const [width, height] = sizes[pageSize] || sizes.A4;
  const margin = marginPresets[margins] || marginPresets.normal;
  return {
    size: { width, height, orientation: orientation === 'landscape' ? 'landscape' : 'portrait' },
    margin: { top: margin, right: margin, bottom: margin, left: margin }
  };
}

export async function readDocxPageSettings(document) {
  try {
    const xml = await document?._package?.load?.('word/document.xml', 'string') || '';
    return pageSettingsFromXml(xml);
  } catch {
    return pageSettingsFromXml('');
  }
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
  pageSettingsFromXml(documentXml).warnings.forEach(add);
  return warnings;
}

export function docxExportWarning(warnings = []) {
  const details = warnings.slice(0, 4);
  const extraCount = Math.max(0, warnings.length - details.length);
  const specific = details.length ? details.map((message) => '• ' + message).join('\n') : 'Il documento verrà ricostruito dai contenuti modificabili; temi e impaginazione complessa potrebbero variare.';
  const extra = extraCount ? '\n• Altri ' + extraCount + ' elementi rilevati.' : '';
  return 'L’esportazione ricostruisce un nuovo DOCX e non conserva integralmente la struttura originale. Controlla la copia prima di condividerla.\n\n' + specific + extra + '\n\nContinuare con l’esportazione?';
}
