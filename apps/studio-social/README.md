# Studio Social

Studio Social è uno strumento local-first per organizzare la presenza social di una persona, un gruppo o un'azienda. I dati del progetto restano nel browser o sul dispositivo e possono essere esportati come backup JSON.

## Funzioni

- Calendario editoriale mensile e gestione di bozze, revisioni, approvazioni, pianificazioni e contenuti pubblicati.
- Composer con anteprima per Instagram, Facebook, LinkedIn, X, TikTok, YouTube e Pinterest.
- Libreria locale per immagini e video, con allegati alle bozze.
- Campagne con obiettivi, budget e intervallo temporale.
- Profili, suggerimenti locali per caption, hashtag e orari, e registrazione manuale dei risultati.
- Esportazione JSON, CSV e iCalendar, oltre a importazione dei backup.
- Tutorial incluso, salvataggio locale e app desktop Electron per Windows e macOS.

La pianificazione e i suggerimenti funzionano senza collegare account social. La pubblicazione automatica e la raccolta automatica delle metriche richiedono integrazioni autorizzate con le API ufficiali delle singole piattaforme.

## Sviluppo

```powershell
pnpm --filter studio-social dev
pnpm --filter studio-social build
pnpm --filter studio-social dist:win
pnpm --filter studio-social dist:mac
```
