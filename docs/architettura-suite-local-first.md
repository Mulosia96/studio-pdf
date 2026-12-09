# Architettura local-first di Suite Studio

## Distribuzione

Suite Studio viene distribuita come applicazione web statica: la dashboard e i dodici prodotti condividono la stessa origine e si aprono nel browser. Non vengono creati installer Windows o macOS. Il sorgente conserva alcuni processi Electron usati in precedenza per sviluppo e smoke automatizzati, ma questi file non entrano nella cartella web pubblicata.

`pnpm run build:web` prepara i renderer delle app, copia soltanto file web in `dist/` e include le pagine `/pdf/`, `/documenti/`, `/fogli/`, `/immagini/`, `/video/`, `/presentazioni/`, `/social/`, `/spazio/`, `/quick-tools/`, `/design/`, `/audio/` e `/meeting/`. `pnpm dev` serve la build a `http://127.0.0.1:4173`; ogni prodotto può essere avviato singolarmente dal proprio workspace.

## Dati locali e PWA

La suite usa IndexedDB per bozze e dati locali quando il prodotto lo supporta; Spazio mantiene un archivio distinto. Le esportazioni vengono scaricate dal browser e non vengono incluse nella cache offline. I service worker memorizzano interfaccia e risorse statiche; la PWA richiede HTTPS o localhost. Microfono, schermo, clipboard e correzione ortografica dipendono dalle API e dai permessi del browser.

`packages/studio-core` contiene il draft store e il client di sincronizzazione opzionale. Le bozze restano locali finché l’utente non collega un endpoint e abilita esplicitamente la copia online. Il token rimane in memoria nel browser. Il server `services/studio-sync-server` è un riferimento self-hosted: non offre ancora identità, login, cifratura applicativa o hosting gestito, quindi non va esposto a utenti pubblici né usato per dati riservati.

## Formati e interoperabilità

PDF, DOCX, XLSX, PPTX, immagini, audio e video vengono gestiti dal renderer web e dalle librerie incluse. I formati di Office sono interoperabili ma non pienamente compatibili con Microsoft 365: elementi non implementati possono essere semplificati durante conversione o export. Studio PDF non converte il testo preesistente in oggetti PDF nativi modificabili e i livelli di testo non costituiscono redazione sicura.

## Roadmap tecnica

1. Consolidare la build web statica e la dashboard privata per tutti i prodotti.
2. Verificare i flussi di file, IndexedDB, PWA, accessibilità e permessi nei browser supportati.
3. Migliorare i round-trip DOCX/XLSX/PPTX e la gestione dei file media più grandi.
4. Riprogettare eventuali funzioni cloud solo dopo aver definito identità, cifratura, backup e gestione dei dati aziendali.
