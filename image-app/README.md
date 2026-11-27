# Studio Immagini 0.1.0

Prima app desktop della suite Studio dopo Studio PDF. Editor raster locale per Windows e macOS, con livelli per immagini, testo e forme.

Demo browser privata: [apri Studio Immagini](https://studio-immagini-demo.smokyaloes9.chatgpt.site/).

## Flussi inclusi

- Aprire un’immagine e aggiungere altre immagini come livelli.
- Selezionare, spostare, ridimensionare e riordinare i livelli.
- Ruotare e ribaltare i livelli immagine selezionati.
- Disegnare con il pennello come livello spostabile, cancellare pixel da un livello immagine e campionare colori dall’area di lavoro.
- Tracciare una selezione libera per isolare l’area sul livello o copiarla in un nuovo livello.
- Modificare il testo e lo stile dei livelli testuali.
- Applicare luminosità, contrasto e saturazione ai livelli immagine.
- Aggiungere rettangoli, quadrati, ellissi, cerchi, triangoli, frecce, linee, stelle, rombi ed esagoni; modificare riempimento e contorno separatamente.
- Rimuovere lo sfondo da un livello immagine e ripristinare l’originale.
- Annullare e ripetere le modifiche recenti.
- Esportare in PNG, JPEG, WebP, BMP o SVG. SVG conserva testo e forme come vettori e incorpora le immagini come PNG.

Il progetto usa il decoder del browser per i formati comuni e decoder locali per TIFF e HEIC/HEIF. Per GIF animate viene usato il primo fotogramma. La rimozione sfondo usa Transformers.js e MODNet in locale; al primo utilizzo scarica il runtime e il modello, mentre l’immagine resta sul dispositivo. MODNet è orientato soprattutto ai ritratti. L’editor è una prima versione raster: non apre ancora i livelli nativi di PSD, file RAW o progetti di altri editor.

## Avvio e pacchetti

Richiede Node.js 22.12 o superiore e pnpm.

```powershell
pnpm install
pnpm dev
pnpm dist:win
```

Per creare il pacchetto macOS, eseguire `pnpm dist:mac` su un Mac. Distribuzione e aggiornamenti richiedono firma e notarizzazione specifiche per ciascuna piattaforma.
