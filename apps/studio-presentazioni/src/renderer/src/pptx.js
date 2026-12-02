import JSZip from 'jszip';
import { inspectPptxRoundTrip } from './pptx-roundtrip.js';

const NS = {
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
};
const STRICT_NS = {
  a: 'http://purl.oclc.org/ooxml/drawingml/main',
  p: 'http://purl.oclc.org/ooxml/presentationml/main',
  r: 'http://purl.oclc.org/ooxml/officeDocument/relationships',
};
const NS_ALIASES = new Map([
  [NS.a, [NS.a, STRICT_NS.a]],
  [NS.p, [NS.p, STRICT_NS.p]],
  [NS.r, [NS.r, STRICT_NS.r]],
]);
const EMU = 914400;
const DEFAULT_SLIDE_WIDTH = 12192000 / EMU;
const DEFAULT_SLIDE_HEIGHT = 6858000 / EMU;

export function getPptxSlideSize(presentation = {}) {
  const width = Number(presentation.width);
  const height = Number(presentation.height);
  return {
    width: Number.isFinite(width) && width > 0 ? width : DEFAULT_SLIDE_WIDTH,
    height: Number.isFinite(height) && height > 0 ? height : DEFAULT_SLIDE_HEIGHT,
  };
}

function xmlDoc(text) {
  return new DOMParser().parseFromString(text, 'application/xml');
}
function descendants(node, name, ns = NS.a) {
  if (!node) return [];
  const namespaces = NS_ALIASES.get(ns) || [ns];
  const matches = namespaces.flatMap((namespace) => Array.from(node.getElementsByTagNameNS(namespace, name) || []));
  return matches.length ? matches : Array.from(node.getElementsByTagName('*') || []).filter((element) => element.localName === name);
}
function first(node, name, ns = NS.a) {
  return descendants(node, name, ns)[0] || null;
}
function relationshipAttribute(node, name) {
  if (!node) return '';
  for (const namespace of NS_ALIASES.get(NS.r)) {
    const value = node.getAttributeNS(namespace, name);
    if (value) return value;
  }
  return node.getAttribute(`r:${name}`) || '';
}
function relsMap(xml) {
  const doc = xmlDoc(xml);
  return Object.fromEntries(Array.from(doc.getElementsByTagName('Relationship')).map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
}
function relativePath(base, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}
function safeColor(value, fallback = '#172235') {
  if (!value) return fallback;
  if (value.startsWith('#')) return value;
  if (/^[0-9a-f]{6}$/i.test(value)) return '#' + value;
  return fallback;
}
function colorFrom(parent, fallback) {
  if (!parent) return fallback;
  const solid = first(parent, 'srgbClr')?.getAttribute('val');
  if (solid) return safeColor(solid, fallback);
  const scheme = first(parent, 'schemeClr')?.getAttribute('val');
  const colors = { dk1: '#172235', lt1: '#ffffff', accent1: '#3478f6', accent2: '#e8795b', accent3: '#46a987' };
  return colors[scheme] || fallback;
}
function shapeText(shape) {
  return descendants(shape, 't').map((t) => t.textContent || '').join('\n').trim();
}
function shapeGeometry(shape, width, height) {
  const xfrm = shape?.localName === 'xfrm' ? shape : first(shape, 'xfrm');
  const off = xfrm && first(xfrm, 'off');
  const ext = xfrm && first(xfrm, 'ext');
  if (!off || !ext) return { x: 8, y: 8, w: 30, h: 18 };
  return {
    x: Math.max(0, Number(off.getAttribute('x') || 0) / EMU / width * 100),
    y: Math.max(0, Number(off.getAttribute('y') || 0) / EMU / height * 100),
    w: Math.min(100, Number(ext.getAttribute('cx') || 0) / EMU / width * 100),
    h: Math.min(100, Number(ext.getAttribute('cy') || 0) / EMU / height * 100),
  };
}

function mediaMimeType(path) {
  const extension = String(path || '').split('.').pop().toLowerCase();
  return ({
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp',
    svg: 'image/svg+xml',
  })[extension] || 'application/octet-stream';
}

function cachedChartValues(container) {
  if (!container) return { values: [], formatCode: '' };
  const cache = first(container, 'strCache') || first(container, 'numCache') || first(container, 'strLit') || first(container, 'numLit');
  if (!cache) return { values: [], formatCode: '' };
  const values = descendants(cache, 'pt').map((point) => ({
    index: Number(point.getAttribute('idx') || 0),
    value: first(point, 'v')?.textContent || ''
  })).sort((a, b) => a.index - b.index).map((point) => point.value);
  return { values, formatCode: first(cache, 'formatCode')?.textContent || '' };
}

function chartCategoryLabel(value, formatCode) {
  if (/d|m|y/i.test(formatCode)) {
    const serial = Number(value);
    if (Number.isFinite(serial)) {
      const date = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
      if (!Number.isNaN(date.getTime())) return date.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
    }
  }
  return String(value ?? '');
}

function chartSvgDataUrl(svg) {
  const bytes = new TextEncoder().encode(svg);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return 'data:image/svg+xml;base64,' + btoa(binary);
}

function renderAreaChart(chartDocument) {
  const areaChart = first(chartDocument, 'areaChart');
  if (!areaChart) return null;
  const seriesNodes = descendants(areaChart, 'ser');
  const series = seriesNodes.map((node, index) => {
    const title = cachedChartValues(first(node, 'tx')).values[0] || `Serie ${index + 1}`;
    const category = cachedChartValues(first(node, 'cat'));
    const valueCache = cachedChartValues(first(node, 'val'));
    return {
      title,
      values: valueCache.values.map(Number).filter(Number.isFinite),
      categories: category.values,
      categoryFormat: category.formatCode,
      color: colorFrom(first(node, 'spPr'), ['#3478F6', '#E8795B', '#46A987', '#A78BFA'][index % 4])
    };
  }).filter((item) => item.values.length > 0);
  if (!series.length) return null;
  const categories = series[0].categories.length ? series[0].categories : series[0].values.map((_value, index) => String(index + 1));
  const availablePoints = Math.min(categories.length, ...series.map((item) => item.values.length));
  if (!availablePoints) return null;
  const pointCount = Math.min(300, availablePoints);
  const pointIndexes = Array.from({ length: pointCount }, (_item, index) => pointCount === availablePoints
    ? index
    : Math.round(index * (availablePoints - 1) / Math.max(1, pointCount - 1)));
  const visibleSeries = series.map((item) => ({ ...item, values: pointIndexes.map((index) => item.values[index]) }));
  const values = visibleSeries.flatMap((item) => item.values);
  const maximum = values.reduce((current, value) => Math.max(current, value), -Infinity);
  const minimum = values.reduce((current, value) => Math.min(current, value), 0);
  const range = maximum - minimum || 1;
  const width = 960, height = 540;
  const plot = { left: 88, right: 928, top: 72, bottom: 420 };
  const x = (index) => plot.left + (pointCount === 1 ? 0 : (plot.right - plot.left) * index / (pointCount - 1));
  const y = (value) => plot.bottom - (value - minimum) / range * (plot.bottom - plot.top);
  const grid = Array.from({ length: 5 }, (_item, index) => {
    const value = minimum + range * index / 4;
    const pos = y(value);
    return `<line x1="${plot.left}" y1="${pos}" x2="${plot.right}" y2="${pos}" stroke="#E3E9F1"/><text x="${plot.left - 12}" y="${pos + 5}" text-anchor="end" font-size="13" fill="#66758A">${esc(Number(value.toFixed(2)).toString())}</text>`;
  }).join('');
  const areas = visibleSeries.map((item) => {
    const points = item.values.slice(0, pointCount).map((value, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`);
    const path = `M ${plot.left},${plot.bottom} L ${points.join(' L ')} L ${x(pointCount - 1)},${plot.bottom} Z`;
    const line = `M ${points.join(' L ')}`;
    return `<path d="${path}" fill="${item.color}" fill-opacity="0.34"/><path d="${line}" fill="none" stroke="${item.color}" stroke-width="3"/>`;
  }).join('');
  const labels = pointIndexes.map((sourceIndex, index) => {
    const skip = pointCount > 10 && index % Math.ceil(pointCount / 10) !== 0 && index !== pointCount - 1;
    return skip ? '' : `<text x="${x(index)}" y="${plot.bottom + 27}" text-anchor="middle" font-size="12" fill="#66758A">${esc(chartCategoryLabel(categories[sourceIndex], series[0].categoryFormat))}</text>`;
  }).join('');
  const legend = visibleSeries.map((item, index) => {
    const left = plot.left + index * 190;
    return `<rect x="${left}" y="478" width="13" height="13" rx="3" fill="${item.color}"/><text x="${left + 21}" y="490" font-size="14" fill="#344256">${esc(item.title)}</text>`;
  }).join('');
  const title = descendants(first(chartDocument, 'title'), 't').map((node) => node.textContent || '').join(' ').trim() || 'Grafico ad area';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}"><rect width="100%" height="100%" fill="#FFFFFF"/><text x="${width / 2}" y="38" text-anchor="middle" font-family="Arial,sans-serif" font-size="23" font-weight="600" fill="#172235">${esc(title)}</text>${grid}<line x1="${plot.left}" y1="${plot.top}" x2="${plot.left}" y2="${plot.bottom}" stroke="#AAB5C4"/><line x1="${plot.left}" y1="${plot.bottom}" x2="${plot.right}" y2="${plot.bottom}" stroke="#AAB5C4"/>${areas}${labels}${legend}</svg>`;
}

export async function importPptx(file) {
  const zip = await JSZip.loadAsync(file);
  const presFile = zip.file('ppt/presentation.xml');
  const relFile = zip.file('ppt/_rels/presentation.xml.rels');
  if (!presFile || !relFile) throw new Error('Il file non contiene una presentazione PPTX valida.');
  const [presXml, relXml] = await Promise.all([presFile.async('text'), relFile.async('text')]);
  const pres = xmlDoc(presXml);
  const rels = relsMap(relXml);
  const size = first(pres, 'sldSz', NS.p);
  const dimensions = getPptxSlideSize({
    width: Number(size?.getAttribute('cx') || 12192000) / EMU,
    height: Number(size?.getAttribute('cy') || 6858000) / EMU,
  });
  const { width, height } = dimensions;
  const slideIds = descendants(pres, 'sldId', NS.p);
  const slides = [];
  const importedXml = [presXml];
  let unsupportedHyperlinks = false;
  let staticChartCount = 0;
  let unsupportedChartCount = 0;
  for (let i = 0; i < slideIds.length; i++) {
    const relId = relationshipAttribute(slideIds[i], 'id');
    const slidePath = relativePath('ppt/presentation.xml', rels[relId] || 'slides/slide' + (i + 1) + '.xml');
    const slideEntry = zip.file(slidePath);
    if (!slideEntry) continue;
    const slideXml = await slideEntry.async('text');
    importedXml.push(slideXml);
    const slideDoc = xmlDoc(slideXml);
    const slideRelPath = slidePath.replace(/([^/]+)\.xml$/, '_rels/$1.xml.rels');
    const slideRelEntry = zip.file(slideRelPath);
    const slideRelXml = slideRelEntry ? await slideRelEntry.async('text') : '';
    const slideRels = slideRelXml ? relsMap(slideRelXml) : {};
    const tree = first(slideDoc, 'spTree', NS.p);
    const bg = first(slideDoc, 'bg', NS.p);
    const bgColor = colorFrom(bg || slideDoc, '#f4f7fb');
    const objects = [];
    const supportedHyperlinks = new Set();
    const supportedHyperlinkRelIds = new Set();
    const readShapeHyperlink = (nonVisual) => {
      const link = first(nonVisual, 'hlinkClick', NS.a);
      if (!link) return null;
      const relId = relationshipAttribute(link, 'id');
      const target = safeHyperlink(slideRels[relId]);
      if (target) {
        supportedHyperlinks.add(link);
        supportedHyperlinkRelIds.add(relId);
        return target;
      }
      unsupportedHyperlinks = true;
      return null;
    };
    for (const sp of descendants(tree, 'sp', NS.p)) {
      const nv = first(sp, 'nvSpPr', NS.p);
      if (first(nv, 'ph', NS.p)) continue;
      const hyperlink = readShapeHyperlink(nv);
      const props = first(sp, 'spPr', NS.p);
      const preset = first(props, 'prstGeom')?.getAttribute('prst') || 'rect';
      const body = first(sp, 'txBody', NS.p);
      const text = shapeText(body || sp);
      const fillNode = first(props, 'solidFill');
      const line = first(props, 'ln');
      const fonts = descendants(sp, 'rPr');
      const fontSize = fonts.length ? Number(fonts[0].getAttribute('sz') || 2400) / 100 : 24;
      const align = first(body, 'p')?.getAttribute('algn') || 'l';
      objects.push({
        id: crypto.randomUUID(), type: text ? 'text' : 'shape',
        shape: preset === 'ellipse' ? 'ellipse' : preset === 'triangle' ? 'triangle' : preset === 'rtTriangle' ? 'triangle' : 'rect',
        text, ...shapeGeometry(props, width, height),
        color: colorFrom(first(sp, 'solidFill') || first(sp, 'defRPr'), '#172235'),
        fill: fillNode ? colorFrom(props, '#dce8fa') : '#dce8fa',
        transparent: !fillNode, fontSize: Math.max(12, Math.min(68, fontSize)),
        align: align === 'ctr' ? 'center' : align === 'r' ? 'right' : 'left',
        ...(hyperlink ? { hyperlink } : {}),
      });
    }
    for (const pic of descendants(tree, 'pic', NS.p)) {
      const hyperlink = readShapeHyperlink(first(pic, 'nvPicPr', NS.p));
      const blip = first(pic, 'blip');
      const rid = relationshipAttribute(blip, 'embed');
      const target = slideRels[rid];
      const path = target && relativePath(slidePath, target);
      const media = path && zip.file(path);
      if (!media) continue;
      const blob = new Blob([await media.async('uint8array')], { type: mediaMimeType(path) });
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      const xfrm = first(pic, 'xfrm');
      objects.push({ id: crypto.randomUUID(), type: 'image', data, ...shapeGeometry(xfrm || pic, width, height), alt: first(pic, 'cNvPr', NS.p)?.getAttribute('descr') || 'Immagine', ...(hyperlink ? { hyperlink } : {}) });
    }
    for (const frame of descendants(tree, 'graphicFrame', NS.p)) {
      const chartNode = first(frame, 'chart', NS.a);
      if (!chartNode) continue;
      const chartRelationId = relationshipAttribute(chartNode, 'id');
      const chartTarget = slideRels[chartRelationId];
      if (!chartTarget) { unsupportedChartCount += 1; continue; }
      const chartPath = relativePath(slidePath, chartTarget);
      const chartFile = zip.file(chartPath);
      if (!chartFile) { unsupportedChartCount += 1; continue; }
      const chartDocument = xmlDoc(await chartFile.async('text'));
      const svg = renderAreaChart(chartDocument);
      if (!svg) { unsupportedChartCount += 1; continue; }
      const seriesNames = descendants(chartDocument, 'ser').map((series, index) => cachedChartValues(first(series, 'tx')).values[0] || `Serie ${index + 1}`);
      const xfrm = first(frame, 'xfrm');
      objects.push({
        id: crypto.randomUUID(), type: 'image', data: chartSvgDataUrl(svg),
        ...shapeGeometry(xfrm || frame, width, height),
        alt: 'Grafico importato come immagine statica: ' + seriesNames.join(', ')
      });
      staticChartCount += 1;
    }
    if (descendants(slideDoc, 'hlinkHover', NS.a).length) unsupportedHyperlinks = true;
    if (descendants(slideDoc, 'hlinkClick', NS.a).some((link) => !supportedHyperlinks.has(link))) unsupportedHyperlinks = true;
    if (slideRelXml) {
      const relDocument = xmlDoc(slideRelXml);
      const hyperlinkRelationships = Array.from(relDocument.getElementsByTagName('Relationship'))
        .filter((relationship) => /\/hyperlink$/i.test(relationship.getAttribute('Type') || ''));
      if (hyperlinkRelationships.some((relationship) => !supportedHyperlinkRelIds.has(relationship.getAttribute('Id')))) unsupportedHyperlinks = true;
    }
    slides.push({ id: crypto.randomUUID(), background: bgColor, notes: '', objects: objects.length ? objects : [] });
  }
  if (!slides.length) throw new Error('Non ho trovato diapositive leggibili nel file.');
  const relationshipXml = await Promise.all(Object.values(zip.files).filter((entry) => !entry.dir && /\.rels$/i.test(entry.name)).map((entry) => entry.async('text')));
  const importWarnings = inspectPptxRoundTrip({ paths: Object.keys(zip.files), xml: [...importedXml, ...relationshipXml].join('\n'), width, height, preservedHyperlinks: !unsupportedHyperlinks, staticChartCount, unsupportedChartCount });
  return { name: file.name.replace(/\.pptx$/i, '') || 'Presentazione importata', width, height, slides, sourceFormat: 'pptx', importWarnings };
}

function esc(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function safeHyperlink(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) return null;
    if ((url.protocol === 'http:' || url.protocol === 'https:') && (url.username || url.password)) return null;
    return url.href;
  } catch { return null; }
}
function rgb(hex) { return (hex || '#172235').replace('#', '').toUpperCase(); }
function xfrm(obj, dimensions) {
  const rotation = Number(obj.rotation) ? ' rot="' + Math.round(Number(obj.rotation) * 60000) + '"' : '';
  return '<a:xfrm' + rotation + '><a:off x="' + Math.round((obj.x || 0) / 100 * dimensions.width * EMU) + '" y="' + Math.round((obj.y || 0) / 100 * dimensions.height * EMU) + '"/><a:ext cx="' + Math.round((obj.w || 20) / 100 * dimensions.width * EMU) + '" cy="' + Math.round((obj.h || 15) / 100 * dimensions.height * EMU) + '"/></a:xfrm>';
}
function shapeXml(obj, index, hyperlinkRelId, dimensions) {
  const preset = ({ ellipse: 'ellipse', triangle: 'triangle', arrow: 'rightArrow', diamond: 'diamond', star: 'star5' })[obj.shape] || 'rect';
  const fill = obj.transparent ? '<a:noFill/>' : '<a:solidFill><a:srgbClr val="' + rgb(obj.fill) + '"/></a:solidFill>';
  const align = obj.align === 'center' ? 'ctr' : obj.align === 'right' ? 'r' : obj.align === 'justify' ? 'just' : 'l';
  const text = obj.text ? '<p:txBody><a:bodyPr wrap="square" anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="' + align + '"/><a:r><a:rPr lang="it-IT" sz="' + Math.round((obj.fontSize || 28) * 100) + '" dirty="0"' + (obj.bold ? ' b="1"' : '') + (obj.italic ? ' i="1"' : '') + (obj.underline ? ' u="sng"' : '') + '><a:solidFill><a:srgbClr val="' + rgb(obj.color) + '"/></a:solidFill><a:latin typeface="' + esc(obj.fontFamily || 'Aptos') + '"/></a:rPr><a:t>' + esc(obj.text) + '</a:t></a:r><a:endParaRPr lang="it-IT"/></a:p></p:txBody>' : '';
  const hyperlink = hyperlinkRelId ? '<a:hlinkClick r:id="' + hyperlinkRelId + '"/>' : '';
  return '<p:sp><p:nvSpPr><p:cNvPr id="' + index + '" name="Oggetto ' + index + '">' + hyperlink + '</p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>' + xfrm(obj, dimensions) + '<a:prstGeom prst="' + preset + '"><a:avLst/></a:prstGeom>' + fill + '<a:ln w="19050"><a:solidFill><a:srgbClr val="' + rgb(obj.color || '#3478f6') + '"/></a:solidFill></a:ln></p:spPr>' + text + '</p:sp>';
}
function imageXml(obj, index, imageRelId, hyperlinkRelId, dimensions) {
  const hyperlink = hyperlinkRelId ? '<a:hlinkClick r:id="' + hyperlinkRelId + '"/>' : '';
  return '<p:pic><p:nvPicPr><p:cNvPr id="' + index + '" name="Immagine ' + index + '">' + hyperlink + '</p:cNvPr><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="' + imageRelId + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>' + xfrm(obj, dimensions) + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
}
function slideXml(slide, index, objectRelationships, dimensions) {
  const contents = slide.objects.map((obj, j) => obj.type === 'image'
    ? imageXml(obj, j + 2, objectRelationships[j]?.image, objectRelationships[j]?.hyperlink, dimensions)
    : shapeXml(obj, j + 2, objectRelationships[j]?.hyperlink, dimensions)).join('');
  const transition = slide.transition === 'fade' ? '<p:transition spd="med"><p:fade/></p:transition>' : slide.transition === 'slide' ? '<p:transition spd="med"><p:push dir="l"/></p:transition>' : slide.transition === 'zoom' ? '<p:transition spd="med"><p:zoom/></p:transition>' : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="' + NS.a + '" xmlns:r="' + NS.r + '" xmlns:p="' + NS.p + '" showMasterSp="0"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="' + rgb(slide.background) + '"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' + contents + '</p:spTree></p:cSld>' + transition + '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
}
function simpleXmlPackage() {
  const master = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster xmlns:a="' + NS.a + '" xmlns:r="' + NS.r + '" xmlns:p="' + NS.p + '"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMap accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" folHlink="folHlink" hlink="hlink" tx1="dk1" tx2="dk2"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>';
  const layout = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout xmlns:a="' + NS.a + '" xmlns:r="' + NS.r + '" xmlns:p="' + NS.p + '" type="blank" preserve="1"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';
  const theme = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="' + NS.a + '" name="Studio"><a:themeElements><a:clrScheme name="Studio"><a:dk1><a:srgbClr val="172235"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="303B4D"/></a:dk2><a:lt2><a:srgbClr val="F4F7FB"/></a:lt2><a:accent1><a:srgbClr val="3478F6"/></a:accent1><a:accent2><a:srgbClr val="E8795B"/></a:accent2><a:accent3><a:srgbClr val="46A987"/></a:accent3><a:accent4><a:srgbClr val="A78BFA"/></a:accent4><a:accent5><a:srgbClr val="F4B942"/></a:accent5><a:accent6><a:srgbClr val="79C7E3"/></a:accent6><a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="Studio"><a:majorFont><a:latin typeface="Aptos Display"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Aptos"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Studio"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
  return { master, layout, theme };
}

export async function exportPptx(presentation) {
  const dimensions = getPptxSlideSize(presentation);
  const zip = new JSZip();
  const ids = presentation.slides.map((_, i) => 'rId' + (i + 2));
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="webp" ContentType="image/webp"/><Default Extension="svg" ContentType="image/svg+xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' + presentation.slides.map((_, i) => '<Override PartName="/ppt/slides/slide' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').join('') + '</Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>');
  zip.file('ppt/presentation.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:a="' + NS.a + '" xmlns:r="' + NS.r + '" xmlns:p="' + NS.p + '"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' + ids.map((id, i) => '<p:sldId id="' + (256 + i) + '" r:id="' + id + '"/>').join('') + '</p:sldIdLst><p:sldSz cx="' + Math.round(dimensions.width * EMU) + '" cy="' + Math.round(dimensions.height * EMU) + '"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="it-IT"/></a:defPPr></p:defaultTextStyle></p:presentation>');
  zip.file('ppt/_rels/presentation.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>' + ids.map((id, i) => '<Relationship Id="' + id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' + (i + 1) + '.xml"/>').join('') + '</Relationships>');
  const common = simpleXmlPackage();
  zip.file('ppt/slideMasters/slideMaster1.xml', common.master);
  zip.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>');
  zip.file('ppt/slideLayouts/slideLayout1.xml', common.layout);
  zip.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>');
  zip.file('ppt/theme/theme1.xml', common.theme);
  presentation.slides.forEach((slide, i) => {
    const rels = [];
    const objectRelationships = slide.objects.map(() => ({}));
    let nextRelationship = 2;
    for (const [j, obj] of slide.objects.entries()) {
      if (obj.type === 'image') {
        const match = /^data:(image\/(?:png|jpeg|jpg|webp|svg\+xml));base64,(.*)$/i.exec(obj.data || '');
        if (match) {
          const mime = match[1].toLowerCase();
          const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : mime.includes('svg+xml') ? 'svg' : 'jpg';
          const rel = 'rId' + nextRelationship++;
          const path = 'ppt/media/image' + (i + 1) + '-' + (j + 1) + '.' + ext;
          zip.file(path, match[2], { base64: true });
          rels.push('<Relationship Id="' + rel + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/' + path.split('/').pop() + '"/>');
          objectRelationships[j].image = rel;
        }
      }
      const hyperlink = safeHyperlink(obj.hyperlink);
      if (hyperlink) {
        const rel = 'rId' + nextRelationship++;
        rels.push('<Relationship Id="' + rel + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="' + esc(hyperlink) + '" TargetMode="External"/>');
        objectRelationships[j].hyperlink = rel;
      }
    }
    zip.file('ppt/slides/slide' + (i + 1) + '.xml', slideXml(slide, i, objectRelationships, dimensions));
    zip.file('ppt/slides/_rels/slide' + (i + 1) + '.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' + rels.join('') + '</Relationships>');
  });
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', compression: 'DEFLATE' });
}


