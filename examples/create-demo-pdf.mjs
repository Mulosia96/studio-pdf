import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const pdf = await PDFDocument.create()
const regular = await pdf.embedFont(StandardFonts.Helvetica)
const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
const ink = rgb(0.12, 0.19, 0.25)
const muted = rgb(0.38, 0.45, 0.5)
const blue = rgb(0.16, 0.37, 0.47)

const first = pdf.addPage([595, 842])
first.drawText('Documento di prova', { x: 58, y: 762, size: 26, font: bold, color: ink })
first.drawText('Studio PDF · file dimostrativo', { x: 58, y: 738, size: 11, font: regular, color: muted })
first.drawLine({ start: { x: 58, y: 716 }, end: { x: 537, y: 716 }, thickness: 1, color: rgb(0.85, 0.89, 0.91) })
first.drawText('Seleziona questa riga per modificarne il testo.', {
  x: 58, y: 675, size: 15, font: regular, color: ink
})
first.drawText('Puoi aggiungere una nota o una firma cliccando nel punto desiderato.', {
  x: 58, y: 644, size: 12, font: regular, color: muted
})
first.drawText('Prova anche a inserire un testo in questo spazio libero:', {
  x: 58, y: 560, size: 12, font: regular, color: muted
})
first.drawRectangle({ x: 58, y: 365, width: 210, height: 142, color: rgb(0.91, 0.95, 0.96) })
first.drawRectangle({ x: 80, y: 386, width: 166, height: 100, color: blue })
first.drawText('AREA IMMAGINE', {
  x: 110, y: 430, size: 14, font: bold, color: rgb(1, 1, 1)
})
first.drawText('Puoi coprire quest’area con un’immagine inserita.', {
  x: 58, y: 339, size: 10, font: regular, color: muted
})
first.drawText('Il PDF originale non viene sovrascritto durante la modifica.', {
  x: 58, y: 62, size: 10, font: regular, color: muted
})

const second = pdf.addPage([595, 842])
second.drawText('Seconda pagina', { x: 58, y: 762, size: 24, font: bold, color: ink })
second.drawText('Usa le miniature per passare tra le pagine e riordinarle.', {
  x: 58, y: 724, size: 13, font: regular, color: muted
})
second.drawText('Firma di esempio:', { x: 58, y: 620, size: 12, font: regular, color: ink })
second.drawLine({ start: { x: 58, y: 580 }, end: { x: 315, y: 580 }, thickness: 1, color: rgb(0.75, 0.8, 0.83) })

await writeFile(fileURLToPath(new URL('./Documento_demo.pdf', import.meta.url)), await pdf.save())
