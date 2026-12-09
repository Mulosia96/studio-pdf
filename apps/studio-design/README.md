# Design Studio

Editor grafico web per materiali di comunicazione. La prima versione include template modificabili per post social, flyer, banner/copertine, biglietti da visita e infografiche, inserimento e trascinamento di testo/formule/immagini, controlli per riempimento e contorno, dimensioni pagina, esportazione SVG/PNG, salvataggio e apertura di progetti JSON, brand kit locale e firma email HTML.

L’editor usa un canvas SVG, quindi il file SVG esportato mantiene gli elementi vettoriali selezionabili nei programmi compatibili. Il PNG viene rasterizzato alla dimensione impostata del progetto. Le immagini raster importate sono incorporate nel file progetto e possono aumentare la dimensione; per ora sono limitate a 5 MB ciascuna. I font disponibili sono quelli installati nel sistema/browser e il risultato può variare sui dispositivi che non hanno lo stesso font. I template sono punti di partenza, non modelli con contenuti o licenze di immagini stock.

I dati di progetto e il brand kit sono salvati localmente nel browser.

Per provare la web app in locale: `pnpm --filter studio-design dev`. Per creare la suite web completa: `pnpm run build:web`.
