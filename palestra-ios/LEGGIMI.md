# App Palestra per iPhone e Apple Watch

Dentro c'è la Palestra di sempre (le stesse schermate della pagina web), più
le cose che una pagina web non può fare:

- **Battito in diretta dal Watch.** Quando apri un allenamento sull'iPhone,
  sul Watch parte da solo un allenamento di forza. Il battito arriva sul
  telefono ogni pochi secondi: lo vedi nel cuore in alto e su ogni serie.
- **Grafico di tutto l'allenamento.** A fine allenamento l'app legge da Salute
  il battito completo. Nello Storico trovi il grafico con una fascia
  numerata per ogni esercizio e un punto sul picco di ogni serie.
- **Vibrazione a fine recupero**, sul telefono e sul polso.
- **Musica.** Il pulsante con la nota in alto a destra apre il volume, la
  scelta dell'uscita (AirPods, casse), i comandi di Apple Music con playlist e
  brani, e le scorciatoie per Spotify e YouTube Music. Sul Watch la terza
  pagina ("In riproduzione") comanda qualunque app di musica.
- **Schermo sempre acceso**, gestito da iOS.

## Installarla (una volta, dal Mac)

Serve: il Mac con **Xcode** (gratis sull'App Store), l'account sviluppatore
Apple, l'iPhone col cavo e il Watch abbinato.

1. **Scarica il progetto.** In Xcode: *Clone Git Repository…* (oppure menu
   *Integrate → Clone…*), indirizzo `https://github.com/megagiov/ginevra`,
   ramo `claude/adoring-albattani-e4rjgx`.
2. **Apri** `palestra-ios/Palestra.xcodeproj`.
3. **Firma.** Clicca su *Palestra* in alto a sinistra → scheda *Signing &
   Capabilities*. Per **Palestra** e per **PalestraWatch** scegli in *Team* il
   tuo account sviluppatore.
   - Se Xcode dice che l'identificativo è già usato: *Build Settings* del
     progetto, cerca `BUNDLE_ID_BASE` e metti per esempio
     `com.tuonome.palestra`. Si cambia lì una volta sola, vale per tutte e due.
4. **Collega l'iPhone** col cavo e sbloccalo. La prima volta su iPhone:
   *Impostazioni → Privacy e sicurezza → Modalità sviluppatore* → attiva e
   riavvia. Fai lo stesso sul Watch (*Impostazioni → Privacy e sicurezza →
   Modalità sviluppatore*).
5. In alto in Xcode scegli il tuo **iPhone** come destinazione e premi **▶**.
   L'app si installa sull'iPhone. Quella del Watch arriva da sola dopo un
   minuto o due; se non arriva, apri l'app *Watch* sull'iPhone → *Palestra* →
   *Installa*.
6. **Primo avvio:** consenti Salute (battito e allenamenti) sia sull'iPhone
   sia sul Watch, e Musica sull'iPhone.

## Portare dentro i tuoi allenamenti

L'app nuova ha una memoria sua: parte vuota.

1. Nella Palestra che usi adesso (quella sulla schermata Home): *Altro →
   Esporta backup* → *Salva su File*.
2. Nell'app nuova: *Altro → Importa backup* → scegli il file → *Sostituisci*.

Da quel momento usa l'app nuova. Puoi togliere dalla Home quella vecchia.

## Come si usa

- Apri la Palestra sull'iPhone e registra la prima serie (o premi *Allenati*
  su una scheda): sul Watch parte l'allenamento. Se non parte, tocca il
  cuore in alto → *Avvia sul Watch*, oppure apri Palestra sul Watch → *Avvia
  ora*.
- Sul Watch scorri in verticale: **battito e tempo**, **Termina**, **musica**.
- Premi *Termina* sull'iPhone: l'allenamento si chiude anche sul Watch e
  finisce in Salute, con battito e calorie.
- Per gli allenamenti vecchi senza battito, nello Storico c'è *Prendi il
  battito dal Watch*.

## Aggiornamenti

Le schermate arrivano dalla pagina pubblicata, quindi le novità della
Palestra arrivano da sole, senza reinstallare. Bisogna rifare il passo 5 solo
quando cambia questa cartella (`palestra-ios/`).

Con l'account sviluppatore a pagamento l'app installata da Xcode dura un
anno. Dopo, ripeti il passo 5, oppure passiamo a TestFlight.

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
| `PalestraWatch/WatchRoot.swift` | Le tre pagine del Watch |
| `Config/` | Info.plist ed entitlement (Salute, domini della pagina) |

Il progetto usa le cartelle sincronizzate di Xcode 16: un file nuovo messo in
`Palestra/` o `PalestraWatch/` entra da solo nell'app, senza toccare il
progetto.
