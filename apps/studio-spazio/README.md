# Spazio

Spazio porta nella suite Studio l'app web personale per appunti, calendario, attività e registrazioni.

## Dati e privacy

I dati restano nell'archivio IndexedDB locale del browser. La sincronizzazione cloud non è attiva. Per trasferire contenuti tra dispositivi si usano le funzioni di esportazione e importazione già presenti nell'app.

## Origine del codice

Il codice applicativo deriva dal repository privato [Mulosia96/Spazio](https://github.com/Mulosia96/Spazio), integrato nella suite senza cambiare il modello locale dei dati. La privacy policy dell'app è disponibile dalla navigazione di Spazio.

## Sviluppo

Esegui `pnpm --filter studio-spazio dev` per avviare la web app in locale. Per creare la suite web completa usa `pnpm run build:web`.
