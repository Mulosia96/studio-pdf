# Studio Immagini 0.1.0

Prima app desktop della suite Studio dopo Studio PDF. Editor raster locale per Windows e macOS, con livelli per immagini, testo e forme.

## Flussi inclusi

- Aprire un’immagine e aggiungere altre immagini come livelli.
- Selezionare, spostare, ridimensionare e riordinare i livelli.
- Modificare il testo e lo stile dei livelli testuali.
- Applicare luminosità, contrasto e saturazione ai livelli immagine.
- Aggiungere forme, ritagliare l’area di lavoro e ridimensionare il progetto.
- Annullare e ripetere le modifiche recenti.
- Esportare in PNG, JPEG o WebP.

Il progetto usa il decoder del browser per i formati comuni e decoder locali per TIFF e HEIC/HEIF. Per GIF animate viene usato il primo fotogramma. L’editor è una prima versione raster: non apre ancora i livelli nativi di PSD, file RAW o progetti di altri editor.

## Avvio e pacchetti

Richiede Node.js 22.12 o superiore e pnpm.

```powershell
pnpm install
pnpm dev
pnpm dist:win
```

Per creare il pacchetto macOS, eseguire `pnpm dist:mac` su un Mac. Distribuzione e aggiornamenti richiedono firma e notarizzazione specifiche per ciascuna piattaforma.
