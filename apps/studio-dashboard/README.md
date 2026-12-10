# Studio Suite

Dashboard web privata per accedere ai dodici prodotti della suite dalla stessa origine. Le app si aprono nelle pagine `/pdf/`, `/immagini/`, `/video/`, `/documenti/`, `/fogli/`, `/presentazioni/`, `/social/`, `/spazio/`, `/quick-tools/`, `/design/`, `/audio/` e `/meeting/`.

Preferiti e strumenti aperti di recente sono salvati nel browser locale. La dashboard e le app possono essere usate da browser desktop senza scaricare installer per Windows o macOS.

Il codice sorgente della dashboard è in `index.html`; `pnpm run build:web` assembla qui intorno i renderer statici dei prodotti. Il sito online resta privato e viene pubblicato con Sites.
