# CRM Mutua

Web app installabile (PWA) per i contatti di Mutua MBA: telefonate pianificate giorno per giorno, follow-up,
rubrica con colonne 1–4, smistamento dei nomi. Funziona anche offline.

## Dati
I contatti stanno sul dispositivo (IndexedDB) e, con la sincronizzazione attiva, in un repository GitHub
**privato** separato (`procuremindconsulting-ux/crm-mutua-dati`, file `contatti.json`, un contatto per riga).
Questo repository contiene solo il codice, nessun dato.
Per ogni contatto vince la modifica più recente (campo `agg`); le eliminazioni restano in `eliminati`.

## Piano delle telefonate
- Impostazioni (scheda Altro): telefonate al giorno (30), giorni di chiamata (Mar–Ven), giorni esclusi.
- **Pianifica / Ripianifica**: prima le telefonate non fatte dei giorni scorsi, poi quelle già in piano,
  poi i nuovi contatti: colonna 1 nell'ordine della lista, poi le agenzie per priorità e potenziale.
  I follow-up con data occupano posti nella giornata; quelli scaduti passano al primo giorno utile.
- Una telefonata è fatta quando il contatto ha una riga di storico dalla data in piano in poi (esclusi i prossimi passi).
- Il prossimo passo salvato entra nello storico con tipo "Prossimo passo"; archiviato diventa "Fatto" con la data. Nessuno dei due conta come contatto avvenuto.
- Esiti rapidi nella scheda: Non risponde (richiamo al prossimo giorno di telefonate), Da richiamare,
  Interessato, Appuntamento fissato, Non interessato.

## Sviluppo
Nessuna build: file statici. Prova in locale con `py -m http.server 5180` e il finto GitHub
`node scripts/mock-github.mjs` (token `token-di-prova`, repo `utente/dati`, api `http://127.0.0.1:5190`).
Ogni push su `main` pubblica su GitHub Pages con il workflow `.github/workflows/pages.yml` (Settings → Pages → Source: GitHub Actions).
