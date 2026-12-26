# App Palestra per iPhone e Apple Watch

Dentro c'è la Palestra di sempre (le stesse schermate della pagina web), più
le cose che una pagina web non può fare:

- **Battito in diretta dal Watch.** Quando apri un allenamento sull'iPhone,
  sul Watch parte da solo un allenamento di forza. Il battito arriva sul
  telefono ogni pochi secondi: lo vedi nel cuore in alto e su ogni serie.
- **Grafico di tutto l'allenamento.** A fine allenamento l'app legge da Salute
  il battito completo. Nello Storico trovi il grafico con una fascia
  numerata per ogni esercizio e un punto sul picco di ogni serie.
- **Recupero sul polso.** Il Watch mostra il conto alla rovescia e vibra alla
  fine, anche col telefono bloccato. Senza Watch avvisa una notifica.
- **Serie dal polso.** Sul Watch c'è la serie che tocca adesso, col peso già
  proposto: il tasto verde la registra, un tocco sul testo cambia peso e
  ripetizioni (− / + o corona). Finite le serie propone il prossimo esercizio.
  Col telefono bloccato le serie restano in coda e arrivano dopo.
- **Musica.** Il pulsante con la nota in alto a destra apre il volume, la
  scelta dell'uscita (AirPods, casse), i comandi di Apple Music con playlist e
  brani, e le scorciatoie per Spotify e YouTube Music. Sul Watch la seconda
  pagina ("In riproduzione") comanda qualunque app di musica.
- **Schermo sempre acceso**, gestito da iOS.

## Installarla con TestFlight (consigliato)

L'app del Watch arriva insieme a quella dell'iPhone: non serve registrare il
Watch ne' attivare la Modalita' sviluppatore.

1. **Apri** `Palestra.xcodeproj`. In *Signing & Capabilities* scegli il *Team*
   per **Palestra** e per **PalestraWatch**.
2. **Crea la scheda dell'app** su appstoreconnect.apple.com: *App → + → Nuova
   app*, piattaforma iOS, bundle ID `com.megagiov.palestra`, SKU `palestra`.
   Il nome deve essere libero su tutto l'App Store (es. "Palestra Marco").
3. In Xcode, in alto: schema **Palestra**, destinazione **Any iOS Device**.
4. Menu *Product → Archive*. Alla fine: *Distribute App → TestFlight Internal
   Only → Distribute*.
5. Su App Store Connect, scheda *TestFlight*: crea un gruppo di test interno e
   aggiungi la tua email. Devi essere un utente dell'account: se non lo sei,
   ti invita il titolare da *Utenti e accessi*.
6. **Elimina dall'iPhone l'app installata prima da Xcode solo dopo aver
   esportato il backup**, se TestFlight non riesce a sostituirla.
7. Sull'iPhone installa **TestFlight** dall'App Store, accetta l'invito e
   installa Palestra. Sul Watch arriva da sola; se no: app *Watch* → in fondo →
   *Installa* accanto a Palestra.
8. Apri Palestra **una volta sul Watch** e una sull'iPhone, e consenti Salute.

Ogni versione dura 90 giorni. Per caricarne una nuova alza il numero *Build*
(`CURRENT_PROJECT_VERSION`) in tutti e due i target e ripeti i passi 3 e 4.

## Installarla dal cavo (in alternativa)

Il Watch deve comparire in Xcode, *Window → Devices and Simulators*, sotto
l'iPhone. I nomi generici tipo "Apple Watch Ultra 3 (49mm)" sono simulatori.
Se sul Watch esce "impossibile verificare l'integrita'", di solito il Watch
non e' registrato nell'account sviluppatore: usa TestFlight.

## Portare dentro i tuoi allenamenti

L'app nuova ha una memoria sua: parte vuota.

1. Nella Palestra che usi adesso (quella sulla schermata Home): *Altro →
   Esporta backup* → *Salva su File*.
2. Nell'app nuova: *Altro → Importa backup* → scegli il file → *Sostituisci*.

Da quel momento usa l'app nuova. Puoi togliere dalla Home quella vecchia.

## Come si usa

- Apri la Palestra sull'iPhone e registra la prima serie (o premi *Allenati*
  su una scheda): sul Watch parte l'allenamento. Se non parte, tocca il
  cuore in alto → *Avvia sul Watch*, oppure apri Palestra sul Watch → *Solo
  battito*.
- Sul Watch battito, tempo, **+30** e musica stanno nella stessa schermata.
  La corona regola il volume. Il pulsante rosso a
  sinistra del battito: **Pausa** e **Termina**. Scorrendo di lato: musica grande.
- Si può partire anche dal Watch: apri Palestra, tocchi una scheda e registri
  tutto da lì. L'iPhone riceve l'allenamento appena può. Una serie sbagliata si corregge dall'iPhone.
- Lo schermo del Watch resta acceso, attenuato col polso abbassato, se e'
  attivo *Impostazioni → Schermo e luminosita' → Always On*.
- Premi *Termina* sull'iPhone: l'allenamento si chiude anche sul Watch e
  finisce in Salute, con battito e calorie.
- Per gli allenamenti vecchi senza battito, nello Storico c'è *Prendi il
  battito dal Watch*.

## Aggiornamenti

Le schermate arrivano dalla pagina pubblicata, quindi le novità della
Palestra arrivano da sole, senza reinstallare. Bisogna ricaricare l'app solo
quando cambia questa cartella (`palestra-ios/`).

## Limiti di Apple

- Dal pannello Musica dell'iPhone si comanda solo Apple Music. Spotify e le
  altre si aprono con un tocco; play, pausa e brani li comandi dal Watch.
- Il volume di iOS si cambia solo dal suo cursore: i pulsanti − e + lo
  muovono a scatti.

## Com'è fatta dentro

| File | Cosa fa |
|---|---|
| `Palestra/PalestraApp.swift` | Avvio, pannelli Musica e Condividi |
| `Palestra/WebView.swift` | La pagina della Palestra, link esterni, conferme |
| `Palestra/AppModel.swift` | Messaggi con la pagina (`js/native.js`), Watch, Salute |
| `Palestra/HealthManager.swift` | Avvio dell'allenamento sul Watch, lettura del battito |
| `Palestra/WatchLink.swift` | Il filo iPhone ↔ Watch (WatchConnectivity) |
| `Palestra/MusicPanel.swift` | Volume, uscita audio, Apple Music, altre app |
| `PalestraWatch/WorkoutManager.swift` | Allenamento sul Watch, battito, invio al telefono |
| `PalestraWatch/WatchRoot.swift` | Le pagine del Watch |
| `PalestraWatch/SetLog.swift` | Serie dal polso: programma, proposte, coda |
| `PalestraWatch/SetViews.swift` | Riga della serie, peso e ripetizioni, scelta esercizio |
| `Config/` | Info.plist ed entitlement (Salute, domini della pagina) |

Il progetto usa le cartelle sincronizzate di Xcode 16: un file nuovo messo in
`Palestra/` o `PalestraWatch/` entra da solo nell'app, senza toccare il
progetto.
