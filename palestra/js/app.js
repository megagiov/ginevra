/* Palestra — registro allenamenti offline.
 * Stato in IndexedDB (js/db.js), catalogo foto in js/catalog.js,
 * battito cardiaco in js/hr.js. Niente framework: una vista e' una funzione
 * che torna HTML, piu' delega degli eventi su [data-act]. */
const App = (function () {
  const state = {
    view: 'oggi',
    settings: null,
    exercises: [],
    exMap: {},
    routines: [],
    session: null,
    sets: [],
    lastPerf: {},
    bestPrior: {},
    lastUsed: {},          // exerciseId -> quando l'hai toccato l'ultima volta
    muscleFilter: '',
    routineOpen: null,     // scheda in cui sei entrato (vista Schede)
    routineEdit: null,     // scheda aperta in modifica
    logExId: null,         // esercizio aperto nel pannello di registrazione
    resumable: null,       // sessione chiusa da poco che si puo' riprendere
    progressEx: null,
    lastTrainedEx: null,
    progressMetric: 'top',
    // Ricerca nel catalogo: resta com'era quando ci torni.
    pick: { tab: 'mine', q: '', muscle: '', eq: '', scroll: 0 },
    man: { g: '', q: '', eq: '', mu: '', fav: '', max: 40 },   // Manuale: gruppo, ricerca, attrezzo, muscolo, elenco (pref | miei)
    scelta: null,          // scheda in preparazione: { nome, routineId, ids: [] }
    piano: {},             // scelte del piano pronto in preparazione
    scrollByView: {},
    lastView: null
  };

  /* ================= utilita' ================= */

  const $ = (sel, root) => (root || document).querySelector(sel);

  // Filtri e ricerca sopravvivono anche alla chiusura dell'app. Sono comodita'
  // di questo telefono, non dati: se il browser non li salva, pazienza.
  const MEM_KEY = 'palestra-ui';
  function memLoad() {
    try {
      const m = JSON.parse(localStorage.getItem(MEM_KEY) || '{}');
      if (typeof m.muscleFilter === 'string') state.muscleFilter = m.muscleFilter;
      if (typeof m.routineOpen === 'string') state.routineOpen = m.routineOpen;
      if (m.pick && typeof m.pick === 'object') state.pick = Object.assign(state.pick, m.pick);
    } catch (e) { /* niente memoria: si riparte dai valori normali */ }
  }
  function memSave() {
    try {
      localStorage.setItem(MEM_KEY, JSON.stringify({ muscleFilter: state.muscleFilter, pick: state.pick, routineOpen: state.routineOpen }));
    } catch (e) { /* navigazione privata o spazio pieno */ }
  }
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function icon(name, cls) {
    return '<svg class="ico' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  }

  // Solo per mostrare: in italiano i decimali vanno con la virgola.
  // Non usarla mai per riempire un campo numerico, che vuole il punto.
  function num(n) {
    const v = Number(n) || 0;
    return Math.abs(v % 1) > 0.001 ? v.toFixed(1).replace('.', ',') : String(Math.round(v));
  }

  const fmtDate = (ts) => new Date(ts).toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' });
  const fmtDateShort = (ts) => new Date(ts).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
  const fmtTime = (ts) => new Date(ts).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

  function fmtDur(ms) {
    if (!ms || ms < 0) return '—';
    const m = Math.round(ms / 60000);
    if (m < 60) return m + ' min';
    return Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm';
  }

  function giorniFa(ts) {
    const g = Math.floor((Date.now() - ts) / 86400000);
    if (g <= 0) return 'oggi';
    if (g === 1) return 'ieri';
    return g + ' giorni fa';
  }

  function mmss(sec) {
    const s = Math.max(0, Math.round(sec));
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }

  // Epley: stima del massimale da carico e ripetizioni.
  function e1rm(weight, reps) {
    if (!weight || !reps) return 0;
    return reps === 1 ? weight : weight * (1 + reps / 30);
  }

  function volume(sets) {
    return sets.reduce((t, s) => t + (s.warmup ? 0 : (s.weight || 0) * (s.reps || 0)), 0);
  }

  let toastTimer = null;
  function toast(msg, isError) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('error', !!isError);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2800);
  }

  const describeSets = (sets) => sets.map((s) => num(s.weight) + '×' + s.reps + (s.warmup ? ' (r)' : '')).join(' · ');

  function unitLabels(ex) {
    const u = (ex && ex.unit) || 'kg';
    if (u === 'time') return { w: 'kg', r: 'sec', repWord: 'sec' };
    if (u === 'bw') return { w: 'zavorra', r: 'reps', repWord: 'reps' };
    return { w: 'kg', r: 'reps', repWord: 'reps' };
  }

  function thumbFor(ex) {
    if (ex && ex.img) return Catalog.imageUrl(ex.img);
    if (ex && ex.catalogId && Catalog.loaded()) {
      const it = Catalog.get(ex.catalogId);
      if (it && it.img.length) return Catalog.imageUrl(it.img[0]);
    }
    return '';
  }

  // Dove la foto non c'e' (esercizi aggiunti a mano o creati da te) si vede
  // la figura col muscolo che lavora.
  const MUSCOLO_DI = { Gambe: 'Quadricipiti', Schiena: 'Dorsali', Braccia: 'Bicipiti', Core: 'Addominali' };
  function figuraPer(muscolo, cls) {
    const m = MUSCOLO_DI[muscolo] || muscolo;
    return Muscles.has(m)
      ? '<span class="' + cls + ' ph fig">' + Muscles.tile(m) + '</span>'
      : '<span class="' + cls + ' ph">' + icon('dumbbell') + '</span>';
  }

  /* ================= timer di recupero ================= */

  const Rest = (function () {
    let endAt = 0, iv = null, total = 0, audioCtx = null, ctxMode = null;
    let scheduled = [];          // oscillatori gia' programmati per il bip
    let beepArmed = false;       // il bip e' affidato all'orologio audio

    // Modalita' del suono: 'mix' suona sopra la musica senza fermarla ma
    // rispetta l'interruttore silenzioso; 'silent' suona anche col silenzioso
    // ma su iPhone puo' mettere in pausa la musica; 'off' niente.
    function mode() {
      const s = state.settings || {};
      if (s.soundMode) return s.soundMode;
      return s.sound === false ? 'off' : 'mix';
    }

    // Safari decide la categoria audio quando nasce il contesto: va impostata
    // prima. Senza, l'audio web finisce in 'ambient' e il silenzioso lo zittisce.
    function applySession() {
      try {
        if (navigator.audioSession) {
          navigator.audioSession.type = mode() === 'silent' ? 'playback' : 'transient';
        }
      } catch (e) { /* API non disponibile: pazienza */ }
    }

    function ctx() {
      if (mode() === 'off') return null;
      try {
        if (audioCtx && ctxMode !== mode()) {
          // Cambiata la modalita': il contesto va ricreato perche' conti.
          audioCtx.close().catch(() => {});
          audioCtx = null;
        }
        if (!audioCtx) {
          applySession();
          audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          ctxMode = mode();
        }
        if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
        return audioCtx;
      } catch (e) { return null; }
    }

    // Tre bip programmati sull'orologio audio, non su un setInterval: cosi'
    // suonano puntuali anche se il browser rallenta i timer della pagina.
    function scheduleBeep(delaySec) {
      cancelBeep();
      const c = ctx();
      if (!c) return false;
      applySession();
      const t0 = c.currentTime + Math.max(0.05, delaySec);
      [0, 0.22, 0.44].forEach((off) => {
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = 'sine';
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, t0 + off);
        g.gain.exponentialRampToValueAtTime(0.5, t0 + off + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.16);
        o.connect(g); g.connect(c.destination);
        o.start(t0 + off);
        o.stop(t0 + off + 0.18);
        scheduled.push(o);
      });
      beepArmed = true;
      return true;
    }

    function cancelBeep() {
      scheduled.forEach((o) => { try { o.stop(); } catch (e) { /* gia' fermo */ } });
      scheduled = [];
      beepArmed = false;
    }

    function canVibrate() { return typeof navigator.vibrate === 'function'; }

    function buzz() {
      // Dentro l'app per iPhone vibrano il telefono e il polso.
      if (Native.send({ type: 'buzz' })) return;
      if (state.settings && state.settings.vibrate && canVibrate()) navigator.vibrate([200, 90, 200]);
    }

    // Su iPhone la vibrazione non esiste per le web app: al suo posto lo
    // schermo lampeggia, cosi' il segnale arriva comunque se lo stai guardando.
    function flash() {
      const f = $('#rest-flash');
      if (!f) return;
      f.hidden = false;
      f.classList.remove('go');
      void f.offsetWidth;          // riavvia l'animazione
      f.classList.add('go');
      setTimeout(() => { f.hidden = true; f.classList.remove('go'); }, 1600);
    }

    // Ogni tocco rianima l'audio: iOS lo sospende quando vuole.
    function unlock() { ctx(); }

    function paint() {
      const left = (endAt - Date.now()) / 1000;
      $('#rest-time').textContent = mmss(left);
      $('#rest-fill').style.width = (total > 0 ? Math.max(0, Math.min(1, left / total)) * 100 : 0).toFixed(1) + '%';
      // La barra fissa finisce sotto al pannello: qui il conto alla rovescia
      // si vede anche mentre registri la serie dopo.
      const sheet = $('#sheet-rest');
      if (sheet) {
        sheet.hidden = !!$('#c-rest');      // con la scheda lo dice il cerchio
        sheet.textContent = 'Recupero ' + mmss(left);
      }
      const c = $('#c-rest');
      if (c) {
        c.classList.add('va');
        c.style.setProperty('--p', total > 0 ? Math.max(0, Math.min(1, left / total)) : 0);
        c.querySelector('b').textContent = mmss(left);
      }
      if (left <= 0) finish(false);
    }

    // late = ci si accorge della fine solo tornando all'app: niente bip in
    // ritardo, che suonerebbe a caso minuti dopo, solo il segnale visivo.
    function finish(late) {
      clearInterval(iv); iv = null;
      $('#rest-time').textContent = '00:00';
      $('#rest-fill').style.width = '0%';
      $('#rest-bar').classList.add('done');
      if (late) cancelBeep();
      else if (!beepArmed && mode() !== 'off') scheduleBeep(0);   // riserva
      beepArmed = false;
      scheduled = [];
      flash();
      if (!late) buzz();
      setTimeout(() => { if (!iv) stop(); }, 2500);
    }

    function start(seconds) {
      total = seconds;
      endAt = Date.now() + seconds * 1000;
      $('#rest-bar').hidden = false;
      $('#rest-bar').classList.remove('done');
      document.body.classList.add('rest-on');
      scheduleBeep(seconds);
      Native.send({ type: 'rest', until: endAt });   // lo conta anche il Watch
      paint();
      clearInterval(iv);
      iv = setInterval(paint, 250);
    }

    function stop() {
      if (iv) Native.send({ type: 'restStop' });     // saltato prima della fine
      clearInterval(iv); iv = null;
      cancelBeep();
      const sheet = $('#sheet-rest');
      if (sheet) sheet.hidden = true;
      const c = $('#c-rest');
      if (c) {
        c.classList.remove('va');
        c.style.setProperty('--p', 1);
        c.querySelector('b').textContent = mmss(recuperoDi(state.logExId));
      }
      $('#rest-bar').hidden = true;
      $('#rest-bar').classList.remove('done');
      document.body.classList.remove('rest-on');
    }

    function adjust(sec) {
      if ($('#rest-bar').hidden) return;
      endAt += sec * 1000;
      if (sec > 0) total += sec;
      if (endAt < Date.now()) endAt = Date.now();
      scheduleBeep((endAt - Date.now()) / 1000);
      Native.send({ type: 'rest', until: endAt });
      paint();
    }

    // Il recupero e' stato allungato dal Watch: seguo la sua fine, senza
    // rimandargliela.
    function setUntil(ms) {
      if (!ms || ms <= Date.now()) return;
      if (!iv) total = 0;
      endAt = ms;
      total = Math.max(total, (ms - Date.now()) / 1000);
      $('#rest-bar').hidden = false;
      $('#rest-bar').classList.remove('done');
      document.body.classList.add('rest-on');
      scheduleBeep((ms - Date.now()) / 1000);
      clearInterval(iv);
      iv = setInterval(paint, 250);
      paint();
    }

    // Tornando sull'app dopo aver bloccato lo schermo: se il recupero e'
    // finito nel frattempo lo chiudo senza bip tardivi.
    function resync() {
      if (!iv) return;
      if (Date.now() >= endAt) finish(true);
      else { scheduleBeep((endAt - Date.now()) / 1000); paint(); }
    }

    // Per il pulsante di prova nelle impostazioni.
    function test() {
      const ok = scheduleBeep(0.05);
      beepArmed = false;
      scheduled = [];
      flash();
      buzz();
      return { suono: ok, contesto: audioCtx ? audioCtx.state : 'assente',
        sessione: navigator.audioSession ? navigator.audioSession.type : 'non supportata',
        vibrazione: canVibrate() };
    }

    return { start, stop, adjust, setUntil, running: () => !!iv, unlock, resync, test, canVibrate, reset: () => { ctxMode = null; } };
  })();

  /* ================= schermo acceso ================= */

  // Lo schermo non deve spegnersi mentre ti alleni. Due strade insieme:
  // - Wake Lock, il modo ufficiale. Il sistema lo toglie da solo appena
  //   l'app va in secondo piano o il telefono si blocca: va richiesto di
  //   nuovo ogni volta che torni nell'app.
  // - Su iPhone anche un video nero di 4 secondi, muto e senza traccia
  //   audio, che gira in loop: nelle app aggiunte alla Home prima di
  //   iOS 18.4 il Wake Lock risponde "fatto" ma lo schermo si spegne lo
  //   stesso. Il video non tocca la musica e non compare in Riproduzione.
  //   Sta qui dentro e non in un file: dal service worker Safari non sa
  //   leggere i video a pezzi e non lo farebbe partire.
  const Awake = (() => {
    const VIDEO = 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAPDbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAD6AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAu50cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAD6AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAEAAAABAAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAA+gAAAAAAABAAAAAAJmbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAoABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAACEW1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAdFzdGJsAAAAuXN0c2QAAAAAAAAAAQAAAKlhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAEAAQABIAAAASAAAAAAAAAABFExhdmM2MS4zLjEwMCBsaWJ4MjY0AAAAAAAAAAAAAAAAGP//AAAAL2F2Y0MBQsAe/+EAF2dCwB7ZBCbARAAAAwAEAAADAFA8WLkgAQAFaMuDyyAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAIKgAACCoAAAAYc3R0cwAAAAAAAAABAAAAKAAABAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAABAAAAKAAAAAEAAAC0c3RzegAAAAAAAAAAAAAAKAAAAo8AAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAUc3RjbwAAAAAAAAABAAAD8wAAAGF1ZHRhAAAAWW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALGlsc3QAAAAkqXRvbwAAABxkYXRhAAAAAQAAAABMYXZmNjEuMS4xMDAAAAAIZnJlZQAABB1tZGF0AAACcQYF//9t3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NCByMzE5MSA0NjEzYWMzIC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyNCAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTAgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MToweDExMSBtZT1oZXggc3VibWU9NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MCBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTIgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0wIHdlaWdodHA9MCBrZXlpbnQ9MjUwIGtleWludF9taW49MTAgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD00MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAWZYiED/JigADD7JycnXXXXXXXXXXXXgAAAAZBmjgf4RgAAAAGQZpUB/hGAAAABkGaYD/CMAAAAAZBmoA/wjAAAAAGQZqgP8IwAAAABkGawD/CMAAAAAZBmuA/wjAAAAAGQZsAP8IwAAAABkGbID/CMAAAAAZBm0A/wjAAAAAGQZtgP8IwAAAABkGbgD/CMAAAAAZBm6A/wjAAAAAGQZvAP8IwAAAABkGb4D/CMAAAAAZBmgA/wjAAAAAGQZogP8IwAAAABkGaQD/CMAAAAAZBmmA/wjAAAAAGQZqAP8IwAAAABkGaoD/CMAAAAAZBmsA/wjAAAAAGQZrgP8IwAAAABkGbAD/CMAAAAAZBmyA/wjAAAAAGQZtAP8IwAAAABkGbYD/CMAAAAAZBm4A/wjAAAAAGQZugP8IwAAAABkGbwD/CMAAAAAZBm+A/wjAAAAAGQZoAP8IwAAAABkGaID/CMAAAAAZBmkA/wjAAAAAGQZpgP8IwAAAABkGagD/CMAAAAAZBmqA/wjAAAAAGQZrAO8IwAAAABkGa4DfCMA==';
    const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let lock = null;
    let video = null;
    let chiesto = false;

    function voluto() {
      const modo = (state.settings && state.settings.screenAwake) || 'sempre';
      if (modo === 'mai') return false;
      if (modo === 'allenamento') return !!state.session;
      return true;
    }

    function chiediLock() {
      if (lock || chiesto || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
      chiesto = true;
      navigator.wakeLock.request('screen').then((l) => {
        chiesto = false;
        if (!voluto()) { l.release().catch(() => {}); return; }
        lock = l;
        // tolto dal sistema (schermo bloccato, app in secondo piano):
        // al ritorno si richiede
        l.addEventListener('release', () => { if (lock === l) lock = null; });
      }).catch(() => { chiesto = false; });
    }

    function avviaVideo() {
      if (!iOS && 'wakeLock' in navigator) return;      // non serve
      if (!video) {
        video = document.createElement('video');
        video.setAttribute('playsinline', '');
        video.setAttribute('muted', '');
        video.setAttribute('aria-hidden', 'true');
        video.muted = true;
        video.loop = true;
        video.className = 'sveglia';
        video.src = VIDEO;
        document.body.appendChild(video);
      }
      if (video.paused) {
        const p = video.play();
        if (p && p.catch) p.catch(() => { /* serve un tocco: riprovo al prossimo */ });
      }
    }

    function aggiorna() {
      // Nell'app per iPhone lo schermo lo tiene acceso iOS, senza trucchi.
      if (Native.ok()) { Native.send({ type: 'awake', on: voluto() }); return; }
      if (voluto()) {
        chiediLock();
        avviaVideo();
      } else {
        if (lock) { const l = lock; lock = null; l.release().catch(() => {}); }
        if (video && !video.paused) video.pause();
      }
    }

    function stato() {
      if (!voluto()) return 'spento';
      const v = video && !video.paused;
      if (lock && v) return 'acceso (Wake Lock e video)';
      if (lock) return 'acceso (Wake Lock)';
      if (v) return 'acceso (video)';
      return 'in attesa di un tocco sullo schermo';
    }

    return { aggiorna, stato, attivo: () => Native.ok() || !!lock || !!(video && !video.paused) };
  })();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    Awake.aggiorna();
    Rest.resync();
    daPolso(false);
  });
  // Safari fa partire il video solo dopo un tocco: ogni tocco e' buono per
  // riprovare, e non costa niente se e' gia' tutto acceso.
  document.addEventListener('pointerdown', () => { if (!Awake.attivo()) Awake.aggiorna(); }, true);

  /* ================= modale ================= */

  function openModal(title, bodyHtml) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = bodyHtml;
    $('#modal-root').hidden = false;
  }

  function closeModal() {
    $('#modal-root').hidden = true;
    $('#modal-body').innerHTML = '';
  }

  /* ================= dati ================= */

  function loadCore() {
    return Promise.all([DB.getSettings(), DB.listExercises(), DB.listRoutines()])
      .then(([settings, exercises, routines]) => {
        state.settings = settings;
        applicaTesto(settings.textSize);
        state.exercises = exercises;
        state.exMap = {};
        exercises.forEach((e) => { state.exMap[e.id] = e; });
        state.routines = routines;
      });
  }

  // L'ultimo momento in cui l'allenamento ha dato segni di vita: l'ultima
  // serie, l'avvio, oppure il momento in cui l'hai ripreso a mano.
  function lastActivity(session, sets) {
    let t = session.startedAt;
    if (sets && sets.length) t = Math.max(t, sets[sets.length - 1].ts);
    if (session.resumedAt) t = Math.max(t, session.resumedAt);
    return t;
  }

  // Dopo quanto tempo fermo l'allenamento si chiude da solo. Prima della
  // prima serie si aspetta fino a due ore: fra l'avvio della scheda e la
  // prima serie ci stanno spogliatoio e riscaldamento, e chiudere dopo 15
  // minuti faceva sparire la scheda prima di cominciare.
  function closeLimit(sets) {
    const limit = (state.settings.autoCloseMinutes || 15) * 60000;
    return sets && sets.length ? limit : Math.max(limit, 2 * 3600000);
  }

  function loadSession() {
    return DB.activeSession().then((s) => {
      if (!s) return finishLoad(null, []);
      return DB.setsOfSession(s.id).then((sets) => {
        const idle = Date.now() - lastActivity(s, sets);
        if (idle > closeLimit(sets)) {
          // La chiudo all'ora dell'ultima serie, non adesso: cosi' la durata
          // nello storico resta quella vera.
          s.endedAt = lastActivity(s, sets);
          s.autoClosed = true;
          return DB.put('sessions', s).then(() => finishLoad(null, []));
        }
        return finishLoad(s, sets);
      });
    });
  }

  function finishLoad(session, sets) {
    state.session = session;
    state.sets = sets;
    Awake.aggiorna();
    avvisaWatch(session);
    return loadHistory().then(() => (session ? null : loadResumable()));
  }

  // Un allenamento chiuso da meno di due ore si puo' riprendere con un tocco:
  // serve quando la chiusura automatica scatta durante un recupero lungo.
  function loadResumable() {
    state.resumable = null;
    return DB.listSessions().then((rows) => {
      const last = rows.filter((r) => r.endedAt)[0];
      if (last && Date.now() - last.endedAt < 2 * 3600000) state.resumable = last;
    });
  }

  function sessionExerciseIds() {
    const ids = [];
    (state.session && state.session.plan ? state.session.plan : []).forEach((p) => {
      if (ids.indexOf(p.exerciseId) === -1) ids.push(p.exerciseId);
    });
    state.sets.forEach((s) => { if (ids.indexOf(s.exerciseId) === -1) ids.push(s.exerciseId); });
    return ids;
  }

  // Ultima volta, record precedente e ultimo utilizzo, per ogni esercizio.
  // Una sola lettura di tutte le serie: in locale e' piu' veloce di una query
  // per esercizio, e serve comunque l'elenco completo per ordinare la lista.
  function loadHistory() {
    return DB.getAll('sets').then((all) => {
      all.sort((a, b) => a.ts - b.ts);
      const byEx = {};
      all.forEach((x) => { (byEx[x.exerciseId] = byEx[x.exerciseId] || []).push(x); });

      state.lastPerf = {};
      state.bestPrior = {};
      state.lastUsed = {};
      const curId = state.session ? state.session.id : null;

      Object.keys(byEx).forEach((exId) => {
        const rows = byEx[exId];
        state.lastUsed[exId] = rows[rows.length - 1].ts;
        const past = rows.filter((r) => r.sessionId !== curId && !r.warmup);
        if (!past.length) return;
        const lastSid = past[past.length - 1].sessionId;
        const lastSets = past.filter((r) => r.sessionId === lastSid);
        state.lastPerf[exId] = { ts: lastSets[lastSets.length - 1].ts, sets: lastSets };
        state.bestPrior[exId] = past.reduce((b, x) => Math.max(b, e1rm(x.weight, x.reps)), 0);
      });
    });
  }

  /* ================= vista: Oggi (pannello principale) ================= */

  function viewOggi() {
    let h = '';
    if (state.session) h += sessionBar();
    else if (state.resumable) h += resumeBar();
    else h += '<p class="lead">Tocca l\u2019esercizio che stai per fare. L\u2019allenamento parte da solo.</p>';

    h += muscleChips();

    const groups = buildGroups();
    const totale = groups.reduce((t, g) => t + g.items.length, 0);
    if (!totale) {
      h += '<p class="empty">Nessun esercizio con questo filtro.</p>';
    } else {
      groups.forEach((g) => {
        if (!g.items.length) return;
        h += '<h2 class="group-title">' + esc(g.title) +
          ' <span class="group-count">' + g.items.length + '</span></h2>';
        h += '<ul class="ex-list">' + g.items.map((ex) => exRow(ex, g.kind)).join('') + '</ul>';
      });
    }

    h += '<button class="btn wide big-search" data-act="pick-exercise" type="button">' +
      icon('search') + ' Cerca un altro esercizio</button>';
    return h;
  }

  function sessionBar() {
    const s = state.session;
    return '<section class="session-bar"><div class="sb-main" data-act="session-details" role="button" tabindex="0">' +
      '<b>' + esc(s.name) + '</b>' +
      '<span class="muted small" id="session-stats">' + sessionStatsLine() + '</span></div>' +
      hrChip() +
      '<button class="btn danger" data-act="end-session" type="button">Termina</button></section>';
  }

  function riepilogoCard(r) {
    const x = state.riepilogo;
    if (!x || x.id !== r.id) return '';
    return '<section class="card riepilogo"><h3>Bel lavoro</h3><div class="stats">' +
      '<div><b>' + fmtDur(x.durata) + '</b><span>durata</span></div>' +
      '<div><b>' + x.serie + '</b><span>serie, ' + x.esercizi + (x.esercizi === 1 ? ' esercizio' : ' esercizi') + '</span></div>' +
      '<div><b>' + num(x.kg) + '</b><span>kg totali</span></div></div>' +
      (x.record.length ? '<p class="rec">' + icon('star', 'sm') + ' Record: ' + esc(x.record.join(', ')) + '</p>' : '') +
      '<button class="btn wide share-btn" data-act="session-share" data-id="' + x.id + '" type="button">' + icon('share', 'sm') + ' Manda al personal</button></section>';
  }

  function resumeBar() {
    const r = state.resumable;
    const quando = fmtTime(r.endedAt);
    return riepilogoCard(r) + '<section class="session-bar resume"><div class="sb-main">' +
      '<b>Allenamento chiuso alle ' + quando + '</b>' +
      '<span class="muted small">' + (r.autoClosed ? 'chiuso da solo per inattivit\u00e0' : 'chiuso da te') +
      ' · lo riprendi da dove eri</span></div>' +
      '<button class="btn primary" data-act="resume-session" data-id="' + r.id + '" type="button">Riprendi</button>' +
      '</section>' +
      (r.hr ? '' : Native.ok()
        ? '<button class="btn wide paste-watch" data-act="hr-fetch" data-id="' + r.id + '" type="button">' +
          icon('heart', 'sm') + ' Prendi il battito dal Watch</button>'
        : '<button class="btn wide paste-watch" data-act="hr-paste" type="button">' +
          icon('heart', 'sm') + ' Incolla il battito dal Watch</button>');
  }

  function sessionStatsLine() {
    const s = state.session;
    if (!s) return '';
    return fmtDur(Date.now() - s.startedAt) + ' · ' +
      state.sets.filter((x) => !x.warmup).length + ' serie · ' + num(volume(state.sets)) + ' kg';
  }

  function hrChip() {
    if (HR.connected()) {
      return '<button class="hr-chip live" data-act="hr-options" type="button" id="hr-live">' +
        '<span class="beating">' + icon('heart', 'sm') + '</span><b class="bpm">' + (HR.bpm() || '--') + '</b></button>';
    }
    const s = state.session;
    if (s && s.hr) {
      return '<button class="hr-chip" data-act="hr-options" type="button">' +
        icon('heart', 'sm') + '<b>' + s.hr.avg + '</b></button>';
    }
    return '<button class="hr-chip empty" data-act="hr-options" type="button" aria-label="Battito cardiaco">' +
      icon('heart', 'sm') + '</button>';
  }

  // Chip per gruppo muscolare: solo quelli in cui hai davvero degli esercizi.
  function muscleChips() {
    const counts = {};
    state.exercises.forEach((e) => { counts[e.muscle] = (counts[e.muscle] || 0) + 1; });
    const keys = Object.keys(counts).sort((a, b) => a.localeCompare(b, 'it'));
    if (keys.length < 2) return '';
    let h = '<div class="chips">';
    h += '<button class="chip' + (state.muscleFilter ? '' : ' on') + '" data-act="filter-muscle" data-muscle="" type="button">Tutti</button>';
    keys.forEach((k) => {
      h += '<button class="chip' + (state.muscleFilter === k ? ' on' : '') +
        '" data-act="filter-muscle" data-muscle="' + esc(k) + '" type="button">' + esc(k) + '</button>';
    });
    return h + '</div>';
  }

  // Tre gruppi: quelli di oggi, quelli della scheda aperta, il resto per ultimo uso.
  function buildGroups() {
    const f = state.muscleFilter;
    const pass = (ex) => !f || ex.muscle === f;

    const oggiIds = [];
    state.sets.forEach((x) => { if (oggiIds.indexOf(x.exerciseId) === -1) oggiIds.push(x.exerciseId); });

    const planIds = [];
    if (state.session && state.session.plan) {
      state.session.plan.forEach((pl) => {
        if (oggiIds.indexOf(pl.exerciseId) === -1 && planIds.indexOf(pl.exerciseId) === -1) planIds.push(pl.exerciseId);
      });
    }

    const usati = state.exercises
      .filter((e) => oggiIds.indexOf(e.id) === -1 && planIds.indexOf(e.id) === -1 && state.lastUsed[e.id])
      .sort((a, b) => state.lastUsed[b.id] - state.lastUsed[a.id]);

    const mai = state.exercises
      .filter((e) => oggiIds.indexOf(e.id) === -1 && planIds.indexOf(e.id) === -1 && !state.lastUsed[e.id])
      .sort((a, b) => a.name.localeCompare(b.name, 'it'));

    const byId = (id) => state.exMap[id];
    return [
      // Quello che hai gia' fatto oggi si vede sempre: il filtro serve a
      // scegliere il prossimo esercizio, non a nascondere quelli fatti.
      { kind: 'oggi', title: 'Fatti oggi', items: oggiIds.map(byId).filter(Boolean) },
      {
        kind: 'plan',
        title: state.session && state.session.routineId ? 'Ancora da fare' : 'In programma',
        items: planIds.map(byId).filter((e) => e && pass(e))
      },
      { kind: 'recenti', title: 'Usati di recente', items: usati.filter(pass) },
      {
        kind: 'mai',
        title: Object.keys(state.lastUsed).length ? 'Mai usati' : 'I tuoi esercizi',
        items: mai.filter(pass)
      }
    ];
  }

  function exRow(ex, kind) {
    const thumb = thumbFor(ex);
    const last = state.lastPerf[ex.id];
    const oggi = state.sets.filter((x) => x.exerciseId === ex.id);
    const best = state.bestPrior[ex.id] || 0;

    let riga;
    if (kind === 'oggi' && oggi.length) riga = describeSets(oggi);
    else if (last) riga = describeSets(last.sets);
    else riga = 'mai registrato';

    let meta = '';
    if (kind === 'oggi' && oggi.length) meta = 'adesso';
    else if (last) meta = fmtDateShort(last.ts);
    if (best > 0) meta += (meta ? ' · ' : '') + 'record ' + num(best) + ' kg';

    return '<li class="ex-row" data-act="open-log" data-id="' + ex.id + '">' +
      (thumb
        ? '<img class="ex-thumb" src="' + esc(thumb) + '" alt="" loading="lazy" decoding="async">'
        : figuraPer(ex.muscle, 'ex-thumb')) +
      '<span class="ex-row-main">' +
        '<span class="ex-name">' + esc(ex.name) + '</span>' +
        '<span class="ex-last">' + esc(riga) + '</span>' +
        (meta ? '<span class="ex-meta">' + esc(meta) + '</span>' : '') +
      '</span>' +
      (oggi.length ? '<span class="ex-badge">' + oggi.filter((x) => !x.warmup).length + '</span>' : '') +
      '<span class="ex-go">' + icon('go') + '</span>' +
      '</li>';
  }

  /* ================= vista: Schede ================= */

  // Prima le schede erano tutte aperte una sotto l'altra, buone solo per
  // modificarle: gli esercizi non si toccavano e "Allenati" stava in fondo,
  // fuori dallo schermo. Adesso si entra in una scheda e ci si allena da li'.
  function viewSchede() {
    const aperta = state.routines.filter((r) => r.id === state.routineOpen)[0];
    if (aperta) return viewScheda(aperta);

    let h = state.session ? sessionBar() : '';
    h += '<button class="btn primary wide" data-act="routine-new" type="button">' + icon('plus') + ' Nuova scheda</button>';
    h += '<button class="btn wide big-search" data-act="piani" type="button">' + icon('flame') + ' Piani pronti</button>';
    if (!state.routines.length) return h + '<p class="empty">Nessuna scheda. Creane una con gli esercizi che ripeti sempre.</p>';

    h += '<ul class="ex-list">';
    state.routines.forEach((r) => {
      const nomi = (r.items || []).map((it) => state.exMap[it.exerciseId]).filter(Boolean).map((e) => e.name);
      h += '<li class="ex-row routine-row" data-act="routine-open" data-id="' + r.id + '">' +
        '<span class="ex-row-main">' +
          '<span class="ex-name">' + esc(r.name) + '</span>' +
          '<span class="ex-last">' + (nomi.length
            ? nomi.length + (nomi.length === 1 ? ' esercizio' : ' esercizi') + ' · ' + esc(nomi.join(', '))
            : 'ancora vuota') + '</span>' +
          (schedaInCorso(r) ? '<span class="ex-meta in-corso">in corso</span>' : '') +
        '</span>' +
        '<span class="ex-go">' + icon('go') + '</span></li>';
    });
    return h + '</ul>';
  }

  // Dentro la scheda: gli esercizi si toccano e si registra subito.
  // Frecce, matita e X stanno dietro a "Modifica".
  function viewScheda(r) {
    const items = (r.items || []).filter((it) => state.exMap[it.exerciseId]);
    const modifica = state.routineEdit === r.id || !items.length;

    let h = state.session ? sessionBar() : '';
    h += '<div class="row between scheda-head">' +
      '<button class="btn" data-act="routine-close" type="button">' + icon('go', 'sm back') + ' Schede</button>' +
      (items.length
        ? '<button class="btn" data-act="routine-edit" data-id="' + r.id + '" type="button">' +
          (modifica ? icon('check', 'sm') + ' Fine modifiche' : icon('pencil', 'sm') + ' Modifica') + '</button>'
        : '') +
      '</div>';
    h += '<h2 class="scheda-title">' + esc(r.name) + '</h2>';
    if (!modifica) h += schedaTesta(items);

    if (modifica) return h + schedaModifica(r);

    const inCorso = schedaInCorso(r);
    const prossimo = prossimoDaFare(r);
    if (inCorso && !prossimo) {
      h += '<p class="hint">Scheda completata. Chiudi l’allenamento con <b>Termina</b>.</p>';
    } else {
      h += '<button class="btn primary huge" data-act="start-routine" data-id="' + r.id + '" type="button">' +
        (inCorso ? 'Continua' : 'Allenati') + '</button>';
      if (state.session && !inCorso) {
        h += '<p class="muted small scheda-nota">Si aggiunge all’allenamento in corso.</p>';
      }
    }
    h += '<ul class="ex-list">' + items.map((it) => schedaRow(r, it)).join('') + '</ul>';
    return h;
  }

  // Quanto manca e quanto dura: 40 secondi a serie piu' il tuo recupero.
  function schedaTesta(items) {
    let serie = 0, fatte = 0, secondi = 0;
    items.forEach((it) => {
      const n = Number(it.sets) || 1;
      secondi += n * (40 + (Number(it.rest) || state.settings.restSeconds));
      serie += n;
      fatte += Math.min(n, state.sets.filter((x) => x.exerciseId === it.exerciseId && !x.warmup).length);
    });
    const min = Math.max(5, Math.round(secondi / 60 / 5) * 5);
    const durata = min < 60 ? min + ' min' : Math.floor(min / 60) + ' h' + (min % 60 ? ' ' + (min % 60) + ' min' : '');
    const pct = serie ? Math.round(fatte / serie * 100) : 0;
    return '<div class="scheda-testa"><div class="cerchio piccolo" style="--p:' + (pct / 100) + '"><b>' + pct + '%</b></div>' +
      '<div><b>' + items.length + (items.length === 1 ? ' esercizio' : ' esercizi') + ' \u00b7 ' + serie + ' serie</b>' +
      '<span class="muted">circa ' + durata + '</span></div></div>';
  }

  function schedaRow(r, it) {
    const ex = state.exMap[it.exerciseId];
    const thumb = thumbFor(ex);
    const oggi = state.sets.filter((x) => x.exerciseId === ex.id);
    const fatte = oggi.filter((x) => !x.warmup).length;
    const obiettivo = Number(it.sets) || 0;
    const fatto = obiettivo ? fatte >= obiettivo : fatte > 0;
    const last = state.lastPerf[ex.id];
    const meta = oggi.length ? 'oggi ' + describeSets(oggi)
      : last ? 'ultima volta ' + describeSets(last.sets) : 'mai registrato';
    return '<li class="ex-row' + (fatto ? ' done' : '') + '" data-act="routine-log" data-id="' + r.id +
      '" data-ex="' + ex.id + '">' +
      (thumb
        ? '<img class="ex-thumb" src="' + esc(thumb) + '" alt="" loading="lazy" decoding="async">'
        : figuraPer(ex.muscle, 'ex-thumb')) +
      '<span class="ex-row-main">' +
        '<span class="ex-name">' + esc(ex.name) + '</span>' +
        '<span class="ex-last">' + esc(it.sets) + ' × ' + esc(it.reps) + '</span>' +
        '<span class="ex-meta">' + esc(meta) + '</span>' +
      '</span>' +
      (fatte ? '<span class="ex-badge">' + (fatto ? icon('check', 'sm') : fatte + (obiettivo ? '/' + obiettivo : '')) + '</span>' : '') +
      '<span class="ex-go">' + icon('go') + '</span></li>';
  }

  const REPS = ['5', '6-8', '8-10', '8-12', '10-12', '12-15', '15-20', 'max'];
  const PAUSE = [30, 45, 60, 90, 120, 150, 180, 240, 300];
  const SECONDI = ['20', '30', '45', '60', '90', '120', '300', '600'];

  function schedaModifica(r) {
    let h = '';
    if (!(r.items || []).length) {
      h += '<p class="muted">Ancora nessun esercizio: aggiungi quelli che fai sempre.</p>';
    } else {
      h += '<ol class="mod-lista">';
      r.items.forEach((it, i) => {
        const ex = state.exMap[it.exerciseId];
        const dati = ' data-id="' + r.id + '" data-i="' + i + '" type="button"';
        const voci = (ex && ex.unit === 'time' ? SECONDI : REPS).slice();
        if (voci.indexOf(String(it.reps)) === -1) voci.unshift(String(it.reps));
        h += '<li><div class="mod-testa"><b>' + (i + 1) + '. ' + esc(ex ? ex.name : 'Esercizio rimosso') + '</b>' +
          '<button class="icon-btn" data-act="item-up"' + dati + ' aria-label="Sposta su"' + (i === 0 ? ' disabled' : '') + '>' + icon('up') + '</button>' +
          '<button class="icon-btn" data-act="item-down"' + dati + ' aria-label="Sposta gi\u00f9"' + (i === r.items.length - 1 ? ' disabled' : '') + '>' + icon('down') + '</button>' +
          '<button class="icon-btn danger" data-act="item-del"' + dati + ' aria-label="Togli">' + icon('close') + '</button></div>' +
          '<div class="mod-riga"><button class="icon-btn" data-act="item-serie" data-d="-1"' + dati + ' aria-label="Una serie in meno">\u2212</button>' +
          '<span><b>' + esc(it.sets) + '</b> serie</span>' +
          '<button class="icon-btn" data-act="item-serie" data-d="1"' + dati + ' aria-label="Una serie in pi\u00f9">+</button>' +
          '<select data-act="item-reps" data-id="' + r.id + '" data-i="' + i + '" aria-label="Ripetizioni">' + voci.map((v) =>
            '<option value="' + esc(v) + '"' + (v === String(it.reps) ? ' selected' : '') + '>' + esc(v) + (ex && ex.unit === 'time' ? ' sec' : v === 'max' ? '' : ' rip') + '</option>').join('') +
          '</select></div>' +
          '<label class="mod-rec">Recupero<select data-act="item-rest" data-id="' + r.id + '" data-i="' + i + '">' +
          [''].concat(PAUSE).map((v) => '<option value="' + v + '"' + (String(it.rest || '') === String(v) ? ' selected' : '') + '>' +
            (v ? mmss(v) : 'solito (' + mmss(state.settings.restSeconds) + ')') + '</option>').join('') + '</select></label></li>';
      });
      h += '</ol>';
    }
    return h + '<button class="btn primary wide" data-act="routine-add-ex" data-id="' + r.id + '" type="button">' + icon('plus', 'sm') + ' Aggiungi esercizi</button>' +
      '<div class="row gap wrap scheda-azioni">' +
      '<button class="btn" data-act="routine-rename" data-id="' + r.id + '" type="button">' + icon('pencil', 'sm') + ' Rinomina</button>' +
      '<button class="btn danger" data-act="routine-del" data-id="' + r.id + '" type="button">' + icon('trash', 'sm') + ' Elimina scheda</button>' +
      '</div>';
  }

  // La scheda fa gia' parte dell'allenamento aperto?
  function schedaInCorso(r) {
    const s = state.session;
    return !!s && (s.routineId === r.id || (s.plan || []).some((p) => p.routineId === r.id));
  }

  // Il primo esercizio della scheda che non hai ancora finito oggi.
  function prossimoDaFare(r) {
    return (r.items || []).filter((it) => {
      if (!state.exMap[it.exerciseId]) return false;
      const fatte = state.sets.filter((x) => x.exerciseId === it.exerciseId && !x.warmup).length;
      const obiettivo = Number(it.sets) || 0;
      return obiettivo ? fatte < obiettivo : fatte === 0;
    })[0] || null;
  }

  /* ================= vista: Manuale ================= */

  const GRUPPI = [
    { id: 'petto', n: 'Petto', m: ['Petto'] },
    { id: 'schiena', n: 'Schiena', m: ['Dorsali', 'Dorso', 'Lombari'] },
    { id: 'spalle', n: 'Spalle', m: ['Spalle'] },
    { id: 'bicipiti', n: 'Bicipiti', m: ['Bicipiti'] },
    { id: 'tricipiti', n: 'Tricipiti', m: ['Tricipiti'] },
    { id: 'addome', n: 'Addome', m: ['Addominali'] },
    { id: 'quadricipiti', n: 'Quadricipiti', m: ['Quadricipiti'] },
    { id: 'femorali', n: 'Femorali', m: ['Femorali'] },
    { id: 'glutei', n: 'Glutei e anche', m: ['Glutei', 'Abduttori', 'Adduttori'] },
    { id: 'polpacci', n: 'Polpacci', m: ['Polpacci'] },
    { id: 'trapezio', n: 'Trapezio e collo', m: ['Trapezio', 'Collo'] },
    { id: 'avambracci', n: 'Avambracci', m: ['Avambracci'] },
    { id: 'cardio', n: 'Cardio', cat: 'Cardio', ico: 'pulse' },
    { id: 'stretching', n: 'Stretching', cat: 'Stretching', ico: 'timer' }
  ];
  const preferiti = () => state.settings.preferiti || [];
  const manVuoto = (x) => Object.assign({ g: '', q: '', eq: '', mu: '', fav: '', max: 40 }, x || {});
  // I primi tre sono quelli che si usano di piu': stanno sempre in vista.
  const ATTREZZI = ['Manubri', 'Bilanciere', 'Corpo libero', 'Macchina', 'Cavi', 'Kettlebell', 'Elastici', 'Palla medica', 'Fitball', 'Foam roller', 'Altro'];
  const attrezzoDi = (it) => (it.eq === 'Bilanciere EZ' ? 'Bilanciere' : it.eq);

  // Un esercizio tuo nella forma del catalogo, cosi' il Manuale lo mostra
  // come gli altri. Quelli creati a mano hanno un id che comincia per "mio:".
  function comeCatalogo(ex) {
    return (ex.catalogId && Catalog.get(ex.catalogId)) || {
      id: 'mio:' + ex.id, n: ex.name, m: [MUSCOLO_DI[ex.muscle] || ex.muscle || 'Altro'], s: [], eq: ex.equipment || 'Altro', lvl: 'creato da te', img: [], ins: [], cat: 'Forza'
    };
  }
  function esercizioDa(id) {
    return /^mio:/.test(id) ? Promise.resolve(state.exMap[id.slice(4)]) : ensureExerciseFromCatalog(id);
  }

  function viewManuale() {
    const M = state.man;
    if (!Catalog.loaded()) {
      Catalog.load().then(() => { if (state.view === 'manuale') manAggiorna(); }).catch((e) => {
        const v = $('#man-list');
        if (v) v.innerHTML = '<p class="empty">Il manuale si scarica la prima volta: serve internet, poi resta salvato.<br>' + esc(e.message) + '</p>';
      });
    }
    const g = GRUPPI.filter((x) => x.id === M.g)[0];
    let h = selTesta();
    if (g || M.fav) {
      h += '<div class="row between scheda-head"><button class="btn" data-act="man-back" type="button">' +
        icon('go', 'sm back') + ' Indietro</button></div><h2 class="scheda-title">' +
        esc(g ? g.n : { pref: 'Preferiti', miei: 'I miei esercizi', tutti: M.eq || 'Tutti' }[M.fav]) + '</h2>';
    }
    h += '<div class="cerca">' + icon('search') + '<input class="search" id="man-q" type="search" aria-label="Cerca un esercizio" placeholder="' +
      (g ? 'Cerca in ' + esc(g.n) : 'petto manubri, flessioni\u2026') + '" autocomplete="off" autocorrect="off" enterkeyhint="search" value="' + esc(M.q) + '"></div>';
    return h + '<div id="man-list">' + manLista() + '</div>' + selBarra();
  }

  function manChips(voci, acceso, act, tutti) {
    return '<div class="chips">' + (tutti ? [''] : []).concat(voci).map((e) => '<button class="chip' + (acceso === e ? ' on' : '') +
      '" data-act="' + act + '" data-v="' + esc(e) + '" type="button">' + esc(e || tutti) + '</button>').join('') + '</div>';
  }

  function manLista() {
    const M = state.man;
    if (!Catalog.loaded()) return '<p class="muted">Carico gli esercizi\u2026</p>';
    const g = GRUPPI.filter((x) => x.id === M.g)[0];
    const q = M.q.trim();
    if (!g && !M.fav && !q) return manTessere();

    // da dove si parte: gruppo, preferiti, i miei, oppure tutto
    let base = null, circa = false;
    if (M.fav === 'pref') base = preferiti().map((id) => (/^mio:/.test(id) ? null : Catalog.get(id))).filter(Boolean);
    else if (M.fav === 'miei') {
      base = state.exercises.slice().sort((a, b) => (state.lastUsed[b.id] || 0) - (state.lastUsed[a.id] || 0) || a.name.localeCompare(b.name, 'it')).map(comeCatalogo);
    } else if (g) base = Catalog.group(g);
    else if (M.fav === 'tutti') base = Catalog.group({ m: GRUPPI.reduce((t, x) => t.concat(x.m || []), []) });

    let items = base;
    if (q) {
      const r = Catalog.find(q, {});
      if (!base) { items = r.items; circa = r.circa; }
      else {
        const dentro = {};
        base.forEach((x) => { dentro[x.id] = 1; });
        items = r.circa ? [] : r.items.filter((x) => dentro[x.id]);
        // quelli creati a mano non stanno nel catalogo: si cercano per nome
        base.filter((x) => /^mio:/.test(x.id) && x.n.toLowerCase().indexOf(q.toLowerCase()) !== -1).forEach((x) => items.push(x));
      }
      // anche un esercizio creato da te si trova cercandolo ovunque
      if (!base) state.exercises.filter((e) => !e.catalogId && e.name.toLowerCase().indexOf(q.toLowerCase()) !== -1).forEach((e) => items.unshift(comeCatalogo(e)));
    }

    const conta = (f) => { const c = {}; items.forEach((x) => { const k = f(x); c[k] = (c[k] || 0) + 1; }); return c; };
    const perAttrezzo = conta(attrezzoDi);
    if (M.eq && !perAttrezzo[M.eq]) perAttrezzo[M.eq] = 0;     // quello acceso resta visibile
    const attrezzi = ATTREZZI.filter((a) => a in perAttrezzo);
    let h = attrezzi.length > 1 ? manChips(attrezzi, M.eq, 'man-eq', 'Tutti') : '';
    if (M.eq) items = items.filter((x) => attrezzoDi(x) === M.eq);
    if (!g) {
      const perMuscolo = conta((x) => x.m[0]);
      const muscoli = Object.keys(perMuscolo).sort((a, b) => perMuscolo[b] - perMuscolo[a]);
      if (muscoli.length > 1 && items.length > 8) h += manChips(muscoli, M.mu, 'man-mu', 'Tutti i muscoli');
      if (M.mu && perMuscolo[M.mu]) items = items.filter((x) => x.m[0] === M.mu);
    }

    if (!items.length) {
      return h + '<p class="empty">' + (M.fav === 'pref' && !q ? 'Ancora nessun preferito: apri un esercizio e tocca la stella.'
        : M.eq ? 'Niente con <b>' + esc(M.eq) + '</b>.' : 'Nessun esercizio per \u201c' + esc(q) + '\u201d.') + '</p>' +
        (M.eq ? '<button class="btn wide" data-act="man-eq" data-v="' + esc(M.eq) + '" type="button">Cerca con tutti gli attrezzi</button>' : '') +
        (q ? '<button class="btn wide" data-act="man-pulisci" type="button">Cancella la ricerca</button>' : '') + creaAMano();
    }
    h += '<p class="muted small man-n">' + (circa ? 'Non c\u2019\u00e8 proprio \u201c' + esc(q) + '\u201d. I pi\u00f9 vicini:'
      : items.length + (items.length === 1 ? ' esercizio' : ' esercizi')) + '</p>';
    const nuovi = state.scelta ? state.scelta.ids : null;
    h += '<ul class="ex-list man">' + items.slice(0, M.max).map((it) => {
      const img = it.img.length ? Catalog.imageUrl(it.img[0]) : '';
      const si = nuovi && nuovi.indexOf(it.id) !== -1;
      return '<li class="ex-row' + (si ? ' scelto' : '') + '" data-act="' + (nuovi ? 'sel-toggle' : 'man-open') + '" data-id="' + esc(it.id) + '">' +
        (img ? '<img class="ex-thumb" src="' + esc(img) + '" alt="" loading="lazy" decoding="async">' : figuraPer(it.m[0], 'ex-thumb')) +
        '<span class="ex-row-main"><span class="ex-name">' + esc(it.n) + '</span>' +
        '<span class="ex-meta">' + esc(it.m[0] + ' \u00b7 ' + it.eq) + '</span></span>' +
        (nuovi ? '<span class="spunta">' + icon(si ? 'check' : 'plus') + '</span>'
          : (preferiti().indexOf(it.id) !== -1 ? '<span class="stella on">' + icon('star', 'sm') + '</span>' : '') +
            '<span class="ex-go">' + icon('go') + '</span>') + '</li>';
    }).join('') + '</ul>';
    if (items.length > M.max) {
      h += '<button class="btn wide" data-act="man-more" type="button">Mostra altri ' + Math.min(40, items.length - M.max) + '</button>';
    }
    return h + (q ? creaAMano() : '');
  }

  function creaAMano() {
    return '<button class="btn wide" data-act="man-crea" type="button">' + icon('plus', 'sm') + ' Non c\u2019\u00e8? Crealo tu</button>';
  }

  // Prima con cosa, poi che muscolo: l'attrezzo resta acceso e i numeri sulle
  // tessere contano solo quelli.
  function manTessere() {
    const eq = state.man.eq;
    let h = '<div class="attrezzi">' + ATTREZZI.slice(0, 3).map((a) => '<button class="attrezzo' + (eq === a ? ' on' : '') +
      '" data-act="man-eq" data-v="' + a + '" type="button">' + icon({ Manubri: 'dumbbell', Bilanciere: 'barbell', 'Corpo libero': 'body' }[a]) + a + '</button>').join('') + '</div>';
    h += manChips(ATTREZZI.slice(3, 7), eq, 'man-eq');
    let tot = 0;
    const tessere = GRUPPI.map((g) => {
      const n = Catalog.group(g).filter((x) => !eq || attrezzoDi(x) === eq).length;
      if (g.m) tot += n;
      return n ? '<button class="tessera" data-act="man-group" data-id="' + g.id + '" type="button">' +
        (g.ico ? '<span class="t-ico">' + icon(g.ico) + '</span>' : Muscles.tile(g.m)) +
        '<b>' + esc(g.n) + '</b><span class="muted small">' + n + (n === 1 ? ' esercizio' : ' esercizi') + '</span></button>' : '';
    }).join('');
    h += '<div class="due"><button class="btn" data-act="man-fav" data-id="miei" type="button">' + icon('dumbbell', 'sm') + ' I miei</button>' +
      '<button class="btn" data-act="man-fav" data-id="pref" type="button">' + icon('star', 'sm') + ' Preferiti</button></div>';
    return h + '<div class="tessere">' + tessere + '</div>' +
      '<button class="btn wide" data-act="man-tutti" type="button">Vedi tutti: ' + tot + (eq ? ' con ' + esc(eq.toLowerCase()) : '') + '</button>';
  }

  /* ---- creare una scheda: stesso Manuale, si tocca per spuntare ---- */

  function nuovaScheda() {
    const usati = {};
    state.routines.forEach((r) => { usati[r.name] = 1; });
    const nomi = ['Petto e tricipiti', 'Schiena e bicipiti', 'Gambe', 'Spalle', 'Braccia', 'Tutto il corpo', 'A casa'].filter((n) => !usati[n]);
    openModal('Nuova scheda', '<label class="field">Come la chiami?<input id="scheda-nome" maxlength="50" autocomplete="off" value="' +
      esc(nomi[0] || 'Scheda ' + (state.routines.length + 1)) + '"></label>' +
      '<div class="nomi">' + nomi.map((n) => '<button class="chip" data-act="nome-rapido" data-v="' + esc(n) + '" type="button">' + esc(n) + '</button>').join('') + '</div>' +
      '<button class="btn primary huge" data-act="scheda-avanti" type="button">Scegli gli esercizi</button>' +
      '<button class="btn wide" data-act="piani" type="button">' + icon('flame', 'sm') + ' Preferisco un piano pronto</button>');
  }

  function iniziaScelta(nome, routineId) {
    state.scelta = { nome: nome || 'Nuova scheda', routineId, ids: [] };
    state.man = manVuoto();
    closeModal();
    state.scrollByView.manuale = 0;
    state.lastView = null;
    go('manuale');
    window.scrollTo(0, 0);
  }

  function selTesta() {
    if (!state.scelta) return '';
    return '<div class="sel-testa"><div><b>' + esc(state.scelta.nome) + '</b><span class="muted small">Tocca gli esercizi da mettere</span></div>' +
      '<button class="btn mini" data-act="sel-annulla" type="button">Annulla</button></div>';
  }
  function selBarra() {
    if (!state.scelta) return '';
    const n = state.scelta.ids.length;
    return '<div class="sel-spazio"></div><button class="btn primary sel-barra" id="sel-barra" data-act="sel-salva" type="button"' + (n ? '' : ' disabled') + '>' +
      (n ? (state.scelta.routineId ? 'Aggiungi ' : 'Salva scheda con ') + n + (n === 1 ? ' esercizio' : ' esercizi') : 'Nessun esercizio scelto') + '</button>';
  }

  function selToggle(id, li) {
    const s = state.scelta;
    if (!s) return;
    const i = s.ids.indexOf(id);
    if (i === -1) s.ids.push(id); else s.ids.splice(i, 1);
    // aggiorno solo la riga: la lista resta dov'e'
    li.classList.toggle('scelto', i === -1);
    li.querySelector('.spunta').innerHTML = icon(i === -1 ? 'check' : 'plus');
    const tmp = document.createElement('div');
    tmp.innerHTML = selBarra();
    $('#sel-barra').replaceWith(tmp.querySelector('#sel-barra'));
  }

  function selSalva() {
    const s = state.scelta;
    if (!s || !s.ids.length) return;
    state.scelta = null;                        // un doppio tocco non salva due volte
    const items = [];
    let coda = Promise.resolve();
    s.ids.forEach((id) => {
      coda = coda.then(() => esercizioDa(id)).then((ex) => {
        items.push({ exerciseId: ex.id, sets: 3, reps: ex.unit === 'time' ? '30' : '8-12', note: '' });
      });
    });
    coda.then(() => (s.routineId ? state.routines.filter((r) => r.id === s.routineId)[0] : DB.createRoutine(s.nome)))
      .then((r) => {
        const gia = (r.items || []).map((x) => x.exerciseId);
        r.items = (r.items || []).concat(items.filter((x) => gia.indexOf(x.exerciseId) === -1));
        return DB.put('routines', r).then(() => loadCore()).then(() => {
          state.routineOpen = r.id;
          memSave();
          state.scrollByView.schede = 0;
          state.view = 'schede';
          state.routineEdit = r.id;             // subito serie e ripetizioni
          render();
          window.scrollTo(0, 0);
          toast(s.routineId ? 'Esercizi aggiunti' : 'Scheda salvata');
        });
      }).catch((e) => { state.scelta = s; toast(e.message, true); render(); });
  }

  function manAggiorna() { const b = $('#man-list'); if (b) b.innerHTML = manLista(); }

  // Scelta della scheda a cui aggiungere un esercizio del Manuale.
  function scegliScheda(catalogId) {
    let h = '<div class="stack">';
    state.routines.forEach((r) => {
      h += '<button class="btn wide" data-act="man-to-routine" data-id="' + r.id + '" data-cat="' + esc(catalogId) + '" type="button">' + esc(r.name) + '</button>';
    });
    if (!state.routines.length) h += '<p class="muted">Non hai ancora schede: creane una dalla sezione Schede.</p>';
    openModal('In quale scheda?', h + '</div>');
  }

  /* ================= piani pronti ================= */

  function pianiModal() {
    const P = state.piano;
    const g = Plans.GOALS.filter((x) => x.id === P.goal)[0];
    const indietro = '<button class="btn" data-act="piani-back" type="button">' + icon('go', 'sm back') + ' Indietro</button>';
    if (!g) {
      openModal('Cosa vuoi allenare?', '<div class="tessere una">' + Plans.GOALS.map((x) =>
        '<button class="tessera larga" data-act="piani-set" data-k="goal" data-v="' + x.id + '" type="button">' +
        Muscles.tile(x.m[0] === x.tile ? x.m : [x.tile]) + '<span><b>' + esc(x.n) + '</b><span class="muted small">' + esc(x.d) + '</span></span></button>').join('') + '</div>');
      return;
    }
    const scelte = (titolo, k, lista) => openModal(titolo, indietro + '<div class="stack">' + lista.map((x) =>
      '<button class="scelta" data-act="piani-set" data-k="' + k + '" data-v="' + x.id + '" type="button"><b>' + esc(x.n) + '</b>' +
      (x.stelle != null ? '<span class="stelle" aria-hidden="true">' + [0, 1, 2].map((i) => icon('star', 'sm' + (i < x.stelle ? ' piena' : ''))).join('') + '</span>' : '') +
      '<span class="muted">' + esc(x.d) + '</span></button>').join('') + '</div>');
    if (!P.place) { scelte('Dove ti alleni?', 'place', Plans.PLACES); return; }
    if (!P.level) { scelte('Quanta esperienza hai?', 'level', Plans.LEVELS); return; }

    openModal(g.n, indietro + '<p class="muted">Carico gli esercizi\u2026</p>');
    Catalog.load().then(() => {
      const giorni = Plans.build(P.goal, P.place, P.level);
      const l = Plans.LEVELS.filter((x) => x.id === P.level)[0];
      let h = indietro + '<p class="lead">' + giorni.length + ' schede, una per allenamento. ' + esc(l.n) + ', ' +
        (P.place === 'casa' ? 'a casa' : 'in palestra') + '.</p>';
      giorni.forEach((d) => {
        h += '<section class="card"><h3>' + esc(d.name.split(' \u00b7 ')[1]) + '</h3><ul class="list compact">' + d.items.map((it) => {
          const c = Catalog.get(it.catalogId);
          return '<li><div><b>' + esc(c.n) + '</b></div><div class="muted">' + it.sets + ' \u00d7 ' + it.reps +
            (Catalog.unitFor(c) === 'time' ? ' sec' : '') + '</div></li>';
        }).join('') + '</ul></section>';
      });
      h += '<p class="muted small">Schema generico: parti leggero, e se hai dolori o problemi di salute fallo vedere prima al medico o al tuo personal. Dopo puoi cambiare tutto con Modifica.</p>' +
        '<button class="btn primary huge" data-act="piani-crea" type="button">Aggiungi alle mie schede</button>';
      openModal(g.n, h);
    }).catch((e) => toast(e.message, true));
  }

  function creaPiano() {
    const P = state.piano;
    const giorni = Plans.build(P.goal, P.place, P.level);
    let coda = Promise.resolve();
    giorni.forEach((d) => {
      const items = [];
      d.items.forEach((it) => {
        coda = coda.then(() => ensureExerciseFromCatalog(it.catalogId))
          .then((ex) => { items.push({ exerciseId: ex.id, sets: it.sets, reps: it.reps, note: '' }); });
      });
      coda = coda.then(() => DB.createRoutine(d.name)).then((r) => { r.items = items; return DB.put('routines', r); });
    });
    return coda.then(() => loadCore()).then(() => {
      state.piano = {};
      closeModal();
      toast(giorni.length + ' schede aggiunte');
      state.routineOpen = null;
      render();
    }).catch((e) => toast(e.message, true));
  }

  /* ================= vista: Storico ================= */

  // Storico e Progressi stanno sotto la stessa voce in basso: il posto
  // liberato e' del Manuale.
  function segStorico() {
    return '<div class="seg seg-vista">' + [['storico', 'Diario'], ['progressi', 'Progressi'], ['salute', 'Salute']].map(([v, l]) =>
      '<button class="' + (state.view === v ? 'on' : '') + '" data-act="go-view" data-view="' + v + '" type="button">' + l + '</button>').join('') + '</div>';
  }

  function viewStorico() { return segStorico() + '<div id="storico-box"><p class="muted">Carico…</p></div>'; }

  function renderStoricoInto() {
    const box = $('#storico-box');
    if (!box) return;
    DB.listSessions().then((rows) => {
      if (!rows.length) { box.innerHTML = '<p class="empty">Nessun allenamento registrato.</p>'; return; }
      Promise.all(rows.map((s) => DB.setsOfSession(s.id).then((sets) => ({ s, sets })))).then((items) => {
        const totVol = items.reduce((t, i) => t + volume(i.sets), 0);
        let h = '<section class="card"><h3>Totali</h3><div class="stats">' +
          '<div><b>' + items.length + '</b><span>allenamenti</span></div>' +
          '<div><b>' + items.reduce((t, i) => t + i.sets.filter((x) => !x.warmup).length, 0) + '</b><span>serie</span></div>' +
          '<div><b>' + num(Math.round(totVol / 100) / 10) + 't</b><span>volume</span></div></div></section>';

        items.forEach(({ s, sets }) => {
          const byEx = {};
          sets.forEach((x) => { (byEx[x.exerciseId] = byEx[x.exerciseId] || []).push(x); });
          h += '<section class="card"><div class="row between"><div><h3>' + esc(s.name) +
            (s.endedAt ? '' : ' <span class="tag">in corso</span>') + '</h3><p class="muted small">' +
            fmtDate(s.startedAt) + ' · ' + fmtDur((s.endedAt || Date.now()) - s.startedAt) + ' · ' +
            sets.filter((x) => !x.warmup).length + ' serie · ' + num(volume(sets)) + ' kg</p></div>' +
            '<button class="icon-btn danger" data-act="session-del" data-id="' + s.id + '" aria-label="Elimina" type="button">' +
            icon('trash') + '</button></div>';

          if (s.hr) {
            h += '<div class="stats"><div><b>' + s.hr.avg + '</b><span>bpm medi</span></div>' +
              '<div><b>' + s.hr.max + '</b><span>bpm max</span></div>' +
              '<div><b>' + (s.hr.min || '—') + '</b><span>bpm min</span></div></div>';
            h += hrGrafico(s, sets);
          } else if (Native.ok() && s.endedAt && sets.length) {
            h += '<button class="btn wide" data-act="hr-fetch" data-id="' + s.id + '" type="button">' +
              icon('heart', 'sm') + ' Prendi il battito dal Watch</button>';
          }

          const ps = s.hr && s.hr.samples ? HR.perSet(s.hr.samples, sets) : {};
          h += '<ul class="list compact">';
          Object.keys(byEx).forEach((exId) => {
            const ex = state.exMap[exId];
            const picchi = picchiEsercizio(ps, byEx[exId]);
            h += '<li><div><b>' + esc(ex ? ex.name : '—') + '</b><div class="muted small">' +
              esc(describeSets(byEx[exId])) + '</div>' +
              (picchi ? '<div class="small hr-sets">\u2665 ' + picchi + '</div>' : '') + '</div></li>';
          });
          h += '</ul>';
          if (s.note) h += '<p class="hint">' + esc(s.note) + '</p>';
          if (sets.length) {
            h += '<button class="btn wide share-btn" data-act="session-share" data-id="' + s.id + '" type="button">' +
              icon('share', 'sm') + ' Condividi su WhatsApp</button>';
          }
          h += '</section>';
        });
        box.innerHTML = h;
      });
    });
  }

  /* ================= vista: Progressi ================= */

  function viewProgressi() {
    if (!state.exercises.length) return segStorico() + '<p class="empty">Nessun esercizio in archivio.</p>';
    const fallback = (state.lastTrainedEx && state.exMap[state.lastTrainedEx])
      ? state.lastTrainedEx
      : state.exercises[0].id;
    const sel = state.progressEx && state.exMap[state.progressEx] ? state.progressEx : fallback;
    state.progressEx = sel;
    let h = segStorico() + '<section class="card"><label class="field">Esercizio<select data-act="progress-ex">';
    state.exercises.forEach((e) => {
      h += '<option value="' + e.id + '"' + (e.id === sel ? ' selected' : '') + '>' + esc(e.name) + '</option>';
    });
    h += '</select></label><div class="seg">' +
      [['top', 'Peso max'], ['e1rm', 'Massimale'], ['volume', 'Volume']].map(([k, lbl]) =>
        '<button class="' + (state.progressMetric === k ? 'on' : '') + '" data-act="progress-metric" data-metric="' + k + '" type="button">' + lbl + '</button>'
      ).join('') + '</div></section><div id="progress-box"><p class="muted">Carico…</p></div>';
    return h;
  }

  function renderProgressInto() {
    const box = $('#progress-box');
    if (!box || !state.progressEx) return;
    const ex = state.exMap[state.progressEx];
    DB.setsOfExercise(state.progressEx).then((rows) => {
      const work = rows.filter((r) => !r.warmup && r.reps > 0);
      if (!work.length) {
        box.innerHTML = '<p class="empty">Nessuna serie registrata per ' + esc(ex ? ex.name : '') + '.</p>';
        return;
      }
      const bySession = {};
      work.forEach((r) => { (bySession[r.sessionId] = bySession[r.sessionId] || []).push(r); });

      const points = Object.keys(bySession).map((sid) => {
        const sets = bySession[sid];
        let y;
        if (state.progressMetric === 'volume') y = volume(sets);
        else if (state.progressMetric === 'e1rm') y = Math.max.apply(null, sets.map((s) => e1rm(s.weight, s.reps)));
        else y = Math.max.apply(null, sets.map((s) => s.weight));
        return { x: sets[sets.length - 1].ts, y: Math.round(y * 10) / 10 };
      }).sort((a, b) => a.x - b.x);

      const prWeight = work.reduce((b, s) => (s.weight > (b ? b.weight : -1) ? s : b), null);
      const pr1rm = work.reduce((b, s) => (e1rm(s.weight, s.reps) > (b ? e1rm(b.weight, b.reps) : -1) ? s : b), null);
      const bestVol = Object.keys(bySession).reduce((best, sid) => {
        const v = volume(bySession[sid]);
        return v > best.v ? { v, ts: bySession[sid][0].ts } : best;
      }, { v: 0, ts: 0 });

      let h = '<section class="card"><h3>Record personali</h3><div class="stats">' +
        '<div><b>' + num(prWeight.weight) + '</b><span>kg max (×' + prWeight.reps + ')</span></div>' +
        '<div><b>' + num(e1rm(pr1rm.weight, pr1rm.reps)) + '</b><span>1RM stimato</span></div>' +
        '<div><b>' + num(bestVol.v) + '</b><span>miglior volume</span></div></div>' +
        '<p class="muted small">Record di peso il ' + fmtDate(prWeight.ts) + ' · massimale stimato da ' +
        num(pr1rm.weight) + '×' + pr1rm.reps + ' con la formula di Epley</p></section>';

      h += '<section class="card"><h3>' +
        (state.progressMetric === 'volume' ? 'Volume per sessione' :
          state.progressMetric === 'e1rm' ? 'Massimale stimato' : 'Peso massimo per sessione') + '</h3>' +
        Chart.line(points, { format: (v) => num(v) + ' kg' }) + '</section>';

      const recent = Object.keys(bySession).map((sid) => bySession[sid])
        .sort((a, b) => b[0].ts - a[0].ts).slice(0, 10);
      h += '<section class="card"><h3>Ultime sessioni</h3><ul class="list compact">';
      recent.forEach((sets) => {
        h += '<li><div><b>' + fmtDate(sets[0].ts) + '</b><div class="muted small">' + esc(describeSets(sets)) +
          '</div></div><div class="muted small">' + num(volume(sets)) + ' kg</div></li>';
      });
      box.innerHTML = h + '</ul></section>';
    });
  }

  /* ================= vista: Salute ================= */

  // Dentro l'app per iPhone i dati arrivano da Salute di Apple ogni volta che
  // apri la pagina: si guardano e basta, non si salvano e non finiscono nel
  // backup. Peso, vita e altezza scritti a mano invece restano nell'app.
  // [chiave, nome, unita', decimali, somma del giorno?]
  const SALUTE = [
    ['Cuore', [
      ['riposo', 'Battito a riposo', 'bpm', 0], ['hrv', 'Variabilit\u00e0 cardiaca', 'ms', 0],
      ['vo2', 'VO\u2082 max', 'ml/kg/min', 1], ['recupero', 'Recupero dopo 1 minuto', 'bpm', 0]]],
    ['Corpo', [
      ['peso', 'Peso', 'kg', 1], ['grasso', 'Massa grassa', '%', 1], ['magra', 'Massa magra', 'kg', 1], ['vita', 'Vita', 'cm', 0]]],
    ['Attivit\u00e0', [
      ['passi', 'Passi', 'al giorno', 0, true], ['kcal', 'Calorie attive', 'kcal', 0, true],
      ['esercizio', 'Minuti di esercizio', 'min', 0, true], ['distanza', 'Cammino e corsa', 'km', 1, true]]],
    ['Sonno e respiro', [
      ['sonno', 'Sonno', 'ore', 1, true], ['ossigeno', 'Ossigeno nel sangue', '%', 0], ['respiro', 'Respiri a riposo', 'al minuto', 1]]]
  ];
  let saluteDati = null, saluteQuando = 0;

  function viewSalute() {
    return segStorico() + misureCard() + '<div id="salute-box">' + saluteHtml() + '</div>';
  }

  function misureCard() {
    const M = state.settings.misure || [];
    const u = M[M.length - 1] || {};
    const alt = state.settings.altezza || '';
    const campo = (n, l, v, ph) => '<label class="field">' + l + '<input name="' + n + '" type="number" inputmode="decimal" step="0.1" min="0" max="300" value="' +
      esc(v || '') + '" placeholder="' + ph + '"></label>';
    return '<section class="card"><h3>Le tue misure</h3><form id="misure-form"><div class="misure">' +
      campo('peso', 'Peso, kg', u.peso, 'kg') + campo('vita', 'Vita, cm', u.vita, 'cm') +
      campo('altezza', 'Altezza, cm', alt, 'cm') + campo('eta', 'Et\u00e0', state.settings.age, 'anni') + '</div>' +
      '<button class="btn primary wide" data-act="misure-salva" type="button">Salva le misure di oggi</button></form>' +
      (u.ts ? '<p class="muted small">Ultime misure: ' + fmtDate(u.ts) + '</p>' : '') + '</section>';
  }

  function salvaMisure() {
    const f = $('#misure-form');
    const v = (n) => { const x = parseFloat(String(f[n].value).replace(',', '.')); return x > 0 ? Math.round(x * 10) / 10 : null; };
    const peso = v('peso'), vita = v('vita');
    if (!peso && !vita && !v('altezza') && !v('eta')) { toast('Scrivi almeno una misura', true); return; }
    const oggi = new Date().toDateString();
    const lista = (state.settings.misure || []).filter((m) => new Date(m.ts).toDateString() !== oggi);
    if (peso || vita) lista.push({ ts: Date.now(), peso, vita });
    DB.saveSettings({ misure: lista, altezza: v('altezza'), age: v('eta') }).then((s) => { state.settings = s; toast('Misure salvate'); render(); });
  }

  // Le serie di Salute; per peso e vita, dove Salute non ha niente, quelle a mano.
  function serieSalute(k) {
    const s = (saluteDati && saluteDati.serie && saluteDati.serie[k]) || [];
    if (s.length || (k !== 'peso' && k !== 'vita')) return s;
    return (state.settings.misure || []).filter((m) => m[k]).map((m) => [m.ts, m[k]]);
  }

  function saluteHtml() {
    let h = '';
    SALUTE.forEach(([titolo, voci]) => {
      const pronte = voci.map((v) => ({ v, s: serieSalute(v[0]) })).filter((x) => x.s.length);
      if (!pronte.length) return;
      h += '<h2 class="group-title">' + titolo + '</h2><div class="salute-griglia">';
      pronte.forEach(({ v: [k, nome, unita, dec, somma], s }) => {
        const fmt = (n) => n.toLocaleString('it-IT', { maximumFractionDigits: dec, minimumFractionDigits: dec });
        const ultimo = s[s.length - 1];
        // la giornata in corso non e' finita: falserebbe la media
        const interi = somma && s.length > 1 && new Date(ultimo[0]).toDateString() === new Date().toDateString() ? s.slice(0, -1) : s;
        const media = interi.reduce((t, p) => t + p[1], 0) / interi.length;
        h += '<section class="card salute"><span class="muted">' + nome + '</span>' +
          '<div class="s-val"><b>' + fmt(ultimo[1]) + '</b> <span>' + unita + '</span></div>' +
          '<span class="muted small">' + fmtDateShort(ultimo[0]) + (s.length > 1 ? ' \u00b7 media ' + fmt(media) : '') + '</span>' +
          (s.length > 2 ? Chart.line(s.map((p) => ({ x: p[0], y: Math.round(p[1] * 10) / 10 })), { h: 120, format: fmt, label: nome }) : '') + '</section>';
      });
      h += '</div>';
    });
    if (!Native.ok()) {
      return h + '<p class="hint">Battito a riposo, sonno, passi e gli altri dati di Salute si vedono solo nell\u2019app per iPhone. Qui puoi segnare le tue misure a mano.</p>';
    }
    if (saluteDati && saluteDati.vecchia) {
      return h + '<p class="hint">Per leggere i dati di Salute aggiorna Palestra da TestFlight (versione 1.3).</p>';
    }
    if (!saluteDati) return h + '<p class="muted">Leggo i dati da Salute\u2026</p>';
    return (h || '<p class="empty">Nessun dato. Controlla in Impostazioni \u203a App \u203a Salute \u203a Accesso ai dati \u203a Palestra che sia tutto attivo.</p>') +
      '<button class="btn wide" data-act="salute-aggiorna" type="button">Aggiorna da Salute</button>' +
      '<p class="muted small">Attivit\u00e0, cuore e sonno: ultimi 30 giorni. Corpo: ultimo anno. I dati restano sul telefono e non entrano nel backup. ' +
      'Sono informazioni, non una diagnosi: se un valore ti preoccupa parlane col medico.</p>';
  }

  function caricaSalute(forza) {
    if (!Native.ok()) return;
    if (!forza && saluteDati && Date.now() - saluteQuando < 300000) return;
    const mostra = () => { const b = $('#salute-box'); if (b) b.innerHTML = saluteHtml(); };
    // tempo lungo: la prima volta iOS chiede i permessi
    Native.request('healthSummary', {}, 120000).then((r) => {
      saluteDati = !r ? { serie: {} } : r.error ? { vecchia: true } : r;
      saluteQuando = Date.now();
      mostra();
      // eta' da Salute, se non l'hai scritta: serve per zone e barra del battito
      if (r && r.eta && !state.settings.age) DB.saveSettings({ age: r.eta }).then((s) => { state.settings = s; });
    });
  }

  /* ================= vista: Altro ================= */

  function viewImpostazioni() {
    const s = state.settings;
    const modo = s.soundMode || (s.sound === false ? 'off' : 'mix');
    let h = '<section class="card"><h3>' + icon('timer') + ' Recupero</h3>' +
      '<label class="field">Secondi di recupero predefiniti' +
      '<input type="number" min="10" max="600" step="5" value="' + s.restSeconds + '" data-act="set-rest"></label>' +
      '<label class="chk big"><input type="checkbox" data-act="set-autorest"' + (s.autoRest ? ' checked' : '') + '> Parte da solo quando registro una serie</label>' +
      '<label class="field">Suono a fine recupero<select data-act="set-soundmode">' +
      '<option value="mix"' + (modo === 'mix' ? ' selected' : '') + '>Normale: suona sopra la musica, tace col silenzioso</option>' +
      '<option value="silent"' + (modo === 'silent' ? ' selected' : '') + '>Anche col silenzioso: pu\u00f2 mettere in pausa la musica</option>' +
      '<option value="off"' + (modo === 'off' ? ' selected' : '') + '>Spento</option>' +
      '</select></label>';
    if (Rest.canVibrate()) {
      h += '<label class="chk big"><input type="checkbox" data-act="set-vibrate"' + (s.vibrate ? ' checked' : '') + '> Vibrazione a fine recupero</label>';
    } else {
      h += '<p class="note-ios"><b>Vibrazione: non disponibile su questo telefono.</b> Su iPhone Apple non la permette alle app web, in nessuna versione. ' +
        'Al suo posto, a fine recupero lo schermo lampeggia di verde.</p>';
    }
    h += '<p class="note-ios">Il segnale arriva solo se l\u2019app \u00e8 aperta e lo schermo acceso: col telefono bloccato in tasca il browser si ferma. ' +
      'Per questo l\u2019app tiene acceso lo schermo (si regola qui sotto, in Schermo).</p>' +
      '<button class="btn" data-act="test-sound" type="button">' + icon('timer', 'sm') + ' Prova suono e segnale</button>' +
      '<div id="test-out"></div></section>';

    const sveglio = s.screenAwake || 'sempre';
    h += '<section class="card"><h3>Schermo</h3>' +
      '<label class="field">Tieni acceso lo schermo<select data-act="set-awake">' +
      [['sempre', 'Sempre, finch\u00e9 l\u2019app \u00e8 aperta'], ['allenamento', 'Solo durante l\u2019allenamento'], ['mai', 'Mai']].map((o) =>
        '<option value="' + o[0] + '"' + (sveglio === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') +
      '</select></label>' +
      '<p class="muted small">Adesso: <b id="awake-stato">' + esc(Awake.stato()) + '</b>. ' +
      'Lo schermo acceso consuma batteria: quando hai finito chiudi l\u2019app o blocca il telefono col tasto laterale.</p></section>';

    h += '<section class="card"><h3>Testo</h3>' +
      '<label class="field">Misura del testo<select data-act="set-textsize">' +
      [['normale', 'Normale'], ['grande', 'Grande'], ['molto', 'Molto grande']].map((o) =>
        '<option value="' + o[0] + '"' + ((s.textSize || 'grande') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') +
      '</select></label></section>';

    h += '<section class="card"><h3>' + icon('dumbbell') + ' Registrazione</h3>' +
      '<label class="field">Di quanto salgono i pulsanti + e \u2212' +
      '<select data-act="set-step">' +
      [1, 1.25, 2.5, 5].map((v) => '<option value="' + v + '"' + (Number(s.weightStep) === v ? ' selected' : '') +
        '>' + num(v) + ' kg</option>').join('') + '</select></label>' +
      '<label class="field">Chiudi l\u2019allenamento dopo tanti minuti senza registrare niente' +
      '<select data-act="set-autoclose">' +
      [15, 30, 60, 120, 240].map((v) => '<option value="' + v + '"' + (Number(s.autoCloseMinutes) === v ? ' selected' : '') +
        '>' + v + ' minuti' + (v === 15 ? ' (corto: un recupero lungo pu\u00f2 bastare a chiuderlo)' : '') + '</option>').join('') +
      '</select></label>' +
      '<p class="muted small">Prima della prima serie aspetta fino a 2 ore, per lasciarti il tempo di cambiarti e scaldarti. ' +
      'Se si chiude mentre ti stai ancora allenando, il tasto Riprendi in cima al pannello lo riapre dov\u2019era.</p>' +
      '</section>';

    h += '<section class="card"><h3>' + icon('pulse') + ' Battito cardiaco</h3>' +
      '<p class="muted">A fine allenamento sull\u2019Apple Watch un\u2019automazione copia i battiti: li incolli qui e si agganciano da soli all\u2019allenamento giusto, confrontando gli orari.</p>' +
      '<label class="field">La tua eta (serve per le zone)<input type="number" min="12" max="99" value="' +
      (s.age || '') + '" placeholder="es. 38" data-act="set-age"></label>' +
      '<div class="row gap wrap"><button class="btn primary" data-act="hr-paste" type="button">' + icon('heart', 'sm') + ' Incolla dal Watch</button>' +
      '<button class="btn" data-act="hr-import" type="button">' + icon('upload', 'sm') + ' Da file</button>' +
      '<button class="btn" data-act="hr-help" type="button">Come si prepara</button></div>' +
      '<input type="file" id="hr-file" accept=".json,.csv,.txt,application/json,text/csv,text/plain" hidden></section>';

    const ultimo = s.lastBackupAt
      ? 'Ultimo backup: ' + fmtDate(s.lastBackupAt) + ' (' + giorniFa(s.lastBackupAt) + ')'
      : 'Nessun backup fatto finora.';
    h += '<section class="card"><h3>' + icon('download') + ' Backup</h3>' +
      '<p class="muted">I dati stanno solo su questo telefono. Il file di backup \u00e8 la tua unica copia.</p>' +
      '<p class="note-ios"><b>Su iPhone:</b> premi Esporta, si apre il menu Condividi. Scorri le azioni e scegli ' +
      '<b>\u201cSalva su File\u201d</b>, poi <b>iCloud Drive</b>. Non scegliere le app nella fila in alto (AnyDesk, WhatsApp\u2026): ' +
      'quelle aprono il file, non lo salvano.</p>' +
      '<p class="muted small">' + esc(ultimo) + '</p>' +
      '<div class="row gap wrap"><button class="btn primary" data-act="export" type="button">Esporta backup</button>' +
      '<button class="btn" data-act="import" type="button">Importa backup</button></div>' +
      '<input type="file" id="import-file" accept="application/json,.json" hidden></section>';

    h += '<section class="card"><h3>Esercizi (' + state.exercises.length + ')</h3>' +
      '<div class="row gap wrap"><button class="btn" data-act="exercise-new" type="button">' + icon('plus', 'sm') + ' Nuovo</button>' +
      '<button class="btn" data-act="browse-catalog" type="button">' + icon('search', 'sm') + ' Catalogo con foto</button></div>' +
      '<ul class="list compact">';
    state.exercises.forEach((e) => {
      h += '<li><div style="flex:1;min-width:0"><b>' + esc(e.name) + '</b><div class="muted small">' +
        esc([e.muscle, e.equipment].filter(Boolean).join(' · ')) + '</div></div>' +
        '<button class="icon-btn" data-act="exercise-archive" data-id="' + e.id + '" aria-label="Archivia" type="button">' +
        icon('close') + '</button></li>';
    });
    h += '</ul></section>';

    h += '<section class="card"><h3>Zona pericolosa</h3>' +
      '<button class="btn danger wide" data-act="wipe" type="button">Cancella tutti i dati</button></section>';

    h += '<p class="muted small center">Palestra \u00b7 versione ' + esc(window.APP_VERSION || '?') +
      ' \u00b7 funziona offline \u00b7 foto esercizi da free-exercise-db (dominio pubblico)</p>';
    return h;
  }

  /* ================= render ================= */

  const TITLES = { oggi: 'Oggi', schede: 'Schede', manuale: 'Manuale', storico: 'Storico', progressi: 'Progressi', salute: 'Salute', impostazioni: 'Altro' };

  function render() {
    $('#view-title').textContent = TITLES[state.view] || '';
    $$('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.view === (state.view === 'progressi' || state.view === 'salute' ? 'storico' : state.view)));
    const view = $('#view');
    if (state.view === 'oggi') view.innerHTML = viewOggi();
    else if (state.view === 'schede') view.innerHTML = viewSchede();
    else if (state.view === 'manuale') view.innerHTML = viewManuale();
    else if (state.view === 'storico') { view.innerHTML = viewStorico(); renderStoricoInto(); }
    else if (state.view === 'salute') { view.innerHTML = viewSalute(); caricaSalute(false); }
    else if (state.view === 'progressi') { view.innerHTML = viewProgressi(); renderProgressInto(); }
    // Il backup si rifa' a ogni apertura di Altro: una copia preparata prima
    // resterebbe ferma e lascerebbe fuori le serie registrate nel frattempo.
    else if (state.view === 'impostazioni') { view.innerHTML = viewImpostazioni(); preparaBackup(); }
    // Si torna in cima solo cambiando sezione, e tornando a una sezione si
    // ritrova il punto dove la si era lasciata. Prima ogni serie registrata
    // riportava la lista in cima, dietro al pannello.
    if (state.lastView !== state.view) {
      window.scrollTo(0, state.scrollByView[state.view] || 0);
      state.lastView = state.view;
    }
    avvisaPiano();
  }

  // Qual e' l'ultimo esercizio che hai toccato: serve per aprire Progressi
  // su qualcosa di sensato invece che sul primo in ordine alfabetico.
  function loadLastTrained() {
    return DB.listSessions().then((rows) => {
      if (!rows.length) return null;
      return DB.setsOfSession(rows[0].id).then((sets) => {
        state.lastTrainedEx = sets.length ? sets[sets.length - 1].exerciseId : null;
      });
    });
  }

  const refresh = () => loadCore().then(loadSession).then(loadLastTrained).then(render);

  // Nell'app per iPhone: quando si apre un allenamento parte anche sul
  // Watch, quando si chiude si chiude anche li'. Si avvisa solo quando
  // cambia qualcosa; all'apertura dell'app si chiedono i battiti gia'
  // arrivati (la pagina li perde se si ricarica).
  // Battito massimo per l'eta', il fondo rosso della barra sul Watch.
  function hrMassimo() {
    const eta = state.settings && state.settings.age;
    return eta ? 220 - eta : 190;
  }
  let watchSessione = null;
  function avvisaWatch(session) {
    if (!Native.ok()) return;
    const id = session ? session.id : null;
    if (id === watchSessione) return;
    if (id) {
      Native.send({ type: 'start', id, startedAt: session.startedAt, name: session.name || 'Allenamento', hrMax: hrMassimo() });
      Native.send({ type: 'sync', from: session.startedAt });
    } else {
      Native.send({ type: 'end' });
    }
    watchSessione = id;
  }

  // Le prossime serie di un esercizio, da qui alla fine: la prima e' quella
  // che stai preparando nel pannello, le altre seguono la piramide.
  function proposte(ex, inPiano) {
    const n = state.sets.filter((x) => x.exerciseId === ex.id && !x.warmup).length;
    const last = state.lastPerf[ex.id];
    const prima = last ? last.sets.filter((x) => !x.warmup) : [];
    const p = inPiano || pianoOggi().filter((x) => x.exerciseId === ex.id)[0];
    const d = state.logExId === ex.id && state.logDraft && !state.logDraft.warmup ? state.logDraft : bozza(ex, inPiano);
    const out = [[d.weight, d.reps]];
    const scarto = prima[n] ? d.weight - prima[n].weight : 0;
    for (let i = n + 1; i < (p ? Number(p.sets) || 1 : 0); i++) {
      out.push(prima[i] ? [Math.max(0, prima[i].weight + scarto), prima[i].reps] : out[out.length - 1].slice());
    }
    return out;
  }

  // Il programma di oggi per il Watch: da li' si registrano le serie anche
  // col telefono in tasca. Si manda solo quando cambia.
  function pianoPerWatch() {
    const s = state.session;
    if (!s) return '';
    const piano = pianoOggi();
    const ids = piano.map((x) => x.exerciseId);
    state.sets.map((x) => x.exerciseId).concat(state.logExId || []).forEach((id) => {
      if (ids.indexOf(id) === -1 && state.exMap[id]) ids.push(id);
    });
    if (!ids.length) return '';
    const ex = ids.map((id) => {
      const e = state.exMap[id];
      const p = piano.filter((x) => x.exerciseId === id)[0];
      return {
        id, name: e.name, unit: e.unit || 'kg', sets: p ? Number(p.sets) || 1 : 0,
        done: state.sets.filter((x) => x.exerciseId === id && !x.warmup).length,
        rest: state.settings.autoRest ? recuperoDi(id) : 0,
        sw: stepFor(e, 'weight'), sr: stepFor(e, 'reps'), next: proposte(e)
      };
    });
    const aperto = (e) => e && (!e.sets || e.done < e.sets);
    const ultima = state.sets.length ? state.sets[state.sets.length - 1].exerciseId : null;
    const diUltima = ex.filter((e) => e.id === ultima)[0];
    const dopo = ultima ? dopoQuesto(ultima) : null;
    const cur = state.logExId || (aperto(diUltima) ? ultima : dopo ? dopo.exerciseId : (ex.filter(aperto)[0] || ex[ex.length - 1]).id);
    return JSON.stringify({ session: s.id, cur, ids: state.sets.map((x) => x.id).filter((x) => /^polso-/.test(x)), ex });
  }
  // Le schede, pronte per partire dal Watch senza toccare il telefono.
  function schedePerWatch() {
    return JSON.stringify(state.routines.map((r) => {
      const visti = {};
      return {
        id: r.id, name: r.name,
        ex: (r.items || []).filter((i) => {
          if (!state.exMap[i.exerciseId] || visti[i.exerciseId]) return false;
          visti[i.exerciseId] = true;
          return true;
        }).map((i) => {
          const e = state.exMap[i.exerciseId];
          return {
            id: e.id, name: e.name, unit: e.unit || 'kg', sets: Number(i.sets) || 1, done: 0,
            rest: state.settings.autoRest ? Number(i.rest) || state.settings.restSeconds : 0,
            sw: stepFor(e, 'weight'), sr: stepFor(e, 'reps'), next: proposte(e, i)
          };
        })
      };
    }).filter((r) => r.ex.length));
  }
  let pianoMandato = null, pianoTimer = null, schedeMandate = null;
  function avvisaPiano() {
    if (!Native.ok()) return;
    clearTimeout(pianoTimer);
    pianoTimer = setTimeout(() => {
      // Durante l'allenamento le proposte cambiano a ogni serie: le schede
      // si rimandano quando e' finito.
      if (!state.session) {
        const schede = schedePerWatch();
        if (schede !== schedeMandate) { schedeMandate = schede; Native.send({ type: 'routines', routines: schede }); }
      }
      const testo = pianoPerWatch();
      if (testo === pianoMandato) return;
      pianoMandato = testo;
      Native.send({ type: 'plan', plan: testo });
    }, 150);
  }

  // ---- serie registrate dal polso ----
  // Il telefono spesso e' bloccato: le tiene in coda l'app, la pagina le
  // ritira appena puo' e conferma solo dopo averle scritte. L'id della serie
  // lo decide il Watch, cosi' una consegna doppia non fa una serie doppia.
  let codaPolso = Promise.resolve();
  function daPolso(avvio) {
    if (!Native.ok()) return Promise.resolve();
    codaPolso = codaPolso
      .then(() => Native.request('wrist', {}, avvio ? 800 : 5000))
      .then((r) => (r && r.sets && r.sets.length ? salvaPolso(r.sets, avvio) : null))
      .catch(() => { /* restano in coda, si riprova */ });
    return codaPolso;
  }

  function salvaPolso(lista, avvio) {
    const nuove = [];
    let fine = null;
    const limite = ((state.settings && state.settings.autoCloseMinutes) || 15) * 60000;
    // Scheda scelta sul Watch: l'allenamento nasce qui, con l'id e l'ora del
    // polso. Se ne era rimasto aperto un altro, si chiude alla sua ultima serie.
    const avvia = (x) => Promise.all([DB.get('sessions', x.session), DB.activeSession(), DB.listRoutines()]).then((v) => {
      if (v[0]) return null;
      const r = v[2].filter((y) => y.id === x.routine)[0];
      const nuova = {
        id: x.session, date: new Date(x.t).toISOString().slice(0, 10), name: x.name || 'Allenamento',
        routineId: r ? r.id : null, startedAt: x.t, endedAt: null, note: '',
        plan: r ? (r.items || []).map((i) => ({ exerciseId: i.exerciseId, sets: i.sets, reps: i.reps, rest: i.rest || null, routineId: r.id })) : []
      };
      const prima = v[1] ? DB.setsOfSession(v[1].id).then((sets) => {
        v[1].endedAt = fine && fine.session === v[1].id ? Math.max(v[1].startedAt, fine.t) : lastActivity(v[1], sets);
        return DB.put('sessions', v[1]);
      }) : Promise.resolve();
      return prima.then(() => DB.put('sessions', nuova)).then(() => { HR.resetLive(); });
    });
    const una = (x) => x.start ? avvia(x) : DB.get('sessions', x.session).then((s) => {
      if (!s) return null;                               // allenamento cancellato
      if (x.end) {
        if (s.endedAt) return null;
        fine = x;
        if (!avvio) return null;
        s.endedAt = Math.max(s.startedAt, x.t);
        return DB.put('sessions', s);
      }
      return Promise.all([DB.get('sets', x.id), DB.get('exercises', x.ex), DB.activeSession()]).then((v) => {
        if (v[0] || !v[1] || !(x.r > 0)) return null;
        nuove.push(x);
        return DB.put('sets', {
          id: x.id, sessionId: s.id, exerciseId: x.ex, weight: Number(x.w) || 0, reps: Math.round(x.r),
          rpe: null, warmup: false, note: '', ts: x.t
        }).then(() => {
          if (!s.endedAt || x.t <= s.endedAt) return null;
          // Si era chiuso da solo mentre tu stavi ancora lavorando.
          if (s.autoClosed && !v[2] && Date.now() - x.t < limite) { s.endedAt = null; s.autoClosed = false; }
          else s.endedAt = x.t;
          return DB.put('sessions', s);
        });
      });
    });
    return lista.slice().sort((a, b) => a.t - b.t)
      .reduce((c, x) => c.then(() => una(x)), Promise.resolve())
      .then(() => { Native.send({ type: 'wristAck', ids: lista.map((x) => x.id) }); })
      .then(() => {
        if (avvio) return null;                          // ora si carica tutto
        return refresh().then(() => {
          if (fine && state.session && state.session.id === fine.session) return chiudiAllenamento(fine.t);
          const ultima = nuove[nuove.length - 1];
          if (!ultima || !state.session || state.session.id !== ultima.session) return null;
          nuove.forEach((x) => { state.lastUsed[x.ex] = x.t; });
          if (state.settings.autoRest) Rest.setUntil(ultima.t + recuperoDi(ultima.ex) * 1000);
          if (state.logExId && state.logExId !== ultima.ex) openLog(ultima.ex);
          else if (state.logExId) { state.logDraft = bozza(state.exMap[ultima.ex]); renderLog(); }
          toast(nuove.length === 1 ? 'Serie registrata dal Watch' : nuove.length + ' serie registrate dal Watch');
          return null;
        });
      });
  }
  Native.onWrist(() => daPolso(false));

  function chiudiAllenamento(quando) {
    const sess = state.session;
    if (!sess) return Promise.resolve();
    // Il riepilogo si calcola prima di chiudere: dopo, i record di oggi
    // diventano "i record di prima".
    const lavoro = state.sets.filter((x) => !x.warmup);
    const record = [];
    lavoro.forEach((x) => {
      const best = state.bestPrior[x.exerciseId] || 0;
      const nome = state.exMap[x.exerciseId] ? state.exMap[x.exerciseId].name : '';
      if (best > 0 && nome && e1rm(x.weight, x.reps) > best && record.indexOf(nome) === -1) record.push(nome);
    });
    state.riepilogo = lavoro.length ? {
      id: sess.id, durata: Math.max(0, (quando || Date.now()) - sess.startedAt), serie: lavoro.length, kg: volume(state.sets),
      esercizi: lavoro.map((x) => x.exerciseId).filter((x, i, a) => a.indexOf(x) === i).length, record
    } : null;
    return saveLiveHrToSession(sess)
      .then(() => DB.endSession(sess.id))
      .then((s) => {
        // chiuso dal polso col telefono bloccato: vale l'ora del polso
        if (!s || !quando) return null;
        s.endedAt = Math.max(s.startedAt, quando);
        return DB.put('sessions', s);
      })
      .then(() => {
        Rest.stop(); HR.resetLive();
        if (state.logExId) { state.logExId = null; closeModal(); }
        toast('Allenamento salvato');
        state.view = 'oggi';
        state.scrollByView.oggi = 0;
        state.lastView = null;
        return refresh();
      });
  }
  // Chiuso dal polso: niente domanda, l'ha gia' fatta il Watch.
  Native.onEnd(() => {
    if (!state.session) return;
    if (state.logExId) { state.logExId = null; closeModal(); }
    chiudiAllenamento();
  });

  // Apre una sessione al volo quando registri la prima serie senza averne una.
  function ensureSession() {
    if (state.session) return Promise.resolve(state.session);
    return DB.startSession({ name: 'Allenamento' }).then((s) => {
      state.session = s;
      state.sets = [];
      Awake.aggiorna();
      avvisaWatch(s);
      return s;
    });
  }
  // Entra in una scheda (o torna all'elenco con null).
  function apriScheda(id) {
    state.routineOpen = id;
    state.routineEdit = null;
    memSave();
    render();
    window.scrollTo(0, 0);
  }

  const go = (view) => {
    state.scrollByView[state.view] = window.scrollY;
    state.view = view;
    render();
  };

  /* ================= pannello di registrazione ================= */

  function stepFor(ex, field) {
    if (field === 'reps') return (ex && ex.unit === 'time') ? 5 : 1;
    if (ex && ex.unit === 'bw') return 1;
    return Number(state.settings.weightStep) || 2.5;
  }

  // Il recupero scritto nella scheda per questo esercizio, altrimenti il solito.
  function recuperoDi(exId) {
    const p = pianoOggi().filter((x) => x.exerciseId === exId)[0];
    return (p && Number(p.rest)) || state.settings.restSeconds;
  }

  // Cosa proporre per la prossima serie: quella corrispondente dell'ultima
  // volta. Con una piramide 110-130-150-160 la prima serie propone 110, non
  // 160. Se oggi stai usando piu' (o meno) peso, la differenza si mantiene.
  function bozza(ex, inPiano) {
    const lavoro = (l) => l.filter((x) => !x.warmup);
    const oggi = lavoro(state.sets.filter((x) => x.exerciseId === ex.id));
    const last = state.lastPerf[ex.id];
    const prima = last ? lavoro(last.sets) : [];
    const n = oggi.length;
    const fine = oggi[n - 1];
    const piano = inPiano || pianoOggi().filter((x) => x.exerciseId === ex.id)[0];
    const obiettivo = piano ? parseInt(piano.reps, 10) : 0;
    let peso = 0, reps = obiettivo || (ex.unit === 'time' ? 30 : 8);
    if (prima[n]) {
      const scarto = n && prima[n - 1] ? fine.weight - prima[n - 1].weight : 0;
      peso = Math.max(0, prima[n].weight + scarto);
      reps = prima[n].reps;
    } else if (fine) { peso = fine.weight; reps = fine.reps; }
    else if (last && last.sets.length) { peso = last.sets[0].weight; reps = last.sets[0].reps; }
    return { weight: peso, reps, rpe: null, warmup: false };
  }

  // L'ultima volta hai fatto tutte le serie al massimo delle ripetizioni della
  // scheda: e' il momento di salire. E' un suggerimento, il peso lo metti tu.
  function consiglioCarico(ex, today) {
    const piano = pianoOggi().filter((x) => x.exerciseId === ex.id)[0];
    const last = state.lastPerf[ex.id];
    if (!piano || !last || today.length || ex.unit !== 'kg') return '';
    const max = Number((String(piano.reps).match(/(\d+)\s*$/) || [])[1]);
    const fatte = last.sets.filter((x) => !x.warmup);
    if (!max || fatte.length < (Number(piano.sets) || 1) || !fatte.every((x) => x.reps >= max && x.weight > 0)) return '';
    return '<p class="consiglio">' + icon('up', 'sm') + ' Tutte da ' + max + ': prova +' + num(stepFor(ex, 'weight')) + ' kg</p>';
  }

  function openLog(exerciseId) {
    const ex = state.exMap[exerciseId];
    if (!ex) return;
    state.logExId = exerciseId;
    state.logDraft = bozza(ex);
    openModal(ex.name, logBody());
    $('#modal-card').scrollTop = 0;
    $('#modal-body').scrollTop = 0;
    watchInfo();
  }

  function renderLog() {
    const box = $('#modal-body');
    if (box && state.logExId) { box.innerHTML = logBody(); watchInfo(); avvisaPiano(); }
  }

  function watchInfo() {
    const d = $('#modal-body .ex-info');
    if (d) d.addEventListener('toggle', () => { state.logInfoOpen = d.open; });
  }

  // Le serie dell'ultima volta, con in evidenza quella che tocca adesso.
  function ultimaVolta(sets, today) {
    const n = today.filter((x) => !x.warmup).length;
    let i = -1;
    return sets.map((x) => {
      if (!x.warmup) i++;
      const t = esc(describeSets([x]));
      return !x.warmup && i === n ? '<mark>' + t + '</mark>' : '<b>' + t + '</b>';
    }).join(' \u00b7 ');
  }

  function logBody() {
    const ex = state.exMap[state.logExId];
    const u = unitLabels(ex);
    const d = state.logDraft;
    const last = state.lastPerf[ex.id];
    const today = state.sets.filter((x) => x.exerciseId === ex.id);
    const best = state.bestPrior[ex.id] || 0;

    let h = '<div id="sheet-rest" hidden></div>';

    h += schedaInfo(ex, today);
    h += infoEsercizio(ex);

    h += '<p class="log-last">' + (last
      ? 'Ultima volta (' + fmtDateShort(last.ts) + '): ' + ultimaVolta(last.sets, today)
      : 'Prima volta che lo registri.') +
      (best > 0 ? '<span class="log-rec"><br>Record: <b>' + num(best) + ' kg</b> di massimale stimato</span>' : '') + '</p>';

    h += consiglioCarico(ex, today);
    h += stepper('weight', u.w.toUpperCase(), d.weight, ex);
    h += stepper('reps', u.r.toUpperCase(), d.reps, ex);

    h += '<div class="rpe-row"><div class="rpe-head"><span class="stepper-label">SFORZO (RPE)</span>' +
      '<label class="chk"><input type="checkbox" data-act="log-warmup"' + (d.warmup ? ' checked' : '') +
      '> riscaldamento</label></div><div class="chips">' +
      ['', '6', '7', '8', '9', '10'].map((v) =>
        '<button class="chip' + ((d.rpe == null ? '' : String(d.rpe)) === v ? ' on' : '') +
        '" data-act="set-rpe" data-v="' + v + '" type="button">' + (v === '' ? 'niente' : v) + '</button>'
      ).join('') + '</div></div>';


    // Serie finite: il pulsante grande diventa il prossimo esercizio, senza
    // dover scorrere. Una serie in piu' si puo' sempre fare.
    const dopo = dopoQuesto(ex.id);
    const mio = pianoOggi().filter((x) => x.exerciseId === ex.id)[0];
    const finito = !!mio && !d.warmup && today.filter((x) => !x.warmup).length >= (Number(mio.sets) || 1);
    if (finito) {
      h += '<button class="btn wide" data-act="log-save" type="button">Registra una serie in pi\u00f9</button>' +
        (dopo ? '<button class="btn primary huge fisso" data-act="log-next" data-id="' + dopo.exerciseId + '" type="button">Prossimo: ' + esc(state.exMap[dopo.exerciseId].name) + '</button>'
          : '<button class="btn primary huge fisso" data-act="end-session" type="button">Scheda finita: termina</button>');
    } else {
      h += '<button class="btn primary huge fisso" data-act="log-save" type="button">' +
        (d.warmup ? 'Registra riscaldamento' : 'Registra serie') + '</button>';
    }

    if (today.length) {
      h += '<h3 class="log-h3">Oggi</h3><ol class="sets">';
      let n = 0;
      today.forEach((x) => {
        if (!x.warmup) n++;
        const isPr = !x.warmup && best > 0 && e1rm(x.weight, x.reps) > best;
        h += '<li data-act="edit-set" data-id="' + x.id + '" class="' + (x.warmup ? 'warm' : '') + '">' +
          '<span class="n">' + (x.warmup ? 'r' : n) + '</span>' +
          '<span class="load"><b>' + num(x.weight) + '</b> ' + u.w + ' × <b>' + x.reps + '</b> ' + u.repWord + '</span>' +
          (isPr ? '<span class="tag pr">record</span>' : '') +
          (x.rpe ? '<span class="tag">RPE ' + num(x.rpe) + '</span>' : '') +
          hrSetTag(x.id) + '</li>';
      });
      h += '</ol><p class="muted small">' + today.filter((x) => !x.warmup).length + ' serie di lavoro · ' +
        num(volume(today)) + ' kg di volume</p>';
    }

    if (dopo && !finito) {
      h += '<button class="btn wide prossimo" data-act="log-next" data-id="' + dopo.exerciseId + '" type="button"><span class="muted small">Prossimo</span><b>' +
        esc(state.exMap[dopo.exerciseId].name) + '</b>' + icon('go') + '</button>';
    }
    h += '<button class="btn wide" data-act="close-log" type="button">Fatto</button>';
    return h;
  }

  // Gli esercizi in programma oggi, nell'ordine della scheda.
  function pianoOggi() {
    return ((state.session && state.session.plan) || []).filter((p) => p.sets && state.exMap[p.exerciseId]);
  }

  // Il prossimo da fare dopo questo; se dopo non c'e' niente, quello saltato.
  function dopoQuesto(exId) {
    const lista = pianoOggi();
    const i = lista.map((x) => x.exerciseId).indexOf(exId);
    if (i === -1) return null;
    return lista.slice(i + 1).concat(lista.slice(0, i)).filter((p) =>
      state.sets.filter((x) => x.exerciseId === p.exerciseId && !x.warmup).length < (Number(p.sets) || 1))[0] || null;
  }

  // "Cambia": la macchina e' occupata, si fa un altro esercizio per lo
  // stesso muscolo. Vale solo per oggi, la scheda resta com'e'.
  function cambiaModal(exId) {
    const ex = state.exMap[exId];
    const it = ex && ex.catalogId ? Catalog.get(ex.catalogId) : null;
    if (!it) { toast('Per questo esercizio non ho alternative', true); return; }
    let h = '<p class="muted">Stesso muscolo: ' + esc(it.m[0]) + '. Vale solo per oggi.</p><ul class="ex-list man">';
    // quelli gia' in programma oggi non sono un'alternativa
    const inPiano = pianoOggi().map((x) => state.exMap[x.exerciseId].catalogId);
    Catalog.similar(it, 20).filter((x) => inPiano.indexOf(x.id) === -1).slice(0, 14).forEach((x) => {
      h += '<li class="ex-row" data-act="swap-to" data-id="' + esc(x.id) + '" data-ex="' + exId + '">' +
        (x.img.length ? '<img class="ex-thumb" src="' + esc(Catalog.imageUrl(x.img[0])) + '" alt="" loading="lazy" decoding="async">' : figuraPer(x.m[0], 'ex-thumb')) +
        '<span class="ex-row-main"><span class="ex-name">' + esc(x.n) + '</span><span class="ex-meta">' + esc(x.eq) + '</span></span></li>';
    });
    openModal('Al posto di ' + ex.name, h + '</ul>');
  }

  function cambiaCon(exId, catalogId) {
    ensureExerciseFromCatalog(catalogId).then((nuovo) => {
      const s = state.session;
      if (s.plan.some((p) => p.exerciseId === nuovo.id)) { openLog(nuovo.id); return null; }
      s.plan.forEach((p) => { if (p.exerciseId === exId) p.exerciseId = nuovo.id; });
      return DB.put('sessions', s).then(refresh).then(() => openLog(nuovo.id));
    }).catch((e) => toast(e.message, true));
  }

  // Cosa dice la scheda su questo esercizio. Vale sia se l'hai aperto dalla
  // scheda sia se l'hai scelto dalla lista: basta che stia in una scheda.
  function schedaInfo(ex, today) {
    const fatte = today.filter((x) => !x.warmup).length;
    const piano = state.session && state.session.plan
      ? state.session.plan.filter((p) => p.exerciseId === ex.id && p.sets)[0]
      : null;
    if (piano) {
      const r = state.routines.filter((x) => x.id === (piano.routineId || state.session.routineId))[0];
      const obiettivo = Number(piano.sets) || 0;
      const p = obiettivo ? Math.min(1, fatte / obiettivo) : 0;
      const lista = pianoOggi();
      const pos = lista.map((x) => x.exerciseId).indexOf(ex.id) + 1;
      return '<div class="scheda-box guida"><div class="row between"><span class="sb-label">' + pos + ' di ' + lista.length +
        ' \u00b7 ' + esc(r ? r.name : 'Scheda') + '</span>' +
        (today.length ? '' : '<button class="btn mini" data-act="ex-swap" data-id="' + ex.id + '" type="button">Cambia</button>') + '</div>' +
        '<div class="cerchi">' +
        '<div class="cerchio-box"><div class="cerchio" style="--p:1"><b>' + esc(piano.reps || '\u2013') + '</b></div><span>' +
          (ex.unit === 'time' ? 'secondi' : 'ripetizioni') + '</span></div>' +
        '<button class="cerchio-box" data-act="rest-toggle" type="button"><span class="cerchio grande" id="c-rest" style="--p:1"><b>' +
          mmss(recuperoDi(ex.id)) + '</b></span><span>recupero</span></button>' +
        '<div class="cerchio-box"><div class="cerchio serie' + (p >= 1 ? ' fatto' : '') + '" style="--p:' + p + '"><b>' + fatte + '/' +
          esc(piano.sets) + '</b></div><span>' + (p >= 1 ? 'fatto' : 'serie') + '</span></div>' +
        '</div></div>';
    }
    const inSchede = state.routines
      .map((r) => ({ r, it: (r.items || []).filter((i) => i.exerciseId === ex.id)[0] }))
      .filter((x) => x.it);
    if (!inSchede.length) return '';
    return '<div class="scheda-box muted-box"><span class="sb-label">Nelle tue schede</span>' +
      inSchede.map((x) => '<div class="row between"><span>' + esc(x.r.name) + '</span><b>' +
        esc(x.it.sets) + ' \u00d7 ' + esc(x.it.reps) + '</b></div>').join('') + '</div>';
  }

  // Le foto restano sempre in vista: di molti esercizi e' la foto a dirti
  // cosa sono. Sotto, il riassunto in italiano: chiuso ne mostra due righe,
  // aperto tutto, piu' i muscoli e le istruzioni complete in inglese. Cosi'
  // i pulsanti + e \u2212 restano nello schermo.
  function infoEsercizio(ex) {
    const it = ex.catalogId && Catalog.loaded() ? Catalog.get(ex.catalogId) : null;
    const foto = it && it.img.length ? it.img : (ex.img ? [ex.img] : []);
    let h = '';
    if (foto.length) {
      h += '<div class="ex-gallery log-photos">' + foto.slice(0, 2).map((f, i) =>
        '<img src="' + esc(Catalog.imageUrl(f)) + '" alt="' + esc(ex.name) + (foto.length > 1 ? (i ? ', fine movimento' : ', inizio movimento') : '') +
        '" loading="lazy" decoding="async">').join('') + '</div>';
    }
    if (it && !foto.length) h += '<div class="log-figura">' + Muscles.both(it.m, it.s) + '</div>';
    if (it && (it.r || it.ins.length || it.m.length)) {
      h += '<details class="ex-info"' + (state.logInfoOpen ? ' open' : '') + '>' +
        (it.r
          ? '<summary><span class="ex-r">' + esc(it.r) + '</span></summary>' +
            '<p class="muted small">' + esc(it.m.join(', ')) + (it.s.length ? ' \u00b7 secondari: ' + esc(it.s.join(', ')) : '') + '</p>'
          : '<summary><span>Istruzioni</span><span class="muted small">' + esc(it.m.join(', ')) + '</span></summary>' +
            (it.s.length ? '<p class="muted small">Muscoli secondari: ' + esc(it.s.join(', ')) + '</p>' : '')) +
        istruzioniInglese(it, !it.r) +
        '</details>';
    }
    return h;
  }

  // Le istruzioni originali, passo passo, in inglese. Dove c'e' il riassunto
  // italiano stanno chiuse: servono solo per i dettagli.
  function istruzioniInglese(it, aperte) {
    if (!it.ins.length) return '';
    const lista = '<ol class="steps">' + it.ins.map((i) => '<li>' + esc(i) + '</li>').join('') + '</ol>';
    if (aperte) return lista + '<p class="muted small">In inglese, come nel dataset originale.</p>';
    return '<details class="ex-en"><summary>Istruzioni complete (in inglese)</summary>' + lista + '</details>';
  }

  function stepper(field, label, value, ex) {
    const step = stepFor(ex, field);
    const unita = field === 'reps'
      ? (ex.unit === 'time' ? 'sec' : 'reps')
      : (ex.unit === 'bw' ? 'kg' : 'kg');
    // L'etichetta (KG, REPS) la legge solo VoiceOver: l'unita' e' gia'
    // scritta grande dentro il riquadro, e la riga in piu' col testo grande
    // spingeva "Registra serie" fuori dallo schermo.
    return '<div class="stepper-block"><span class="stepper-label sr-only">' + esc(label) + '</span>' +
      '<div class="stepper" role="group" aria-label="' + esc(label) + '">' +
      '<button class="step-btn" data-act="step" data-f="' + field + '" data-d="-1" type="button" aria-label="Meno ' + step + '">−</button>' +
      '<div class="step-val" data-act="edit-num" data-f="' + field + '" role="button" tabindex="0">' +
        '<span class="num" id="val-' + field + '">' + num(value) + '</span>' +
        '<span class="su">' + unita + '</span>' +
        '<input class="num-input" id="in-' + field + '" type="number" inputmode="decimal" step="' + step + '" min="0" hidden>' +
      '</div>' +
      '<button class="step-btn" data-act="step" data-f="' + field + '" data-d="1" type="button" aria-label="Piu ' + step + '">+</button>' +
      '</div></div>';
  }

  function stepValue(field, dir) {
    const ex = state.exMap[state.logExId];
    const step = stepFor(ex, field);
    const d = state.logDraft;
    d[field] = Math.max(0, Math.round((Number(d[field]) + dir * step) * 100) / 100);
    const el = $('#val-' + field);
    if (el) el.textContent = num(d[field]);
    avvisaPiano();
    if (state.settings.vibrate && navigator.vibrate) navigator.vibrate(12);
  }

  // Tocchi il numero e scrivi il valore esatto con la tastiera.
  function editNum(field) {
    const input = $('#in-' + field);
    if (!input) return;
    const box = input.parentElement;
    input.value = state.logDraft[field];
    input.hidden = false;
    box.classList.add('editing');
    input.focus();
    input.select();
    const commit = () => {
      const v = parseFloat(String(input.value).replace(',', '.'));
      if (!isNaN(v) && v >= 0) state.logDraft[field] = v;
      input.hidden = true;
      box.classList.remove('editing');
      const el = $('#val-' + field);
      if (el) el.textContent = num(state.logDraft[field]);
      avvisaPiano();
    };
    input.addEventListener('blur', commit, { once: true });
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); input.blur(); } });
  }

  function saveLogSet() {
    const d = state.logDraft;
    const exId = state.logExId;
    if (!d || !exId) return;
    if (!d.reps || d.reps <= 0) { toast('Metti almeno le ripetizioni', true); return; }
    ensureSession()
      .then(() => DB.addSet({
        sessionId: state.session.id,
        exerciseId: exId,
        weight: d.weight,
        reps: d.reps,
        rpe: d.rpe,
        warmup: d.warmup,
        note: ''
      }))
      .then(() => {
        Rest.unlock();
        if (state.settings.autoRest && !d.warmup) Rest.start(recuperoDi(exId));
        return DB.setsOfSession(state.session.id);
      })
      .then((sets) => {
        state.sets = sets;
        state.lastUsed[exId] = Date.now();
        state.resumable = null;
        // Dopo un riscaldamento il peso resta com'era; dopo una serie di
        // lavoro si passa a quella dopo. Lo sforzo non si copia mai.
        if (d.warmup) { d.warmup = false; d.rpe = null; }
        else state.logDraft = bozza(state.exMap[exId]);
        renderLog();
        render();                  // aggiorna la lista dietro al pannello
      });
  }

  function sessionDetailsModal() {
    const s = state.session;
    if (!s) return;
    openModal('Allenamento',
      '<form id="sess-form">' +
      '<label class="field">Nome<input name="name" maxlength="60" value="' + esc(s.name) + '"></label>' +
      '<label class="field">Nota<textarea name="note" rows="3" placeholder="Com\u2019\u00e8 andata, cosa cambiare la prossima volta">' +
      esc(s.note || '') + '</textarea></label>' +
      '<button class="btn primary wide" type="submit">Salva</button></form>');
    $('#sess-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      s.name = ev.target.name.value.trim() || 'Allenamento';
      s.note = ev.target.note.value;
      DB.put('sessions', s).then(() => { closeModal(); toast('Salvato'); return refresh(); });
    });
  }

  function hrOptionsModal() {
    if (Native.ok()) return hrOptionsNativo();
    let h = '<div class="stack">' +
      '<button class="btn primary wide" data-act="hr-paste" type="button">' + icon('heart', 'sm') + ' Incolla dal Watch</button>' +
      '<p class="muted small">A fine allenamento l\u2019automazione copia i battiti dell\u2019Apple Watch: qui li incolli con un tocco.</p>';
    if (HR.connected()) {
      h += '<button class="btn wide" data-act="hr-disconnect" type="button">Scollega il sensore</button>';
    } else if (HR.supported()) {
      h += '<button class="btn primary wide" data-act="hr-connect" type="button">' +
        icon('bluetooth', 'sm') + ' Collega una fascia Bluetooth</button>';
    }
    h += '<button class="btn wide" data-act="hr-manual" type="button">Scrivi media e massimo a mano</button>';
    h += '<button class="btn wide" data-act="hr-help" type="button">Come si prepara l\u2019automazione</button>';
    return openModal('Battito cardiaco', h + '</div>');
  }

  // Perche' il battito non arriva, in parole semplici (stati da AppModel.swift).
  const STATI_WATCH = {
    'in avvio': 'Sto avviando l\u2019allenamento sul Watch\u2026',
    attivo: 'Il Watch \u00e8 partito: aspetto il primo battito\u2026',
    'non installata': 'L\u2019app Palestra non \u00e8 installata sul Watch. Sull\u2019iPhone apri l\u2019app Watch, scorri in fondo e tocca Installa accanto a Palestra.',
    'non abbinato': 'Nessun Apple Watch abbinato a questo iPhone.',
    permesso: 'Sul Watch manca il permesso di Salute: Impostazioni, Salute, App, Palestra. Consenti tutto e riprova.',
    errore: 'Il Watch non ha avviato l\u2019allenamento. Chiudi altri allenamenti aperti sull\u2019orologio e riprova.',
    'non raggiungibile': 'Il Watch non risponde: apri l\u2019app Palestra sull\u2019orologio.'
  };
  // Se il Watch non parte lo dico subito, senza aspettare che tocchi il cuore.
  let watchDetto = '';
  Native.onRest((ms) => Rest.setUntil(ms));
  Native.onStatus((s) => {
    const guaio = ['non installata', 'non abbinato', 'permesso', 'errore', 'non raggiungibile'].indexOf(s.watch) !== -1;
    if (guaio && state.session && watchDetto !== s.watch) toast('Battito: ' + STATI_WATCH[s.watch], true);
    watchDetto = guaio ? s.watch : '';
  });

  function hrOptionsNativo() {
    const w = Native.watchState();
    const live = HR.nativeLive();
    let h = '<div class="stack">';
    h += '<p class="big-status">' + (live
      ? icon('heart', 'sm') + ' Apple Watch collegato: <b>' + (HR.bpm() || '--') + ' bpm</b>'
      : STATI_WATCH[w] || 'Il battito arriva quando c\u2019\u00e8 un allenamento aperto.') + '</p>';
    if (!live && Native.watchDetail()) h += '<p class="muted small">Dettaglio: ' + esc(Native.watchDetail()) + '</p>';
    if (state.session) {
      h += '<button class="btn primary wide" data-act="watch-start" type="button">' + icon('heart', 'sm') +
        (live ? ' Riavvia sul Watch' : ' Avvia sul Watch') + '</button>';
      h += '<button class="btn wide" data-act="hr-fetch" data-id="' + state.session.id + '" type="button">Prendi il battito da Salute</button>';
    }
    h += '<p class="muted small">Il Watch manda il battito in diretta mentre ti alleni. A fine allenamento l\u2019app ' +
      'prende da Salute tutti i dati e disegna il grafico con le serie.</p>';
    h += '<button class="btn wide" data-act="hr-manual" type="button">Scrivi media e massimo a mano</button>';
    return openModal('Battito cardiaco', h + '</div>');
  }

  /* ================= catalogo ed esercizi ================= */

  function catalogListHtml(items) {
    if (!items.length) return '<p class="empty">Nessun esercizio trovato.</p>';
    let h = '<ul class="list pick" id="ex-pick">';
    items.slice(0, 80).forEach((it) => {
      const img = it.img && it.img.length ? Catalog.imageUrl(it.img[0]) : '';
      h += '<li data-cat="' + esc(it.id) + '"><div>' +
        (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" decoding="async">' : figuraPer(it.m[0], '')) +
        '<div style="min-width:0"><b>' + esc(it.n) + '</b><div class="muted small">' +
        esc(it.m.join(', ') + ' · ' + it.eq) + '</div></div></div>' +
        '<button class="icon-btn" data-act="cat-detail" data-id="' + esc(it.id) + '" aria-label="Dettagli" type="button">' +
        icon('info') + '</button></li>';
    });
    if (items.length > 80) h += '<li class="muted small">…e altri ' + (items.length - 80) + '. Affina la ricerca.</li>';
    return h + '</ul>';
  }

  function mineListHtml(query) {
    const q = (query || '').toLowerCase();
    const items = state.exercises.filter((e) => !q || e.name.toLowerCase().indexOf(q) !== -1);
    // Non e' fra i tuoi: mostro subito quelli del catalogo, senza farti cambiare linguetta.
    if (!items.length) return Catalog.loaded() ? '<p class="muted small">Non \u00e8 fra i tuoi. Dal catalogo:</p>' + catalogListHtml(Catalog.search(query, {})) : '<p class="empty">Nessun esercizio fra i tuoi. Cerca nel catalogo.</p>';
    let h = '<ul class="list pick" id="ex-pick">';
    items.forEach((e) => {
      const img = thumbFor(e);
      h += '<li data-pick="' + e.id + '"><div>' +
        (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" decoding="async">' : figuraPer(e.muscle, '')) +
        '<div style="min-width:0"><b>' + esc(e.name) + '</b><div class="muted small">' +
        esc([e.muscle, e.equipment].filter(Boolean).join(' · ')) + '</div></div></div></li>';
    });
    return h + '</ul>';
  }

  let pickHandler = null;
  let pickTitle = null;

  function pickExerciseModal(onPick, title) {
    pickHandler = onPick;
    pickTitle = title || null;
    const P = state.pick;
    const body =
      '<div class="seg" id="pick-tabs">' +
      '<button class="' + (P.tab === 'mine' ? 'on' : '') + '" data-tab="mine" type="button">I miei</button>' +
      '<button class="' + (P.tab === 'catalog' ? 'on' : '') + '" data-tab="catalog" type="button">Catalogo con foto</button>' +
      '</div>' +
      '<label class="field" style="margin-top:12px">Cerca<input class="search" id="ex-search" type="search" ' +
      'placeholder="panca, stacco, curl\u2026" autocomplete="off" value="' + esc(P.q) + '"></label>' +
      '<div id="pick-filters"></div>' +
      '<div id="pick-list"></div>' +
      '<button class="btn wide" data-act="exercise-new" type="button">' + icon('plus', 'sm') + ' Crea esercizio a mano</button>';
    openModal(title || 'Aggiungi esercizio', body);
    renderPickList(true);
    $('#ex-search').addEventListener('input', debounce(() => {
      state.pick.q = $('#ex-search') ? $('#ex-search').value : '';
      state.pick.scroll = 0;
      memSave();
      renderPickList(false);
    }, 180));
  }

  function debounce(fn, ms) {
    let t = null;
    return function () { clearTimeout(t); t = setTimeout(fn, ms); };
  }

  // La lista scorre dentro il pannello: ricordo fin dove eri arrivato.
  function watchPickScroll() {
    const l = $('#ex-pick');
    if (!l) return;
    l.addEventListener('scroll', debounce(() => { state.pick.scroll = l.scrollTop; memSave(); }, 120), { passive: true });
  }

  function restorePickScroll(restore) {
    const l = $('#ex-pick');
    if (!l) return;
    l.scrollTop = restore ? (state.pick.scroll || 0) : 0;
    watchPickScroll();
  }

  function renderPickList(restore) {
    const listBox = $('#pick-list');
    const filterBox = $('#pick-filters');
    if (!listBox) return;
    const P = state.pick;

    if (P.tab === 'mine') {
      filterBox.innerHTML = '';
      listBox.innerHTML = mineListHtml(P.q);
      restorePickScroll(restore);
      return;
    }

    if (!Catalog.loaded()) {
      listBox.innerHTML = '<p class="muted">Carico il catalogo\u2026</p>';
      Catalog.load().then(() => renderPickList(restore)).catch((e) => {
        listBox.innerHTML = '<p class="empty">Catalogo non disponibile offline la prima volta: ' + esc(e.message) +
          '<br>Collegati a internet una volta sola, poi resta salvato.</p>';
      });
      return;
    }

    if (!$('#f-muscle')) {
      const opt = (v, sel) => '<option' + (v === sel ? ' selected' : '') + '>' + esc(v) + '</option>';
      filterBox.innerHTML = '<div class="filters">' +
        '<select id="f-muscle" data-act="pick-filter"><option value="">Tutti i muscoli</option>' +
        Catalog.muscles().map((m) => opt(m, P.muscle)).join('') + '</select>' +
        '<select id="f-eq" data-act="pick-filter"><option value="">Tutti gli attrezzi</option>' +
        Catalog.equipment().map((m) => opt(m, P.eq)).join('') + '</select></div>';
    }
    listBox.innerHTML = catalogListHtml(Catalog.search(P.q, { muscle: P.muscle, equipment: P.eq }));
    restorePickScroll(restore);
  }

  function catalogDetailModal(catalogId, backToPick, dalManuale) {
    const it = Catalog.get(catalogId);
    if (!it) return;
    let h = '';
    if (it.img.length) {
      h += '<div class="ex-gallery">' + it.img.map((i) =>
        '<img src="' + esc(Catalog.imageUrl(i)) + '" alt="Esecuzione di ' + esc(it.n) + '" loading="lazy" decoding="async">').join('') + '</div>';
    }
    h += Muscles.both(it.m, it.s) + '<p class="legenda"><span class="on">' + esc(it.m.join(', ')) + '</span>' +
      (it.s.length ? '<span class="sec">' + esc(it.s.join(', ')) + '</span>' : '') + '</p>';
    if (it.en && it.en !== it.n) h += '<p class="muted small">In inglese: ' + esc(it.en) + '</p>';
    h += '<p class="muted">' + esc(it.eq) + ' · ' + esc(it.cat) + ' · ' + esc(it.lvl) + (it.f ? ' · ' + esc(it.f) : '') + '</p>';
    if (it.r) {
      h += '<h3>Come si fa</h3><p class="ex-r-big">' + esc(it.r) + '</p>' + istruzioniInglese(it, false);
    } else if (it.ins.length) {
      h += '<h3>Esecuzione</h3>' + istruzioniInglese(it, true);
    }
    if (dalManuale) {
      const pref = preferiti().indexOf(it.id) !== -1;
      h += '<button class="btn primary huge" data-act="man-log" data-id="' + esc(it.id) + '" type="button">Registra adesso</button>' +
        '<button class="btn wide" data-act="man-routine" data-id="' + esc(it.id) + '" type="button">' + icon('plus', 'sm') + ' Aggiungi a una scheda</button>' +
        '<button class="btn wide stella' + (pref ? ' on' : '') + '" data-act="man-star" data-id="' + esc(it.id) + '" type="button">' + icon('star', 'sm') +
        (pref ? ' Nei preferiti' : ' Metti nei preferiti') + '</button>';
    } else {
      h += '<button class="btn primary wide" data-act="cat-add" data-id="' + esc(it.id) + '" type="button">' +
        (pickHandler ? 'Aggiungi all\u2019allenamento' : 'Aggiungi ai miei esercizi') + '</button>';
    }
    if (backToPick) {
      h += '<button class="btn wide" data-act="pick-back" type="button">\u2190 Torna alla lista</button>';
    }
    openModal(it.n, h);
  }

  // Crea (o ritrova) l'esercizio locale corrispondente a una scheda del catalogo.
  function ensureExerciseFromCatalog(catalogId) {
    const existing = state.exercises.filter((e) => e.catalogId === catalogId)[0];
    if (existing) return Promise.resolve(existing);
    const it = Catalog.get(catalogId);
    if (!it) return Promise.reject(new Error('Esercizio non trovato nel catalogo'));
    return DB.createExercise({
      name: it.n,
      muscle: it.m[0] || 'Altro',
      equipment: it.eq,
      unit: Catalog.unitFor(it),
      catalogId: it.id,
      img: it.img && it.img.length ? it.img[0] : null
    }).then((ex) => loadCore().then(() => ex));
  }

  function exerciseDetailModal(exerciseId) {
    const ex = state.exMap[exerciseId];
    if (!ex) return;
    if (ex.catalogId && Catalog.loaded()) { catalogDetailModal(ex.catalogId, false); return; }
    openModal(ex.name, '<p class="muted">' + esc([ex.muscle, ex.equipment].filter(Boolean).join(' · ')) +
      '</p><p class="muted small">Questo esercizio non \u00e8 collegato al catalogo, quindi non ha foto.</p>');
  }

  function newExerciseModal(afterCreate) {
    const muscles = ['Petto', 'Schiena', 'Gambe', 'Spalle', 'Braccia', 'Core', 'Altro'];
    openModal('Nuovo esercizio',
      '<form id="new-ex-form">' +
      '<label class="field">Nome<input name="name" required maxlength="60" placeholder="Es. Panca stretta"></label>' +
      '<label class="field">Gruppo muscolare<select name="muscle">' + muscles.map((m) => '<option>' + m + '</option>').join('') + '</select></label>' +
      '<label class="field">Attrezzo<input name="equipment" maxlength="40" placeholder="Bilanciere, manubri, cavi…"></label>' +
      '<label class="field">Come lo misuri<select name="unit">' +
      '<option value="kg">Carico in kg × ripetizioni</option>' +
      '<option value="bw">Corpo libero (kg = zavorra)</option>' +
      '<option value="time">A tempo (secondi)</option></select></label>' +
      '<button class="btn primary wide" type="submit">Crea</button></form>');
    $('#new-ex-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const f = ev.target;
      DB.createExercise({ name: f.name.value, muscle: f.muscle.value, equipment: f.equipment.value, unit: f.unit.value })
        .then((ex) => {
          closeModal();
          toast('Esercizio creato');
          return loadCore().then(() => { if (afterCreate) afterCreate(ex.id); else render(); });
        }).catch((e) => toast(e.message, true));
    });
  }

  function editSetModal(setId) {
    const s = state.sets.filter((x) => x.id === setId)[0];
    if (!s) return;
    const ex = state.exMap[s.exerciseId];
    const u = unitLabels(ex);
    openModal('Modifica serie',
      '<form id="edit-set-form"><p class="muted">' + esc(ex ? ex.name : '') + '</p><div class="row gap">' +
      '<label class="field">' + u.w + '<input name="weight" type="number" step="0.5" min="0" value="' + s.weight + '"></label>' +
      '<label class="field">' + u.r + '<input name="reps" type="number" step="1" min="0" value="' + s.reps + '"></label>' +
      '<label class="field">RPE<input name="rpe" type="number" step="0.5" min="5" max="10" value="' + (s.rpe == null ? '' : s.rpe) + '"></label>' +
      '</div><label class="chk big"><input type="checkbox" name="warmup"' + (s.warmup ? ' checked' : '') + '> Serie di riscaldamento</label>' +
      '<label class="field">Nota<input name="note" maxlength="140" value="' + esc(s.note || '') + '"></label>' +
      '<div class="row gap"><button class="btn primary" type="submit">Salva</button>' +
      '<button class="btn danger" type="button" data-act="del-set" data-id="' + s.id + '">Elimina serie</button></div></form>');
    $('#edit-set-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const f = ev.target;
      s.weight = Number(f.weight.value) || 0;
      s.reps = Number(f.reps.value) || 0;
      s.rpe = f.rpe.value === '' ? null : Number(f.rpe.value);
      s.warmup = f.warmup.checked;
      s.note = f.note.value;
      DB.updateSet(s).then(() => { closeModal(); toast('Serie aggiornata'); return refresh(); });
    });
  }

  /* ================= battito: interfaccia ================= */

  function hrHelpModal() {
    openModal('Battito dall\u2019Apple Watch',
      '<h3>In automatico, a fine allenamento</h3>' +
      '<p class="muted">Si prepara una volta sola. Poi, finito l\u2019allenamento sull\u2019orologio, apri l\u2019app e tocchi <b>Incolla dal Watch</b>.</p>' +
      '<ol class="steps">' +
      '<li>Apri <b>Comandi rapidi</b> \u2192 <b>Automazione</b> \u2192 <b>+</b> \u2192 <b>Allenamento Apple Watch</b>. ' +
        'Scegli <b>Termina</b> e <b>Esegui immediatamente</b>.</li>' +
      '<li>Aggiungi <b>Trova campioni di salute</b>: tipo <b>Frequenza cardiaca</b>, data di inizio <b>nelle ultime 3 ore</b>.</li>' +
      '<li>Aggiungi <b>Ripeti con ciascuno</b>. Dentro, un <b>Testo</b> con la <b>Data di inizio</b> dell\u2019elemento, una virgola e il suo <b>Valore</b>.</li>' +
      '<li>Dopo la ripetizione: <b>Combina testo</b> con <b>A capo</b>, poi <b>Copia negli appunti</b>.</li>' +
      '<li>Facoltativo: <b>Mostra notifica</b> \u201cBattito pronto, apri Palestra\u201d.</li>' +
      '</ol>' +
      '<p class="muted small">Il formato della data non conta: l\u2019app legge sia quello italiano (\u201c25 set 2026 alle ore 18:03\u201d) sia gli altri. ' +
      'Basta una riga per battito, con la data e il valore. I nomi delle azioni possono cambiare un po\u2019 fra le versioni di iOS.</p>' +
      '<h3>In diretta, durante l\u2019allenamento</h3>' +
      '<p class="muted">Si pu\u00f2, ma con un costo. Un\u2019app sull\u2019orologio (Echo, HeartBLE e simili) lo fa trasmettere come una fascia cardio; ' +
      'Safari non la riceve, il browser <b>Bluefy</b> s\u00ec. Per\u00f2 Bluefy ha una memoria sua: gli allenamenti fatti qui non li vedrebbe, ' +
      'andrebbero spostati col backup e poi useresti solo Bluefy.</p>' +
      '<h3>Fascia cardio Bluetooth</h3>' +
      '<p class="muted">Su Android, Mac e Windows con Chrome si collega in diretta dal pulsante del battito. Safari su iPhone il Bluetooth non lo espone.</p>' +
      '<p class="muted small">Qui adesso: Bluetooth ' + (HR.supported() ? 'disponibile' : 'non disponibile in questo browser') + '.</p>');
  }

  function hrManualModal() {
    const cur = (state.session && state.session.hr) || {};
    openModal('Battito a mano',
      '<form id="hr-manual-form"><p class="muted">Leggi i valori sull\u2019orologio a fine allenamento e scrivili qui.</p>' +
      '<div class="row gap">' +
      '<label class="field">Medio<input name="avg" type="number" min="30" max="230" value="' + (cur.avg || '') + '"></label>' +
      '<label class="field">Massimo<input name="max" type="number" min="30" max="230" value="' + (cur.max || '') + '"></label>' +
      '</div><button class="btn primary wide" type="submit">Salva</button></form>');
    $('#hr-manual-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const avg = Number(f.avg.value) || 0;
      const max = Number(f.max.value) || 0;
      if (!avg && !max) { toast('Metti almeno un valore', true); return; }
      state.session.hr = { src: 'manual', avg: avg || max, max: max || avg, min: null, n: 0, samples: [] };
      DB.put('sessions', state.session).then(() => { closeModal(); toast('Battito salvato'); return refresh(); });
    });
  }

  function hrConnect() {
    toast('Cerco il sensore…');
    HR.connect().then((name) => { toast('Collegato: ' + name); render(); })
      .catch((e) => toast(e.message || 'Collegamento annullato', true));
  }

  // Aggiorna solo il numero, senza ridisegnare tutta la vista.
  HR.onChange((bpm) => {
    const box = $('#hr-live');
    if (!box) return;
    const el = box.querySelector('.bpm');
    if (el) el.textContent = bpm || '--';
    const z = HR.zone(bpm, state.settings && state.settings.age);
    const badge = box.querySelector('.zone-badge');
    if (badge && z) badge.textContent = 'Z' + z.n + ' ' + z.label;
  });

  // Il picco di ogni serie si completa nei 20 secondi dopo averla
  // registrata: aggiorno solo le etichette, non tutto il pannello.
  let hrTagsAt = 0;
  let hrEraLive = false;
  HR.onChange(() => {
    // il Watch ha cominciato (o smesso) di mandare il battito: ridisegno la
    // barra dell'allenamento, che mostra il cuore in diretta
    const live = HR.connected();
    if (live !== hrEraLive) {
      hrEraLive = live;
      if (state.session && state.view === 'oggi') render();
    }
    if (Date.now() - hrTagsAt < 2000) return;
    hrTagsAt = Date.now();
    const lista = $$('#modal-body .sets li[data-id]');
    if (!lista.length) return;
    const ps = hrSerieOggi();
    lista.forEach((li) => {
      const r = ps[li.dataset.id];
      const vecchio = li.querySelector('.tag.hr');
      if (!r) return;
      const nuovo = hrSetTag(li.dataset.id, ps);
      if (vecchio) vecchio.outerHTML = nuovo; else li.insertAdjacentHTML('beforeend', nuovo);
    });
  });

  // Battito serie per serie dell'allenamento in corso: i battiti in diretta
  // dal Watch, o quelli gia' salvati sulla sessione.
  function hrSerieOggi() {
    const s = state.session;
    const live = HR.liveSamples();
    const salvati = (s && s.hr && s.hr.samples) || [];
    return HR.perSet(live.length ? live : salvati, state.sets);
  }

  function hrSetTag(setId, ps) {
    const r = (ps || hrSerieOggi())[setId];
    if (!r) return '';
    return '<span class="tag hr">\u2665 ' + r.peak + '</span>';
  }

  // Il grafico di tutto l'allenamento: fasce numerate per esercizio e un
  // punto sul picco di ogni serie; sotto, la legenda con nome e picco.
  function hrGrafico(s, sets) {
    if (!s.hr || !s.hr.samples || s.hr.samples.length <= 2) return '';
    const ps = HR.perSet(s.hr.samples, sets);
    const ordine = [];
    sets.forEach((x) => { if (ordine.indexOf(x.exerciseId) === -1) ordine.push(x.exerciseId); });
    const bands = [], legenda = [];
    ordine.forEach((exId, i) => {
      const mie = sets.filter((x) => x.exerciseId === exId);
      const picchi = mie.map((x) => ps[x.id]).filter(Boolean);
      const da = Math.min.apply(null, mie.map((x) => x.ts)) - 60000;
      const a = Math.max.apply(null, mie.map((x) => x.ts)) + 20000;
      bands.push({ from: da, to: a, label: String(i + 1) });
      const ex = state.exMap[exId];
      legenda.push('<li><span class="n">' + (i + 1) + '</span><span>' + esc(ex ? ex.name : 'Esercizio') + '</span>' +
        (picchi.length ? '<span class="v">\u2665 ' + Math.max.apply(null, picchi.map((r) => r.peak)) + '</span>' : '') + '</li>');
    });
    const marks = Object.keys(ps).map((k) => ({ x: ps[k].at, y: ps[k].peak }));
    return Chart.line(s.hr.samples.map((p) => ({ x: p[0], y: p[1] })),
      { format: (v) => v + ' bpm', cls: 'hr tall', h: 220, time: true, bands, marks, label: 'Battito durante l\u2019allenamento' }) +
      '<ul class="hr-legend">' + legenda.join('') + '</ul>';
  }

  // I picchi delle serie di lavoro di un esercizio, in fila: "148 · 155 · 160".
  function picchiEsercizio(ps, mie) {
    return mie.filter((x) => !x.warmup).map((x) => ps[x.id]).filter(Boolean).map((r) => r.peak).join(' \u00b7 ');
  }

  function saveLiveHrToSession(session) {
    const samples = HR.takeLive();
    const fine = Date.now();
    // Nell'app per iPhone i dati completi li ha Salute (il Watch li salva
    // tutti): li chiedo, e solo se non arrivano tengo quelli in diretta.
    const daSalute = Native.ok()
      ? battitoDaSalute(session.startedAt, fine)
      : Promise.resolve(null);
    return daSalute.then((salute) => {
      const usa = salute && salute.length >= 2 ? salute : samples;
      if (!usa.length) return session;
      const st = HR.stats(usa);
      if (!st) return session;
      session.hr = {
        src: salute && salute.length >= 2 ? 'watch' : (HR.bleConnected() ? 'ble' : 'watch-live'),
        avg: st.avg, max: st.max, min: st.min, n: st.n,
        samples: HR.downsample(usa).map((x) => [x.t, x.bpm])
      };
      return DB.put('sessions', session).then(() => session);
    });
  }

  // Chiede all'app i battiti salvati in Salute fra due orari.
  function battitoDaSalute(da, a) {
    return Native.request('heartRate', { from: da - 60000, to: a + 60000 }, 12000).then((r) => {
      if (!r || !r.samples) return null;
      return r.samples.map((p) => ({ t: Number(p[0]), bpm: Math.round(Number(p[1])) }))
        .filter((p) => p.t && p.bpm > 0).sort((x, y) => x.t - y.t);
    });
  }

  // "Prendi il battito dal Watch": per un allenamento gia' chiuso.
  function prendiBattito(sessionId) {
    return DB.get('sessions', sessionId).then((s) => {
      if (!s) return;
      toast('Leggo il battito da Salute\u2026');
      return battitoDaSalute(s.startedAt, s.endedAt || Date.now()).then((samples) => {
        if (samples === null) { toast('L\u2019app non risponde: riprova', true); return; }
        if (samples.length < 2) {
          toast('In Salute non ci sono battiti per quell\u2019allenamento', true);
          return;
        }
        const toccati = HR.attachToSessions(samples, [s]);
        if (!toccati.length) { toast('Nessun battito dentro quell\u2019allenamento', true); return; }
        toccati[0].hr.src = 'watch';
        return DB.put('sessions', toccati[0]).then(() => {
          closeModal();
          toast('Battito dal Watch aggiunto');
          return refresh();
        });
      });
    });
  }

  // Battiti in arrivo da Salute: si agganciano da soli agli allenamenti
  // confrontando gli orari. Serve sia per gli appunti sia per i file.
  function importaBattito(testo) {
    let samples;
    try { samples = HR.parseFile(String(testo || '')); }
    catch (e) { toast(e.message, true); return Promise.resolve(false); }
    if (!samples.length) {
      toast('Qui non ci sono battiti: fai partire prima il Comando rapido', true);
      return Promise.resolve(false);
    }
    return DB.listSessions().then((sessions) => {
      const toccati = HR.attachToSessions(samples, sessions);
      if (!toccati.length) {
        toast(samples.length + ' battiti letti, ma nessuno cade dentro un allenamento registrato', true);
        return false;
      }
      return DB.putMany('sessions', toccati).then(() => {
        closeModal();
        toast('Battito dal Watch aggiunto a ' + toccati.length + (toccati.length === 1 ? ' allenamento' : ' allenamenti'));
        return refresh().then(() => true);
      });
    });
  }

  function doHrImport(file) {
    const reader = new FileReader();
    reader.onload = () => importaBattito(reader.result);
    reader.readAsText(file);
  }

  // Legge gli appunti, dove l'automazione di fine allenamento ha copiato i
  // battiti. Se il browser non lo permette, si incolla a mano.
  function incollaDalWatch() {
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText()
        .then((t) => { if (t && t.trim()) return importaBattito(t); incollaAManoModal(); })
        .catch(() => incollaAManoModal());
      return;
    }
    incollaAManoModal();
  }

  function incollaAManoModal() {
    openModal('Incolla dal Watch',
      '<p class="muted">Tieni premuto nel riquadro e scegli <b>Incolla</b>.</p>' +
      '<textarea id="hr-paste" rows="6" placeholder="25 set 2026 alle ore 18:03, 132"></textarea>' +
      '<button class="btn primary wide" data-act="hr-paste-go" type="button">Importa il battito</button>');
  }

  /* ================= condivisione su WhatsApp ================= */

  // Una serie scritta come la scrive chi allena: 80×8, @8 per l'RPE.
  function serieTesto(x, ex) {
    let t;
    if (ex && ex.unit === 'time') t = (x.weight > 0 ? num(x.weight) + ' kg ' : '') + x.reps + ' s';
    else if (!x.weight) t = x.reps + ' rip';
    else t = num(x.weight) + '×' + x.reps;
    if (x.rpe) t += ' @' + num(x.rpe);
    return t;
  }

  // Il messaggio per il personal. Grassetto con gli asterischi, che
  // WhatsApp rende da solo; niente fronzoli.
  function testoAllenamento(s, sets, bestPrima) {
    const lavoro = sets.filter((x) => !x.warmup);
    const ps = s.hr && s.hr.samples ? HR.perSet(s.hr.samples, sets) : {};
    const ordine = [];
    sets.forEach((x) => { if (ordine.indexOf(x.exerciseId) === -1) ordine.push(x.exerciseId); });

    let titolo = s.name || 'Allenamento';
    if (/^Allenamento( libero)?$/.test(titolo)) {
      const gruppi = [];
      ordine.forEach((id) => {
        const m = state.exMap[id] && state.exMap[id].muscle;
        if (m && gruppi.indexOf(m) === -1) gruppi.push(m);
      });
      if (gruppi.length) titolo = 'Allenamento: ' + gruppi.join(', ');
    }
    const quando = new Date(s.startedAt).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
    const vol = Math.round(volume(sets));

    const r = [];
    r.push('*' + titolo + '*');
    r.push(quando.charAt(0).toUpperCase() + quando.slice(1) + ' · ' + fmtDur((s.endedAt || Date.now()) - s.startedAt));
    r.push(lavoro.length + ' serie · ' + vol.toLocaleString('it-IT') + ' kg sollevati');
    r.push('');

    ordine.forEach((id) => {
      const ex = state.exMap[id];
      const mie = sets.filter((x) => x.exerciseId === id);
      const risc = mie.filter((x) => x.warmup);
      const lav = mie.filter((x) => !x.warmup);
      r.push('*' + (ex ? ex.name : 'Esercizio') + '*');
      if (risc.length) r.push('risc. ' + risc.map((x) => serieTesto(x, ex)).join(' · '));
      if (lav.length) {
        const top = lav.reduce((b, x) => Math.max(b, e1rm(x.weight, x.reps)), 0);
        const prima = bestPrima[id] || 0;
        r.push(lav.map((x) => serieTesto(x, ex)).join(' · ') + (prima > 0 && top > prima ? '  — nuovo record' : ''));
      }
      const picchi = picchiEsercizio(ps, mie);
      if (picchi) r.push('battito ' + picchi);
      mie.filter((x) => x.note).forEach((x) => r.push('_' + x.note + '_'));
      r.push('');
    });

    if (s.hr && s.hr.avg) r.push('Battito: media ' + s.hr.avg + (s.hr.max ? ', massimo ' + s.hr.max : ''));
    if (s.note) r.push('Nota: ' + s.note);
    return r.join('\n').trim();
  }

  // Senza numero, WhatsApp si apre col testo gia' scritto e chiede a chi
  // mandarlo: il contatto lo scegli tu.
  function linkWa(testo) {
    return 'https://wa.me/?text=' + encodeURIComponent(testo);
  }

  let testoDaCondividere = '';

  function condividiModal(sessionId) {
    Promise.all([DB.get('sessions', sessionId), DB.setsOfSession(sessionId), DB.getAll('sets')])
      .then(([s, sets, tutte]) => {
        if (!s || !sets.length) { toast('Allenamento vuoto: niente da condividere', true); return; }
        // record battuti: confronto con quello che avevi fatto PRIMA di quel giorno
        const bestPrima = {};
        tutte.forEach((x) => {
          if (x.warmup || x.ts >= s.startedAt) return;
          bestPrima[x.exerciseId] = Math.max(bestPrima[x.exerciseId] || 0, e1rm(x.weight, x.reps));
        });
        testoDaCondividere = testoAllenamento(s, sets, bestPrima);
        openModal('Condividi l\u2019allenamento',
          '<p class="muted small">Questo \u00e8 il testo che parte. Il grassetto lo mette WhatsApp.</p>' +
          '<pre class="share-preview">' + esc(testoDaCondividere) + '</pre>' +
          '<a class="btn primary wide wa-btn" href="' + esc(linkWa(testoDaCondividere)) + '" target="_blank" rel="noopener">' +
            'Invia su WhatsApp</a>' +
          '<p class="muted small center">Si apre WhatsApp col messaggio gi\u00e0 scritto: scegli tu la chat.</p>' +
          '<div class="row gap wrap">' +
          (navigator.share || Native.ok() ? '<button class="btn" data-act="share-other" type="button">' + icon('share', 'sm') + ' Altre app</button>' : '') +
          '<button class="btn" data-act="share-copy" type="button">Copia il testo</button></div>');
      });
  }

  function copiaTesto(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(t).then(() => toast('Testo copiato: incollalo nella chat'));
    }
    const ta = document.createElement('textarea');
    ta.value = t;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('Testo copiato: incollalo nella chat'); }
    catch (e) { toast('Non riesco a copiare: tieni premuto sul testo', true); }
    document.body.removeChild(ta);
    return Promise.resolve();
  }

  /* ================= azioni varie ================= */

  // Se un allenamento e' gia' aperto la scheda si aggiunge a quello: prima ne
  // apriva un secondo e lasciava il primo aperto per sempre.
  // Si resta nella scheda: e' da li' che ci si allena.
  function startRoutine(routineId) {
    const r = state.routines.filter((x) => x.id === routineId)[0];
    if (!r) return Promise.resolve();
    const piano = (r.items || []).map((i) => ({ exerciseId: i.exerciseId, sets: i.sets, reps: i.reps, rest: i.rest || null, routineId: r.id }));
    const s = state.session;
    if (s) {
      s.plan = s.plan || [];
      const giaDentro = schedaInCorso(r);
      const nuovi = piano.filter((pl) => !s.plan.some((x) => x.exerciseId === pl.exerciseId));
      if (giaDentro && !nuovi.length) return Promise.resolve();
      nuovi.forEach((pl) => s.plan.push(pl));
      s.routineId = s.routineId || r.id;
      if (!s.name || s.name === 'Allenamento' || s.name === 'Allenamento libero') s.name = r.name;
      return DB.put('sessions', s).then(() => {
        if (!giaDentro) toast('Scheda aggiunta all\u2019allenamento in corso');
        return refresh();
      });
    }
    return DB.startSession({ name: r.name, routineId: r.id, plan: piano })
      .then(() => { HR.resetLive(); toast('Buon allenamento'); return refresh(); });
  }

  // Dalla scheda si registra subito: tocchi l'esercizio (o "Allenati" per
  // il primo ancora da fare), l'allenamento parte con questa scheda se non
  // era gia' partito, e si apre il pannello di registrazione.
  function trainFromRoutine(routineId, exerciseId) {
    const r = state.routines.filter((x) => x.id === routineId)[0];
    if (!r) return;
    state.routineOpen = r.id;
    memSave();
    startRoutine(r.id).then(() => {
      const it = exerciseId ? { exerciseId } : prossimoDaFare(r);
      if (it && state.exMap[it.exerciseId]) openLog(it.exerciseId);
      else toast('Scheda completata');
    });
  }

  // Mette l'esercizio in programma. Se non c'e' una sessione aperta non la
  // apre: nasce da sola quando registri la prima serie.
  function addExerciseToSession(exerciseId) {
    const s = state.session;
    if (!s) { state.lastUsed[exerciseId] = state.lastUsed[exerciseId] || 0; return loadCore().then(render); }
    s.plan = s.plan || [];
    if (!s.plan.some((p) => p.exerciseId === exerciseId)) s.plan.push({ exerciseId, sets: '', reps: '' });
    return DB.put('sessions', s).then(() => loadCore()).then(render);
  }

  function addExerciseToRoutine(routineId, exerciseId) {
    const r = state.routines.filter((x) => x.id === routineId)[0];
    if (!r) return Promise.resolve();
    r.items = r.items || [];
    const ex = state.exMap[exerciseId];
    r.items.push({ exerciseId, sets: 3, reps: ex && ex.unit === 'time' ? '30' : '8-12', note: '' });
    return DB.put('routines', r).then(() => loadCore()).then(render);
  }

  // Il file di backup si prepara in anticipo, appena apri Altro: iPhone
  // concede il menu Condividi solo nell'istante del tocco, e leggere il
  // database dopo il tocco rischia di far scadere il permesso.
  let backupPronto = null;
  function preparaBackup() {
    backupPronto = null;
    return DB.exportAll().then((data) => {
      const nome = 'palestra-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      const json = JSON.stringify(data, null, 2);
      backupPronto = { nome, json, file: new File([json], nome, { type: 'application/json' }) };
      return backupPronto;
    });
  }

  function segnaBackup() {
    return DB.saveSettings({ lastBackupAt: Date.now() }).then((st) => {
      state.settings = st;
      if (state.view === 'impostazioni') render();
    });
  }

  function scaricaFile(nome, json) {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function doExport() {
    const b = backupPronto;
    if (!b) {
      toast('Preparo il backup, ripremi tra un attimo');
      preparaBackup();
      return;
    }
    if (Native.send({ type: 'share', name: b.nome, text: b.json })) {
      segnaBackup().then(() => preparaBackup());
      return;
    }
    const puoCondividere = navigator.canShare && navigator.share && navigator.canShare({ files: [b.file] });
    if (puoCondividere) {
      navigator.share({ files: [b.file], title: 'Backup Palestra' })
        .then(() => { toast('Backup condiviso'); return segnaBackup(); })
        .catch((e) => {
          if (e && e.name === 'AbortError') return;     // hai chiuso tu il menu
          scaricaFile(b.nome, b.json);
          toast('Backup scaricato');
          return segnaBackup();
        })
        .then(() => preparaBackup());
      return;
    }
    scaricaFile(b.nome, b.json);
    toast('Backup scaricato');
    segnaBackup().then(() => preparaBackup());
  }

  function doImport(file) {
    const reader = new FileReader();
    reader.onload = () => {
      let data;
      try { data = JSON.parse(reader.result); }
      catch (e) { toast('File JSON non valido', true); return; }
      const mode = confirm('OK = sostituisci tutti i dati con il backup.\nAnnulla = unisci il backup a quello che c e gia.')
        ? 'replace' : 'merge';
      DB.importAll(data, mode)
        .then((n) => { toast('Importati ' + n.sessions + ' allenamenti e ' + n.sets + ' serie'); return refresh(); })
        .catch((e) => toast(e.message, true));
    };
    reader.readAsText(file);
  }

  /* ================= eventi ================= */

  function onSubmit(ev) {
    // I form rimasti (modifica serie, nuovo esercizio, battito) si gestiscono
    // da soli: qui non serve piu' intercettare la registrazione delle serie.
    void ev;
  }

  function onClick(ev) {
    const tab = ev.target.closest('#pick-tabs button[data-tab]');
    if (tab) {
      state.pick.tab = tab.dataset.tab;
      state.pick.scroll = 0;
      memSave();
      $$('#pick-tabs button').forEach((b) => b.classList.toggle('on', b === tab));
      $('#pick-filters').innerHTML = '';
      renderPickList(false);
      return;
    }
    const pickLi = ev.target.closest('#ex-pick li[data-pick]');
    if (pickLi && pickHandler) { const fn = pickHandler; closeModal(); fn(pickLi.dataset.pick); return; }
    const catLi = ev.target.closest('#ex-pick li[data-cat]');
    if (catLi && !ev.target.closest('[data-act="cat-detail"]')) {
      const fn = pickHandler;
      ensureExerciseFromCatalog(catLi.dataset.cat).then((ex) => { closeModal(); if (fn) fn(ex.id); else render(); })
        .catch((e) => toast(e.message, true));
      return;
    }

    const t = ev.target.closest('[data-act]');
    if (!t) return;
    const act = t.dataset.act;
    const id = t.dataset.id;

    switch (act) {
      case 'open-log':
        Rest.unlock();
        openLog(id);
        break;
      case 'close-log':
        state.logExId = null;
        closeModal();
        break;
      case 'log-next':
        openLog(id);
        break;
      case 'rest-toggle':
        Rest.unlock();
        if (Rest.running()) Rest.stop(); else Rest.start(recuperoDi(state.logExId));
        break;
      case 'ex-swap':
        Catalog.load().then(() => cambiaModal(id)).catch((e) => toast(e.message, true));
        break;
      case 'swap-to':
        cambiaCon(t.dataset.ex, id);
        break;
      case 'misure-salva':
        salvaMisure();
        break;
      case 'salute-aggiorna':
        toast('Leggo da Salute\u2026');
        caricaSalute(true);
        break;
      case 'go-view':
        go(t.dataset.view);
        break;
      case 'man-group':
        state.man = manVuoto({ g: id, eq: state.man.eq });
        render(); window.scrollTo(0, 0);
        break;
      case 'man-fav':
        state.man = manVuoto({ fav: id, eq: state.man.eq });
        render(); window.scrollTo(0, 0);
        break;
      case 'man-back':
        state.man = manVuoto({ eq: state.man.eq });
        render(); window.scrollTo(0, 0);
        break;
      case 'man-eq':
        // toccare di nuovo l'attrezzo acceso lo spegne
        state.man.eq = state.man.eq === t.dataset.v ? '' : t.dataset.v; state.man.max = 40; manAggiorna();
        break;
      case 'man-mu':
        state.man.mu = t.dataset.v; state.man.max = 40; manAggiorna();
        break;
      case 'man-tutti':
        state.man.fav = 'tutti'; render(); window.scrollTo(0, 0);
        break;
      case 'man-pulisci':
        state.man = manVuoto({ eq: '' }); render(); window.scrollTo(0, 0);
        break;
      case 'sel-toggle':
        selToggle(id, t);
        break;
      case 'sel-salva':
        selSalva();
        break;
      case 'sel-annulla':
        if (state.scelta.ids.length && !confirm('Lasciare perdere gli esercizi scelti?')) break;
        state.scelta = null; go('schede');
        break;
      case 'nome-rapido':
        $('#scheda-nome').value = t.dataset.v;
        break;
      case 'scheda-avanti':
        iniziaScelta($('#scheda-nome').value.trim(), null);
        break;
      case 'item-serie': {
        const r = state.routines.filter((x) => x.id === id)[0];
        const it = r.items[Number(t.dataset.i)];
        it.sets = Math.max(1, Math.min(12, (Number(it.sets) || 3) + Number(t.dataset.d)));
        DB.put('routines', r).then(render);
        break;
      }
      case 'man-more':
        state.man.max += 40; manAggiorna();
        break;
      case 'man-open':
        pickHandler = null;
        if (/^mio:/.test(id)) openLog(id.slice(4));     // creato a mano: non c'e' una scheda da mostrare
        else catalogDetailModal(id, false, true);
        break;
      case 'man-log':
        Rest.unlock();
        ensureExerciseFromCatalog(id).then((ex) => { render(); openLog(ex.id); }).catch((e) => toast(e.message, true));
        break;
      case 'man-routine':
        scegliScheda(id);
        break;
      case 'man-to-routine':
        ensureExerciseFromCatalog(t.dataset.cat).then((ex) => addExerciseToRoutine(id, ex.id))
          .then(() => { closeModal(); toast('Aggiunto alla scheda'); }).catch((e) => toast(e.message, true));
        break;
      case 'man-star': {
        const p = preferiti();
        const nuovi = p.indexOf(id) === -1 ? p.concat(id) : p.filter((x) => x !== id);
        DB.saveSettings({ preferiti: nuovi }).then((s) => { state.settings = s; catalogDetailModal(id, false, true); manAggiorna(); });
        break;
      }
      case 'piani':
        state.piano = {};
        pianiModal();
        break;
      case 'piani-set':
        state.piano[t.dataset.k] = t.dataset.v;
        pianiModal();
        $('#modal-card').scrollTop = 0;
        break;
      case 'piani-back': {
        const P = state.piano;
        if (P.level) delete P.level; else if (P.place) delete P.place; else delete P.goal;
        pianiModal();
        break;
      }
      case 'piani-crea':
        t.disabled = true;
        creaPiano();
        break;
      case 'step':
        stepValue(t.dataset.f, Number(t.dataset.d));
        break;
      case 'edit-num':
        if (!ev.target.closest('.num-input')) editNum(t.dataset.f);
        break;
      case 'set-rpe':
        state.logDraft.rpe = t.dataset.v === '' ? null : Number(t.dataset.v);
        $$('[data-act="set-rpe"]').forEach((b) => b.classList.toggle('on', b === t));
        break;
      case 'log-save':
        saveLogSet();
        break;
      case 'filter-muscle':
        state.muscleFilter = t.dataset.muscle || '';
        memSave();
        render();
        break;
      case 'resume-session':
        DB.reopenSession(id).then(() => { toast('Allenamento ripreso'); return refresh(); });
        break;
      case 'hr-options':
        hrOptionsModal();
        break;
      case 'session-share':
        condividiModal(id);
        break;
      case 'hr-paste':
        incollaDalWatch();
        break;
      case 'hr-paste-go':
        importaBattito($('#hr-paste').value);
        break;
      case 'share-other':
        if (!Native.send({ type: 'share', text: testoDaCondividere })) navigator.share({ text: testoDaCondividere }).catch(() => {});
        break;
      case 'hr-fetch':
        prendiBattito(id);
        break;
      case 'watch-start':
        if (state.session) {
          Native.send({ type: 'start', id: state.session.id, startedAt: state.session.startedAt, name: state.session.name, hrMax: hrMassimo(), force: true });
          closeModal();
          toast('Avvio sul Watch\u2026');
        }
        break;
      case 'music':
        Native.send({ type: 'music' });
        break;
      case 'share-copy':
        copiaTesto(testoDaCondividere);
        break;
      case 'test-sound': {
        const r = Rest.test();
        const out = $('#test-out');
        if (out) {
          out.className = 'test-out';
          out.textContent =
            'Suono: ' + (r.suono ? 'inviato' : 'spento nelle impostazioni') + '\n' +
            'Audio: ' + r.contesto + '\n' +
            'Categoria audio: ' + r.sessione + '\n' +
            'Vibrazione: ' + (r.vibrazione ? 'disponibile' : 'non disponibile su questo telefono') + '\n\n' +
            (r.suono
              ? 'Non hai sentito niente? Controlla l\u2019interruttore silenzioso sul lato del telefono e il volume. ' +
                'Se lo tieni sempre in silenzioso, scegli \u201cAnche col silenzioso\u201d qui sopra.'
              : '');
        }
        break;
      }
      case 'session-details':
        sessionDetailsModal();
        break;
      case 'start-free':
        DB.startSession({ name: 'Allenamento libero' }).then(() => { state.view = 'oggi'; HR.resetLive(); return refresh(); });
        break;
      case 'start-routine':
        Rest.unlock();
        trainFromRoutine(id, null);
        break;
      case 'routine-log':
        Rest.unlock();
        trainFromRoutine(id, t.dataset.ex);
        break;
      case 'routine-open':
        apriScheda(id);
        break;
      case 'routine-close':
        apriScheda(null);
        break;
      case 'routine-edit':
        state.routineEdit = state.routineEdit === id ? null : id;
        render();
        break;
      case 'end-session': {
        if (!confirm('Chiudere l\u2019allenamento?')) break;
        chiudiAllenamento();
        break;
      }
      case 'save-session-note':
        state.session.note = $('#session-note').value;
        DB.put('sessions', state.session).then(() => toast('Nota salvata'));
        break;
      case 'pick-exercise':
        pickExerciseModal((exId) => addExerciseToSession(exId).then(() => openLog(exId)));
        break;
      case 'pick-back':
        pickExerciseModal(pickHandler, pickTitle);
        break;
      case 'browse-catalog':
        state.pick.tab = 'catalog';
        pickExerciseModal(null, 'Catalogo esercizi');
        break;
      case 'cat-detail':
        // prima di aprire il dettaglio fisso la posizione nella lista
        if ($('#ex-pick')) { state.pick.scroll = $('#ex-pick').scrollTop; memSave(); }
        catalogDetailModal(id, !!pickHandler || !!$('#pick-list'));
        break;
      case 'cat-add': {
        const fn = pickHandler;
        ensureExerciseFromCatalog(id).then((ex) => {
          closeModal();
          if (fn) return fn(ex.id);
          toast('Aggiunto ai tuoi esercizi');
          return render();
        }).catch((e) => toast(e.message, true));
        break;
      }
      case 'ex-detail':
        exerciseDetailModal(id);
        break;
      case 'remove-ex':
        if (state.sets.some((s) => s.exerciseId === id)) { toast('Ha gi\u00e0 delle serie: cancellale prima', true); break; }
        state.session.plan = (state.session.plan || []).filter((p) => p.exerciseId !== id);
        DB.put('sessions', state.session).then(refresh);
        break;
      case 'edit-set':
        editSetModal(id);
        break;
      case 'del-set':
        DB.deleteSet(id).then(() => { closeModal(); toast('Serie eliminata'); return refresh(); });
        break;
      case 'routine-new':
        nuovaScheda();
        break;
      case 'routine-rename': {
        const r = state.routines.filter((x) => x.id === id)[0];
        const name = prompt('Nome della scheda', r.name);
        if (!name) break;
        r.name = name;
        DB.put('routines', r).then(() => loadCore()).then(render);
        break;
      }
      case 'routine-del':
        if (!confirm('Eliminare la scheda? Gli allenamenti registrati restano.')) break;
        DB.del('routines', id).then(() => loadCore()).then(() => apriScheda(null));
        break;
      case 'routine-add-ex':
        iniziaScelta(state.routines.filter((x) => x.id === id)[0].name, id);
        break;
      case 'item-up':
      case 'item-down':
      case 'item-del': {
        const r = state.routines.filter((x) => x.id === id)[0];
        const i = Number(t.dataset.i);
        if (act === 'item-del') r.items.splice(i, 1);
        else {
          const j = act === 'item-up' ? i - 1 : i + 1;
          if (j < 0 || j >= r.items.length) break;
          const tmp = r.items[i]; r.items[i] = r.items[j]; r.items[j] = tmp;
        }
        DB.put('routines', r).then(() => loadCore()).then(render);
        break;
      }
      case 'session-del':
        if (!confirm('Eliminare questo allenamento e tutte le sue serie?')) break;
        DB.deleteSession(id).then(() => { toast('Allenamento eliminato'); return refresh(); });
        break;
      case 'progress-metric':
        state.progressMetric = t.dataset.metric;
        render();
        break;
      case 'exercise-new':
        newExerciseModal();
        break;
      case 'man-crea':
        newExerciseModal((exId) => {
          if (state.scelta) state.scelta.ids.push('mio:' + exId);
          state.man = manVuoto({ fav: 'miei' });
          render();
        });
        break;
      case 'exercise-archive': {
        const ex = state.exMap[id];
        if (!confirm('Archiviare "' + ex.name + '"? Sparisce dalle liste, lo storico resta.')) break;
        ex.archived = true;
        DB.put('exercises', ex).then(() => loadCore()).then(render);
        break;
      }
      case 'hr-connect': hrConnect(); break;
      case 'hr-disconnect': HR.disconnect(); render(); break;
      case 'hr-manual': hrManualModal(); break;
      case 'hr-help': hrHelpModal(); break;
      case 'hr-import': $('#hr-file').click(); break;
      case 'export': doExport(); break;
      case 'import': $('#import-file').click(); break;
      case 'wipe':
        if (!confirm('Cancellare TUTTO (esercizi, schede, allenamenti)? Non si torna indietro.')) break;
        if (!confirm('Sicuro? Esporta un backup prima, se non l\u2019hai fatto.')) break;
        DB.clearAll().then(() => SEED.ensure()).then(() => { toast('Dati cancellati'); return refresh(); });
        break;
      default: break;
    }
  }

  function onChange(ev) {
    const t = ev.target;
    if (t.id === 'import-file' && t.files && t.files[0]) { doImport(t.files[0]); t.value = ''; return; }
    if (t.id === 'hr-file' && t.files && t.files[0]) { doHrImport(t.files[0]); t.value = ''; return; }
    const act = t.dataset ? t.dataset.act : null;
    if (!act) return;
    if (act === 'pick-filter') {
      state.pick.muscle = $('#f-muscle') ? $('#f-muscle').value : '';
      state.pick.eq = $('#f-eq') ? $('#f-eq').value : '';
      state.pick.scroll = 0;
      memSave();
      renderPickList(false);
      return;
    }
    if (act === 'item-rest') {
      const r = state.routines.filter((x) => x.id === t.dataset.id)[0];
      r.items[Number(t.dataset.i)].rest = Number(t.value) || null;
      DB.put('routines', r);
      return;
    }
    if (act === 'item-reps') {
      const r = state.routines.filter((x) => x.id === t.dataset.id)[0];
      r.items[Number(t.dataset.i)].reps = t.value;
      DB.put('routines', r);
      return;
    }
    if (act === 'progress-ex') { state.progressEx = t.value; renderProgressInto(); return; }
    const patch = {};
    if (act === 'set-rest') patch.restSeconds = Math.max(10, Math.min(600, Number(t.value) || 120));
    else if (act === 'set-sound') patch.sound = t.checked;
    else if (act === 'set-vibrate') patch.vibrate = t.checked;
    else if (act === 'set-autorest') patch.autoRest = t.checked;
    else if (act === 'set-age') patch.age = Number(t.value) || null;
    else if (act === 'set-step') patch.weightStep = Number(t.value) || 2.5;
    else if (act === 'set-soundmode') patch.soundMode = t.value;
    else if (act === 'set-autoclose') patch.autoCloseMinutes = Number(t.value) || 15;
    else if (act === 'set-textsize') { patch.textSize = t.value; applicaTesto(t.value); }
    else if (act === 'set-awake') {
      patch.screenAwake = t.value;
      state.settings.screenAwake = t.value;
      Awake.aggiorna();
      setTimeout(() => { const b = $('#awake-stato'); if (b) b.textContent = Awake.stato(); }, 400);
    }
    else if (act === 'log-warmup') {
      state.logDraft.warmup = t.checked;
      renderLog();
      return;
    }
    else return;
    DB.saveSettings(patch).then((s) => { state.settings = s; toast('Salvato'); });
  }

  // Misura del testo: la salvo anche in localStorage perche' index.html la
  // applichi prima di disegnare la pagina, senza il salto all'avvio.
  function applicaTesto(v) {
    const val = v || 'grande';
    document.documentElement.dataset.testo = val;
    try { localStorage.setItem('palestra-testo', val); } catch (e) { /* niente */ }
  }

  /* ================= avvio ================= */

  // Aggancia le foto del catalogo agli esercizi creati dal seed.
  // Sistema gli esercizi salvati dal catalogo: foto mancanti, e nome
  // inglese sostituito da quello italiano. Un nome cambiato a mano non si
  // tocca: si aggiorna solo se e' ancora identico all'originale inglese.
  function backfillImages() {
    const updated = [];
    state.exercises.forEach((e) => {
      if (!e.catalogId) return;
      const it = Catalog.get(e.catalogId);
      if (!it) return;
      let cambiato = false;
      if (!e.img && it.img && it.img.length) { e.img = it.img[0]; cambiato = true; }
      if (it.en && e.name === it.en && it.n !== it.en) { e.name = it.n; cambiato = true; }
      if (cambiato) updated.push(e);
    });
    if (!updated.length) return Promise.resolve(false);
    return DB.putMany('exercises', updated).then(() => true);
  }

  function init() {
    memLoad();
    try {
      if (sessionStorage.getItem('palestra-aggiornata')) {
        sessionStorage.removeItem('palestra-aggiornata');
        setTimeout(() => toast('App aggiornata all\u2019ultima versione'), 600);
      }
    } catch (e) { /* pazienza */ }
    // Foto non raggiungibile (offline, CDN bloccato): metto l'icona al posto
    // dell'immagine rotta. L'evento error non risale, serve la fase di cattura.
    document.addEventListener('error', (ev) => {
      const t = ev.target;
      if (!t || t.tagName !== 'IMG') return;
      if (!t.classList.contains('ex-thumb') && !t.closest('#ex-pick')) return;
      const span = document.createElement('span');
      // Nel catalogo la miniatura ha una misura sua, nella lista un'altra.
      span.className = t.closest('#ex-pick') ? 'ph' : 'ex-thumb ph';
      span.innerHTML = '<svg class="ico" aria-hidden="true"><use href="#i-dumbbell"/></svg>';
      t.replaceWith(span);
    }, true);

    // iOS sospende l'audio quando vuole: ogni tocco lo rianima, cosi' il bip
    // di fine recupero trova il contesto pronto.
    document.addEventListener('pointerdown', () => Rest.unlock(), { passive: true });

    // Chiedo al browser di non cancellare i dati per fare spazio.
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } catch (e) { /* non supportato */ }

    document.addEventListener('click', onClick);
    document.addEventListener('submit', onSubmit);
    document.addEventListener('change', onChange);
    document.addEventListener('input', debounce(() => {
      const q = $('#man-q');
      if (!q || q.value === state.man.q) return;
      state.man.q = q.value; state.man.max = 40;
      manAggiorna();
    }, 180));

    $('#tabbar').addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-view]');
      if (!b) return;
      Rest.unlock();
      // Toccare Schede quando sei gia' in Schede riporta all'elenco.
      if (b.dataset.view === 'schede' && state.view === 'schede' && state.routineOpen) apriScheda(null);
      // Lo stesso per il Manuale: si torna ai muscoli.
      else if (b.dataset.view === 'manuale' && state.view === 'manuale') {
        state.man = manVuoto();
        render(); window.scrollTo(0, 0);
      } else go(b.dataset.view);
    });

    $('#modal-close').addEventListener('click', () => { pickHandler = null; pickTitle = null; closeModal(); });
    $('#modal-backdrop').addEventListener('click', () => { pickHandler = null; pickTitle = null; closeModal(); });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { pickHandler = null; pickTitle = null; closeModal(); } });

    $('#rest-skip').addEventListener('click', () => Rest.stop());
    $$('#rest-bar .rest-adj').forEach((b) => b.addEventListener('click', () => Rest.adjust(Number(b.dataset.adj))));

    // Durata e totali si aggiornano da soli mentre ti alleni.
    setInterval(() => {
      if (document.hidden) return;
      const line = $('#session-stats');
      if (line && state.session) line.textContent = sessionStatsLine();
      // Se resti fermo troppo a lungo l'allenamento si chiude da solo.
      if (state.session) {
        if (Date.now() - lastActivity(state.session, state.sets) > closeLimit(state.sets)) daPolso(false).then(refresh);
      }
    }, 30000);

    return DB.open()
      .then(() => SEED.ensure())
      .then(() => daPolso(true))      // prima di decidere se l'allenamento e' fermo
      .then(() => refresh())
      .then(() => {
        // Il catalogo si carica in sottofondo: serve per foto e ricerca.
        // Caricato il catalogo ridisegno comunque: una foto che non era
        // arrivata alla prima passata (rete lenta) ha cosi' un'altra occasione.
        Catalog.load()
          .then(() => backfillImages())
          .then((changed) => (changed ? loadCore() : null))
          .then(() => render())
          .catch(() => { /* offline la prima volta: pazienza, riprova dopo */ });
      })
      .catch((e) => {
        $('#view').innerHTML = '<p class="empty">Il database locale non \u00e8 disponibile: ' + esc(e.message) +
          '<br><br>Succede in navigazione privata o se il browser blocca i dati dei siti.</p>';
      });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  return { state, refresh, go };
})();

/* Service worker: installabile, utilizzabile senza rete, e aggiornato.
 *
 * Il telefono scarica la versione nuova in sottofondo. Quando e' pronta
 * la pagina si ricarica una volta sola, cosi' non resti sulla vecchia
 * finche' non chiudi l'app a mano. Se stai registrando una serie aspetta
 * che chiudi il pannello: niente ricariche a meta' esercizio. */
if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
  const gia = !!navigator.serviceWorker.controller;   // prima installazione: non ricaricare
  let ricaricata = false;

  const ricarica = () => {
    if (ricaricata) return;
    const modale = document.getElementById('modal-root');
    if (modale && !modale.hidden) { setTimeout(ricarica, 1000); return; }
    ricaricata = true;
    try { sessionStorage.setItem('palestra-aggiornata', '1'); } catch (e) { /* pazienza */ }
    location.reload();
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => { if (gia) ricarica(); });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      // Controllo gli aggiornamenti ogni volta che torni sull'app, non solo
      // all'avvio: un'app lasciata aperta in sottofondo resterebbe vecchia.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    }).catch(() => { /* niente offline, pazienza */ });
  });
}
