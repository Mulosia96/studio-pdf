export function inspectPptxRoundTrip({ paths = [], xml = '', width = 16, height = 9, preservedHyperlinks = false, staticChartCount = 0, unsupportedChartCount = 0 } = {}) {
  const packagePaths = paths.map((path) => String(path).toLowerCase());
  const warnings = [];
  const add = (message) => { if (!warnings.includes(message)) warnings.push(message); };
  const hasPath = (pattern) => packagePaths.some((path) => pattern.test(path));

  if (hasPath(/^ppt\/notes(?:slides|masters)\//)) add('Le note del relatore e i relativi layout non sono importati nella presentazione modificabile.');
  const hasChartFrames = hasPath(/^ppt\/charts\//) || /<p:graphicFrame\b/i.test(xml);
  if (hasChartFrames && staticChartCount > 0) add(`${staticChartCount} grafici sono importati come immagini statiche; dati, serie e opzioni non sono modificabili.`);
  if (hasChartFrames && (!staticChartCount || unsupportedChartCount > 0)) add('Alcuni grafici OOXML non hanno dati cache supportati e non sono conservati nella copia PPTX ricostruita.');
  if (hasPath(/^ppt\/(?:diagrams|activex)\//) || /<p:oleObj\b/i.test(xml)) add('SmartArt e oggetti incorporati non sono conservati nella copia PPTX ricostruita.');
  if (hasPath(/^ppt\/(?:comments|commentAuthors|authors)\//) || /<p:cm\b/i.test(xml)) {
    add('Commenti e conversazioni della presentazione non restano collegati agli oggetti.');
  }
  if (/<p:timing\b|<p:transition\b/i.test(xml)) {
    add('Animazioni e transizioni della presentazione originale non sono mantenute.');
  }
  if (/<a:(?:audio|video)|<p:media\b/i.test(xml) || hasPath(/^ppt\/media\/.*\.(?:mp3|wav|m4a|aac|mp4|mov|webm)$/i)) {
    add('Audio e video incorporati non sono importati nella timeline delle slide.');
  }
  if (!preservedHyperlinks && /<a:hlinkClick\b|<a:hlinkHover\b|relationship[^>]+type="[^"]*\/hyperlink/i.test(xml)) {
    add('I collegamenti ipertestuali non sono conservati nella copia esportata.');
  }
  if (/<p:grpSp\b/i.test(xml)) add('I gruppi di forme vengono appiattiti e possono perdere struttura e disposizione.');
  if (/<p:ph\b/i.test(xml)) add('I segnaposto collegati a layout e master possono essere semplificati.');
  if (/<p:sld\b[^>]*(?:show="0"|show="false")/i.test(xml)) add('Le diapositive nascoste vengono importate come diapositive normali.');
  const shapeBitmapFill = [...String(xml).matchAll(/<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/gi)].some(([shape]) => /<a:blipFill\b/i.test(shape));
  if (/<a:(?:gradFill|pattFill)\b/i.test(xml) || shapeBitmapFill) add('Riempimenti sfumati, a immagine o a motivo possono diventare colori semplici.');
  if (hasPath(/^ppt\/(?:slideMasters|slideLayouts|theme)\//)) {
    add('Tema, master e layout originali vengono sostituiti dal modello semplice di Studio.');
  }
  if (Number.isFinite(width) && Number.isFinite(height) && height > 0 && Math.abs(width / height - 16 / 9) > 0.02) {
    add('Il formato slide non è 16:9; l’esportazione Studio usa 16:9 e può ritagliare o ridisporre gli elementi.');
  }
  return warnings;
}

export function pptxExportWarning(warnings = []) {
  const details = warnings.slice(0, 4);
  const extraCount = Math.max(0, warnings.length - details.length);
  const specific = details.length ? details.map((message) => '• ' + message).join('\n') : 'Il file verrà ricostruito dal contenuto modificabile e il tema o la disposizione potrebbero variare.';
  const extra = extraCount ? '\n• Altri ' + extraCount + ' elementi rilevati.' : '';
  return 'L’esportazione crea una nuova presentazione PPTX e non conserva integralmente il pacchetto originale. Controlla la copia in PowerPoint o LibreOffice.\n\n' + specific + extra + '\n\nContinuare con l’esportazione?';
}

