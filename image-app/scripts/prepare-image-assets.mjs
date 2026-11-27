import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const heicEntry = require.resolve('@discourse/heic/decode.js')
const heicRoot = path.dirname(heicEntry)
const destinationDirectory = path.resolve('renderer-public/codecs/heic')

await mkdir(destinationDirectory, { recursive: true })
await copyFile(path.join(heicRoot, 'codec/dec/heic_dec.wasm'), path.join(destinationDirectory, 'heic_dec.wasm'))
console.log('Decoder HEIC pronto.')
