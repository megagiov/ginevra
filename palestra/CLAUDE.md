# Palestra — note per chi ci lavora

App web offline per registrare gli allenamenti. L'utente e' italiano: testi,
commit e spiegazioni in italiano.

## Pubblicare: tre passi, nell'ordine

1. `node tools/versione.js` — **obbligatorio**. Il service worker serve l'app
   dalla memoria del telefono e scarica una versione nuova solo se cambia la
   versione in `sw.js`. Dimenticarlo ha gia' lasciato l'utente per giorni su
   una versione vecchia, convinto di avere correzioni che non gli erano
   arrivate.
2. `NODE_PATH=<node_modules con playwright> ./tests/run.sh` — deve passare
   tutto. Rifiuta di partire se la versione e' vecchia.
3. Copiare `palestra/` sul ramo `gh-pages` e fare push. **Solo quella
   cartella**: nella radice di `gh-pages` c'e' un altro sito dell'utente, con
   un trasferimento di dominio in corso. Non toccarlo.

## Cose da non promettere

- Vibrazione su iPhone: nessuna versione di Safari la concede alle web app.
- Battito in tempo reale dall'Apple Watch in Safari: HealthKit e Bluetooth
  non sono accessibili dal web. La strada e' l'automazione di fine
  allenamento + "Incolla dal Watch", oppure un'app nativa (serve un Mac).

## Schermo acceso

Il Wake Lock il sistema lo toglie a ogni blocco del telefono o cambio di app:
va richiesto di nuovo al ritorno (`visibilitychange`) e a ogni tocco. Su
iPhone c'e' anche un video nero muto in loop, in base64 dentro `js/app.js`:
non spostarlo in un file, dal service worker Safari non legge i video
(richieste a pezzi) e non lo farebbe partire. Prova: `tests/schermo.test.js`.

## Catalogo

I nomi italiani stanno in `tools/nomi-it.json`, i riassunti di esecuzione in
`tools/riassunti-it.json` (chiave: nome inglese). Dopo averli cambiati:
`node tools/build-catalog.js`, poi `node tools/versione.js`.

Gli esercizi aggiunti a mano (senza foto) stanno in `tools/extra-it.json`:
`node tools/aggiungi-extra.js` li rimette nel catalogo senza rete.

## App per iPhone + Watch

Sta in `../palestra-ios/` (fuori da questa cartella, non va su `gh-pages`).
Carica la pagina pubblicata in una WKWebView: le novita' di questa cartella
arrivano anche li' senza reinstallare. I messaggi fra pagina e Swift sono
descritti in `js/native.js`; se ne aggiungi uno, aggiornalo da tutte e due le
parti (`AppModel.handle` in Swift). Prova: `tests/nativa.test.js` simula il
lato Swift. Qui non si compila Swift: gli errori di Xcode li riporta l'utente.
