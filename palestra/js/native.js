/* Ponte con l'app Palestra per iPhone e Apple Watch.
 *
 * Nel browser normale questo file non fa niente: Native.ok() e' falso e
 * tutto il resto dell'app funziona come sempre.
 *
 * Dentro l'app nativa (cartella palestra-ios/ del repository) la pagina gira in
 * una WKWebView e parla con il codice Swift:
 *
 *   pagina -> app   window.webkit.messageHandlers.palestra.postMessage({...})
 *       start   allenamento aperto: l'app fa partire l'allenamento sul Watch
 *       end     allenamento chiuso: l'app lo chiude sul Watch
 *       sync    rimandami i battiti dell'allenamento in corso (dopo un ricarico)
 *       rest    recupero cominciato, finisce a "until": lo conta anche il Watch
 *       restStop  recupero saltato
 *       buzz    fine recupero: vibra il telefono e il polso
 *       music   apri il pannello della musica
 *       share   condividi un testo o un file (backup) col menu di iOS
 *       open    apri un indirizzo fuori dall'app (WhatsApp, Spotify...)
 *       request domanda con risposta (battiti da Salute fra due orari: heartRate;
 *               riepilogo per la pagina Salute: healthSummary; serie registrate
 *               dal polso e non ancora ritirate: wrist)
 *       plan    programma di oggi per il Watch (testo JSON, vuoto = niente)
 *       routines  le schede (testo JSON), per partire dal Watch
 *       wristAck  serie dal polso scritte: l'app puo' toglierle dalla coda
 *
 *   app -> pagina   Native.reply(id, dati), HR.nativeSample(bpm, t),
 *                   HR.nativeSamples([[t, bpm], ...]), Native.status({...}),
 *                   Native.restUntil(ms), Native.endFromWatch(),
 *                   Native.wrist() = ci sono serie dal polso da ritirare
 */
const Native = (function () {
  let seq = 0;
  const attese = {};
  let stato = { watch: 'spento' };     // gli altri stati: STATI_WATCH in app.js
  const ascoltatori = [];

  function handler() {
    return window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.palestra;
  }

  function ok() { return !!handler(); }

  function send(msg) {
    const h = handler();
    if (!h) return false;
    try { h.postMessage(msg); return true; } catch (e) { return false; }
  }

  // Domanda con risposta. Se l'app non risponde entro il tempo, null.
  function request(what, payload, timeoutMs) {
    if (!ok()) return Promise.resolve(null);
    const id = 'r' + (++seq);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { delete attese[id]; resolve(null); }, timeoutMs || 10000);
      attese[id] = (dati) => { clearTimeout(timer); resolve(dati); };
      if (!send({ type: 'request', id, what, payload: payload || {} })) {
        clearTimeout(timer); delete attese[id]; resolve(null);
      }
    });
  }

  function reply(id, dati) {
    const fn = attese[id];
    if (!fn) return;
    delete attese[id];
    fn(dati);
  }

  function status(s) {
    stato = Object.assign({}, stato, s || {});
    ascoltatori.forEach((fn) => { try { fn(stato); } catch (e) { /* */ } });
  }

  function onStatus(fn) { ascoltatori.push(fn); }
  // +30 premuto sul Watch: la fine del recupero, in millisecondi.
  let suRecupero = null;
  function onRest(fn) { suRecupero = fn; }
  function restUntil(ms) { if (suRecupero) suRecupero(Number(ms)); }
  // "Termina" toccato sul Watch.
  let suFine = null;
  function onEnd(fn) { suFine = fn; }
  function endFromWatch() { if (suFine) suFine(); }
  // Serie registrate sul Watch, da ritirare con request('wrist').
  let suPolso = null;
  function onWrist(fn) { suPolso = fn; }
  function wrist() { if (suPolso) suPolso(); }
  function watchState() { return stato.watch || 'spento'; }
  function watchDetail() { return stato.detail || ''; }

  // Se la pagina gira dentro l'app, lo segno subito: il CSS mostra i
  // pulsanti che servono solo li' (Musica) e nasconde quelli inutili.
  if (ok()) document.documentElement.classList.add('nativa');

  return { ok, send, request, reply, status, onStatus, onRest, restUntil, onEnd, endFromWatch, onWrist, wrist, watchState, watchDetail };
})();
