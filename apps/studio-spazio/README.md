# Spazio

Spazio porta nella suite Studio l'app personale per appunti, calendario, attività e registrazioni, disponibile in una finestra desktop Windows/macOS e nella dashboard web.

## Dati e privacy

I dati restano nell'archivio IndexedDB locale del browser o dell'app desktop. Non viene aggiunta sincronizzazione cloud. Per trasferire contenuti tra dispositivi si usano le funzioni di esportazione e importazione già presenti nell'app.

## Origine del codice

Il codice applicativo deriva dal repository privato [Mulosia96/Spazio](https://github.com/Mulosia96/Spazio), integrato nella suite senza cambiare il modello locale dei dati. La privacy policy dell'app è disponibile dalla navigazione di Spazio.

## Sviluppo

Esegui pnpm --filter studio-spazio dev per l'avvio, pnpm --filter studio-spazio build per compilare, oppure il comando dist:win o dist:mac per creare l'installer.
