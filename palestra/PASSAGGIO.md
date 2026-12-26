# Passaggio di consegne — app Palestra

Per il Claude che riprende il progetto. Aggiornato al 16 dicembre 2026
(versione online: vedi `js/version.js`). Leggi questo, poi `CLAUDE.md` (regole di
pubblicazione) e `README.md` (cosa fa l'app e com'e' fatta dentro).

## L'utente

- Parla italiano, scrive frasi brevi e spesso con refusi: rispondi in
  italiano semplice, senza gergo tecnico. Commit, testi dell'app e
  documentazione: tutto in italiano.
- Non e' uno sviluppatore. Vuole risultati che funzionano sul telefono, non
  spiegazioni di codice. Mostra cosa cambia per lui, in poche righe.
- Usa **iPhone** con l'app aggiunta alla schermata Home, e un **Apple Watch**.
  Ha un **Mac** e (dal 16 dicembre) un **account sviluppatore Apple**. Ha un NAS Synology, escluso per ora ("escludiamo il nas").
- Ha un **personal trainer** a cui manda gli allenamenti su WhatsApp.
- Ha segnalato due volte che le cose sono **troppo piccole** (foto, poi testo):
  ogni nuova schermata deve essere leggibile a un braccio di distanza.

## Dove sta tutto

| Cosa | Dove |
|---|---|
| Codice | repo `megagiov/ginevra`, cartella `palestra/` |
| App iPhone + Watch | stessa repo, cartella `palestra-ios/` (Swift, Xcode 16+) |
| Ramo di lavoro | `claude/adoring-albattani-e4rjgx` |
| PR | #1, aperta, base `claude/ui-ux-pro-max-install-6d9bd5`, non ancora unita |
| Sito pubblicato | https://megagiov.github.io/ginevra/palestra/ |
| Pubblicazione | ramo `gh-pages`, cartella `palestra/` |

Nel ramo `gh-pages` ci sono anche **altre cose dell'utente**: un sito nella
radice (con un trasferimento di dominio in corso) e l'app Padel in
`padel/`. Si tocca solo `palestra/`.

**Attenzione, due copie del codice.** Un'altra sessione ha lavorato su una
copia di Palestra nel ramo `claude/determined-wright-y0s3fv` e da li' ha
pubblicato la funzione "dalla scheda ci si allena direttamente". Quella
modifica e' stata riportata nel ramo di lavoro (commit `64ed6cc`), quindi
oggi `claude/adoring-albattani-e4rjgx` e il sito sono identici. Prima di
pubblicare controlla sempre che `gh-pages` non contenga modifiche che il tuo
ramo non ha:

```bash
git fetch origin gh-pages
git diff --stat HEAD origin/gh-pages -- palestra   # deve essere vuoto, o solo cose tue
```

## Com'e' fatta, in breve

Web app installabile (PWA), **niente framework e niente build**: HTML, CSS e
JavaScript semplici. Funziona senza rete. I dati stanno solo sul telefono
(IndexedDB); il backup e' un file JSON che si salva dal menu Condividi.

- `js/app.js` — quasi tutta l'app (viste, pannello di registrazione, timer,
  schede, condivisione, schermo acceso)
- `js/db.js` — IndexedDB e impostazioni predefinite (`DEFAULT_SETTINGS`)
- `js/catalog.js` + `data/catalog.json` — 876 esercizi con foto (le foto
  restano sul CDN jsDelivr, non nel repo)
- `js/hr.js` — battito dall'Apple Watch (incolla da Comandi rapidi)
- `js/chart.js` — grafici SVG fatti a mano
- `sw.js` — service worker, versione calcolata da `tools/versione.js`
- `tools/` — generatori: catalogo, nomi italiani, riassunti, icone, versione
- `js/native.js` — ponte con l'app per iPhone; nel browser non fa niente
- `tests/` — 13 suite (`nativa.test.js` simula l'app per iPhone), Playwright in Chromium (anche iPhone
  simulato)

Memoria nel browser: IndexedDB `palestra` (esercizi, schede, sessioni,
serie, impostazioni), `localStorage` `palestra-ui` (filtri e posizione
della lista), `palestra-testo` (misura del testo, letta da `index.html`
prima di disegnare).

## Cosa ha chiesto e deciso l'utente (non rimettere in discussione)

- App offline sul telefono, dati in locale con backup JSON.
- Pannello principale = tutti gli esercizi in vista, con foto grandi e i
  carichi dell'ultima volta. Pulsanti + e − grandi. Le schede sono
  secondarie, ma da una scheda ci si allena direttamente.
- L'allenamento parte da solo con la prima serie e si chiude dopo
  **15 minuti** senza registrare (scelta sua). Prima della prima serie
  aspetta fino a 2 ore.
- Nomi degli esercizi in italiano. Al posto della traduzione completa delle
  istruzioni, un **riassunto breve in italiano** per ogni esercizio
  (`tools/riassunti-it.json`, scritti a mano uno per uno). Mancano solo
  "Croce di ferro" e "Jackknife laterale", che nel dataset non hanno
  istruzioni.
- I filtri della ricerca restano uguali quando si torna alla lista.
- Condivisione su WhatsApp: l'app prepara il testo, **il contatto lo sceglie
  lui**.
- Testo grande: misura "Grande" predefinita, regolabile in Altro → Testo.
- Schermo sempre acceso finche' l'app e' aperta, regolabile in Altro →
  Schermo.

## App per iPhone + Watch (`palestra-ios/`, avviata il 16 dicembre)

L'utente ha scelto l'app vera (non solo l'import a fine allenamento) e ha
chiesto anche volume e musica. Com'e' fatta:

- **iPhone**: WKWebView che carica la pagina pubblicata (domini app-bound per
  avere il service worker). Ponte JS ↔ Swift descritto in `js/native.js`.
- **Watch**: HKWorkoutSession di forza, avviata dall'iPhone con
  `startWatchApp`; manda il battito con WatchConnectivity; salva in Salute.
- **Fine allenamento**: la pagina chiede `heartRate` all'app, che unisce
  Salute + battiti in diretta (Salute puo' essere indietro di qualche minuto).
- **Musica**: pannello nativo (MPVolumeView, AVRoutePickerView, Apple Music
  con playlist e brani, scorciatoie per Spotify/YouTube Music);
  `NowPlayingView` sul Watch comanda qualunque app. Gia' detto all'utente:
  dall'iPhone non si comanda Spotify, solo Apple Music.
- **Non compilata qui** (niente Xcode nel container): la prima compilazione la
  fa l'utente sul Mac. Se ci sono errori te li riporta: correggili in
  `palestra-ios/`. Istruzioni per lui in `palestra-ios/LEGGIMI.md`.
- I dati dell'app nuova partono vuoti: si spostano col backup.

## Manuale, piani, guida e Salute (26 dicembre)

L'utente ha mostrato un'altra app chiedendo di prenderne il meglio. Prese le
idee, **non i disegni ne' le foto** (sono di altri): la figura dei muscoli e'
nostra, `js/muscles.js`.

- **Manuale** (voce in basso): 14 gruppi, ricerca, attrezzi, preferiti. I
  comuni vengono prima (`Catalog.group`). Progressi e' passato sotto Storico.
- **Libreria**: 241 esercizi nuovi (in tutto oltre 1100) in `tools/extra-it.json`, senza foto: si vede la figura.
  Dopo una modifica: `node tools/aggiungi-extra.js`, poi `versione.js`.
- **Ricerca** in `Catalog.find`: sinonimi, singolari, errori di battitura. Le
  parole in piu' stanno in PIU_MUSCOLO, PIU_NOME, PIU_ATTREZZO; gli attrezzi
  corretti in `tools/attrezzi-it.json`. Prima l'attrezzo, poi il muscolo.
- **Creare una scheda**: stesso Manuale in modalita' scelta (`state.scelta`).
- **Watch**: pulsante rosso per Pausa e Termina; Termina chiude anche la pagina.
- **Approvato e pubblicato il 26 dicembre 2026.**
- **Serie dal polso (app 1.4, build 8 con l'avvio di una scheda dal Watch: `routines` e `wrist` con `start`; la 6 tagliava i tasti musica, `NowPlayingView` non si rimpicciolisce)**: la pagina manda `plan` (JSON, solo se
  cambia); il Watch registra e manda `wrist`; l'iPhone le tiene in coda
  (UserDefaults) finche' la pagina non le ritira con `request('wrist')` e
  conferma con `wristAck`. Id deciso dal Watch (`polso-...`), quindi niente
  doppioni. All'avvio si ritirano PRIMA di `loadSession`, se no l'allenamento
  si chiuderebbe da solo. Swift non compilato qui: solo sintassi.
- **Piani pronti** in `js/plans.js` (8 obiettivi, 2 luoghi, 4 livelli): creano
  schede normali. Nessun peso consigliato, per scelta.
- **Guida** nel pannello: cerchi, "Prossimo", "Cambia" (vale solo per oggi).
- **Prova da atleta (26 dicembre)**: `bozza()` propone la serie n dell'ultima
  volta (piramidi), piu' o meno la differenza di oggi; recupero per esercizio
  in `item.rest` (`recuperoDi`); finite le serie il pulsante grande diventa
  "Prossimo"; `consiglioCarico()` suggerisce di salire; alla fine si va su Oggi
  con il riepilogo (`state.riepilogo`, solo in memoria: sparisce ricaricando).
- **Salute** (Storico > Salute): richiesta `healthSummary`, solo lettura, dati
  non salvati ne' messi nel backup. Serve l'app 1.3. Misure a mano in
  `settings.misure`.

## Cose in sospeso

1. **App 1.1 (2) su TestFlight dal 26 dicembre 2026**: l'utente conferma che
   funziona su iPhone e Watch veri. Manca l'esito di un allenamento intero.
   - **1.3 (5) preparata il 26 dicembre** (contiene la 1.2, da compilare): pagina Salute; battito, barra verde-rosso (min, max, attuale; fondo 220-eta'), recupero, +30 e
     NowPlayingView nella stessa pagina del Watch; con Always On numeri grandi.
     Usa piu' app di musica: tasti propri comanderebbero solo Apple Music. Da
     verificare come si vede NowPlayingView in mezza altezza.
   - La build scade dopo 90 giorni (circa 26 marzo 2027): ricaricarla prima,
     alzando `CURRENT_PROJECT_VERSION` in tutti e due i target.
   - Da aprile 2027 Apple accetta solo app fatte con Xcode 27. Il Mac
     dell'utente usa l'SDK 26.5 e risulta Intel: verificare se lo supporta.
   - Xcode non vede il suo Watch: per installare si usa solo TestFlight.
   - Rimandati: backup automatico su iCloud (permesso in piu' nella firma) e
     sessione Watch "mirrored" al posto di WatchConnectivity.
2. **Spostamento sull'hosting di startupmoda.com** (WordPress su Aruba).
   L'utente ha chiesto se conviene; gli e' stato proposto, in ordine:
   backup automatico e sincronizzazione tra dispositivi; battito del Watch
   inviato direttamente al server; pagina privata per il personal;
   notifica di fine recupero a schermo bloccato (da provare, precisione
   incerta su hosting condiviso); indirizzo proprio. **Non ha ancora scelto
   niente e sul sito non e' stato toccato nulla.** Se si fa: la cache Aruba
   HiSpeed va esclusa per la cartella dell'app (altrimenti gli aggiornamenti
   non arrivano piu'), i dati vanno spostati a mano col backup (indirizzo
   nuovo = app vuota), servono password e HTTPS perche' sono dati di salute.
3. **Schermo acceso su iPhone vero non ancora confermato.** Gli e' stato
   chiesto di dire, dopo un allenamento, se lo schermo e' rimasto acceso.
4. **La descrizione della PR #1 e' indietro**: non parla di testo grande,
   schermo acceso, allenamento dalla scheda, battito per serie e app iPhone + Watch.

## Cose da non promettere (gia' spiegate all'utente)

- Vibrazione su iPhone: Safari non la concede alle web app. A fine recupero
  lo schermo lampeggia di verde e suona. (Nell'app per iPhone invece vibrano
  telefono e polso.)
- Battito in diretta dall'Apple Watch in Safari: impossibile dal web. Arriva
  a fine allenamento con Comandi rapidi + "Incolla dal Watch". In diretta
  solo con l'app per iPhone.
- Suono o segnale con il telefono bloccato in tasca: il browser si ferma.

## Lavorare in un container cloud

```bash
cd palestra
# Playwright e Chromium ci sono gia' nel container:
NODE_PATH=/opt/node22/lib/node_modules ./tests/run.sh
```

- `run.sh` avvia da solo un server sulla porta 8777; la prova degli
  aggiornamenti ne usa uno sulla 8791. Se una prova si interrompe a meta',
  quel server resta acceso e la volta dopo falsa i risultati: controlla con
  `pgrep -af http.server` e chiudi per numero di processo. Non usare
  `pkill -f "http.server 879"`: ammazza anche la shell che lo lancia.
- Se Playwright cerca un Chromium che non c'e', usa
  `CHROMIUM_PATH=/opt/pw-browsers/chromium`.
- Le foto degli esercizi in prova non si vedono (il Chromium del container
  non raggiunge il CDN): e' normale.
- Il separatore delle migliaia dipende dalla versione di Chromium ("1200" o
  "1.200"): i test accettano entrambi.

## Pubblicare (riassunto; le regole complete sono in CLAUDE.md)

```bash
cd palestra
node tools/versione.js                                  # obbligatorio
NODE_PATH=/opt/node22/lib/node_modules ./tests/run.sh   # tutto verde
cd .. && git add -A palestra && git commit && git push -u origin claude/adoring-albattani-e4rjgx
git checkout gh-pages && git pull origin gh-pages
git checkout claude/adoring-albattani-e4rjgx -- palestra/
git status --short          # solo righe palestra/
git commit -m "Palestra: ... (versione <xxx>)" && git push origin gh-pages
git checkout claude/adoring-albattani-e4rjgx
```

Poi verifica che il sito serva la nuova versione (GitHub Pages ci mette
1-3 minuti), e che radice e `padel/` rispondano ancora:

```bash
curl -s "https://megagiov.github.io/ginevra/palestra/js/version.js?x=$RANDOM"
curl -s -o /dev/null -w "%{http_code}\n" https://megagiov.github.io/ginevra/
curl -s -o /dev/null -w "%{http_code}\n" https://megagiov.github.io/ginevra/padel/
```

Sul telefono l'aggiornamento arriva alla riapertura dell'app, con l'avviso
"App aggiornata".

## Errori gia' pagati (non rifarli)

- **Versione non aggiornata** → i telefoni restano sulla versione vecchia.
  Sempre `tools/versione.js` prima di pubblicare.
- **Il service worker cancellava le cache delle altre app** dello stesso
  dominio (Padel): ora pulisce solo i nomi che iniziano con `palestra-`.
  Le cache sono condivise da tutto `megagiov.github.io`.
- **Video da file servito dal service worker**: Safari non lo fa partire.
  Il video dello schermo acceso resta in base64 dentro `js/app.js`.
- **Wake Lock chiesto una volta sola**: il sistema lo toglie a ogni blocco;
  va richiesto al ritorno e al tocco.
- **Testo grande vs pannello di registrazione**: "Registra serie" e lo
  sforzo (RPE) devono stare in uno schermo da 390×844. Lo verificano
  `tests/testo.test.js` e `tests/schede-info.test.js`.
- **Foto con URL relativo prima che il catalogo fosse caricato** → sparivano
  dalla seconda apertura. L'indirizzo del CDN e' una costante in
  `js/catalog.js`.

## File CLAUDE.md nella radice del repo

Riguarda i video su Artlist, non quest'app. Le sue regole valgono solo se
ti chiedono di generare video, immagini o voci su Artlist: in quel caso
leggi prima `video-prodotto/ARTLIST.md`.
