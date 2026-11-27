import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const tesseractEntry = require.resolve('tesseract.js')
const tesseractRoot = path.dirname(path.dirname(tesseractEntry))
const packageRequire = createRequire(tesseractEntry)
const tesseractCoreEntry = packageRequire.resolve('tesseract.js-core')
const tesseractCoreRoot = path.dirname(tesseractCoreEntry)
const heicEntry = require.resolve('@discourse/heic/decode.js')
const heicRoot = path.dirname(heicEntry)
const outputRoot = path.join(projectRoot, 'src/renderer/public/ocr')
const outputCore = path.join(outputRoot, 'core')
const outputGenerated = path.join(projectRoot, 'src/renderer/src/generated')
const outputHeic = path.join(projectRoot, 'src/renderer/public/codecs/heic')

await rm(outputRoot, { recursive: true, force: true })
await rm(outputHeic, { recursive: true, force: true })
await mkdir(outputCore, { recursive: true })
await mkdir(outputGenerated, { recursive: true })
await mkdir(outputHeic, { recursive: true })
await cp(path.join(tesseractRoot, 'dist/worker.min.js'), path.join(outputRoot, 'worker.min.js'))
await cp(path.join(tesseractRoot, 'dist/worker.min.js.LICENSE.txt'), path.join(outputRoot, 'worker.min.js.LICENSE.txt'))

for (const variant of ['lstm', 'simd-lstm', 'relaxedsimd-lstm']) {
  const fileName = `tesseract-core-${variant}.wasm.js`
  await cp(path.join(tesseractCoreRoot, fileName), path.join(outputCore, fileName))
}

await cp(path.join(tesseractCoreRoot, 'LICENSE'), path.join(outputCore, 'LICENSE'))
await cp(path.join(heicRoot, 'codec/dec/heic_dec.wasm'), path.join(outputHeic, 'heic_dec.wasm'))

const italianData = await readFile(path.join(projectRoot, 'node_modules/@tesseract.js-data/ita/4.0.0_best_int/ita.traineddata.gz'))
const englishData = await readFile(path.join(projectRoot, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'))
const generatedData = [
  `export const italianOcrDataUrl = 'data:application/gzip;base64,${italianData.toString('base64')}'`,
  `export const englishOcrDataUrl = 'data:application/gzip;base64,${englishData.toString('base64')}'`
].join('\n') + '\n'
await writeFile(path.join(outputGenerated, 'ocr-data.js'), generatedData, 'utf8')
console.log('Prepared local OCR assets and TIFF/HEIC image decoders.')
