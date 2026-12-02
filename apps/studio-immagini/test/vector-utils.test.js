import assert from 'node:assert/strict'
import test from 'node:test'
import { canvasSamplePoint, shapeSvg } from '../src/renderer/src/vector-utils.js'

test('mappa i punti del documento sui pixel reali del canvas anche con zoom e DPR', () => {
  assert.deepEqual(canvasSamplePoint({ x: 25, y: 40 }, 1500, 2400, 500, 800), { x: 75, y: 120 })
  assert.deepEqual(canvasSamplePoint({ x: -1, y: 900 }, 1500, 2400, 500, 800), { x: 0, y: 2399 })
  assert.deepEqual(canvasSamplePoint({ x: 10, y: 10 }, 0, 0, 500, 800), { x: 0, y: 0 })
})

test('esporta in SVG tutte le forme disponibili', () => {
  const kinds = ['rect', 'square', 'ellipse', 'circle', 'triangle', 'arrow', 'line', 'star', 'diamond', 'hexagon']
  for (const shapeKind of kinds) {
    const output = shapeSvg({ type: 'shape', shapeKind, x: 10, y: 20, width: 120, height: 80 })
    assert.match(output, /^<(?:rect|ellipse|polygon|path)\b/, shapeKind)
    assert.doesNotMatch(output, /NaN|undefined/)
  }
  assert.equal((shapeSvg({ type: 'shape', shapeKind: 'star', x: 0, y: 0, width: 100, height: 100 }).match(/,/g) || []).length, 10)
})

test('mantiene riempimento, solo contorno, colore linea e forme legacy nell’export', () => {
  const outline = shapeSvg({ type: 'rect', x: 1, y: 2, width: 30, height: 40, fillEnabled: false, strokeColor: '#112233', strokeWidth: 3 })
  assert.match(outline, /fill="none"/)
  assert.match(outline, /stroke="#112233" stroke-width="3"/)

  const line = shapeSvg({ type: 'line', x: 0, y: 5, width: 20, height: 4, color: '#445566' })
  assert.match(line, /<path\b/)
  assert.match(line, /stroke="#445566" stroke-width="5"/)
  assert.equal(shapeSvg({ type: 'shape', shapeKind: 'unknown', x: 0, y: 0, width: 1, height: 1 }), '')
})

test('protegge attributi SVG e ignora geometrie non finite', () => {
  const output = shapeSvg({ type: 'rect', x: 0, y: 0, width: 20, height: 10, color: 'x" onload="alert(1)' })
  assert.ok(output.includes('fill="x&quot; onload=&quot;alert(1)"'))
  assert.doesNotMatch(output, / onload="/)
  assert.equal(shapeSvg({ type: 'rect', x: Number.NaN, y: 0, width: 20, height: 10 }), '')
})
