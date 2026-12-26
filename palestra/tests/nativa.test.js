// L'app dentro l'app per iPhone: il ponte con Swift e' simulato qui, con un
// finto window.webkit.messageHandlers.palestra che registra i messaggi e
// risponde alle domande (i battiti di Salute) come farebbe l'app vera.
const { chromium } = require('playwright');
let bad = 0;
const check = (n, c, x) => { if (!c) bad++; console.log((c ? '  ok  ' : ' FAIL ') + n + (x ? ' — ' + x : '')); };
const URL = process.env.PALESTRA_URL || 'http://127.0.0.1:8777/index.html';

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const errs = [];

  console.log('\n== nel browser normale ==');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'it-IT' });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(URL, { waitUntil: 'networkidle' });
    await p.waitForTimeout(1200);
    check('il pulsante Musica non si vede', !(await p.locator('[data-act="music"]').isVisible()));
    check('nessuna classe "nativa"', !(await p.evaluate(() => document.documentElement.classList.contains('nativa'))));
    await ctx.close();
  }

  console.log('\n== dentro l app per iPhone ==');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'it-IT' });
  await ctx.addInitScript(() => {
    window.__msg = [];
    window.__salute = null;      // funzione (from, to) => [[t, bpm]]
    window.webkit = { messageHandlers: { palestra: { postMessage: (m) => {
      window.__msg.push(JSON.parse(JSON.stringify(m)));
      if (m.type === 'request' && m.what === 'wrist') {
        window.__polso = JSON.parse(sessionStorage.getItem('polso') || '[]');
        setTimeout(() => Native.reply(m.id, { sets: window.__polso }), 20);
      }
      if (m.type === 'wristAck') sessionStorage.setItem('polso', JSON.stringify(window.__polso.filter((x) => m.ids.indexOf(x.id) === -1)));
      if (m.type === 'request' && m.what === 'heartRate') {
        setTimeout(() => {
          const s = window.__salute ? window.__salute(m.payload.from, m.payload.to) : [];
          Native.reply(m.id, { samples: s });
        }, 50);
      }
    } } } };
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('dialog', (d) => d.accept());
  await p.goto(URL, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1500);
  const msg = (type) => p.evaluate((t) => window.__msg.filter((m) => m.type === t), type);

  check('il pulsante Musica si vede', await p.locator('[data-act="music"]').isVisible());
  await p.locator('[data-act="music"]').click();
  check('Musica apre il pannello nativo', (await msg('music')).length === 1);
  check('lo schermo acceso lo gestisce iOS', (await msg('awake')).length >= 1);
  check('niente video per tenere acceso lo schermo', (await p.locator('video.sveglia').count()) === 0);

  // due esercizi, due serie ciascuno
  await p.locator('.ex-row').nth(0).click(); await p.waitForTimeout(500);
  await p.locator('[data-act="log-save"]').click(); await p.waitForTimeout(900);
  const start = await msg('start');
  check('alla prima serie l allenamento parte sul Watch', start.length === 1 && !!start[0].startedAt && start[0].hrMax === 190, JSON.stringify(start[0] || {}));
  check('e chiede i battiti gia arrivati', (await msg('sync')).length === 1);

  // il Watch manda il battito in diretta
  await p.evaluate(() => {
    const ora = Date.now();
    HR.nativeSamples([[ora - 20000, 98], [ora - 10000, 121], [ora - 3000, 144], [ora - 1000, 139]]);
  });
  await p.waitForTimeout(2200);
  await p.evaluate(() => HR.nativeSample(131, Date.now()));
  await p.waitForTimeout(300);
  const tag = await p.locator('#modal-body .sets .tag.hr').first().innerText().catch(() => '');
  check('sulla serie compare il picco del battito', /144/.test(tag), tag);
  check('il cuore in alto e in diretta', (await p.locator('.hr-chip.live').count()) === 1);

  await p.locator('[data-act="log-save"]').click(); await p.waitForTimeout(1100);
  await p.locator('[data-act="close-log"]').click(); await p.waitForTimeout(400);
  await p.locator('.ex-row').nth(1).click(); await p.waitForTimeout(500);
  await p.locator('[data-act="log-save"]').click(); await p.waitForTimeout(1100);
  await p.locator('[data-act="log-save"]').click(); await p.waitForTimeout(700);
  await p.locator('[data-act="close-log"]').click(); await p.waitForTimeout(400);
  check('il Watch e avvisato una volta sola', (await msg('start')).length === 1);

  await p.locator('[data-act="end-session"]').click();
  await p.waitForTimeout(1500);
  check('a fine allenamento chiede i battiti a Salute', (await p.evaluate(() => window.__msg.filter((m) => m.what === 'heartRate').length)) === 1);
  check('e chiude l allenamento sul Watch', (await msg('end')).length === 1);
  check('Salute vuota: resta il battito arrivato in diretta', await p.evaluate(async () => {
    const s = (await DB.listSessions())[0];
    return !!(s.hr && s.hr.src === 'watch-live' && s.hr.max === 144);
  }));

  // Per provare i picchi serve un allenamento vero: sposto le serie a tre
  // minuti l'una dall'altra, tolgo il battito e lo riprendo da Salute, dove
  // e' a 100 e sale a 150-165 su ogni serie.
  await p.evaluate(async () => {
    const s = (await DB.listSessions())[0];
    const sets = (await DB.setsOfSession(s.id)).sort((a, b) => a.ts - b.ts);
    const fine = Date.now() - 60000;
    s.startedAt = fine - 15 * 60000;
    s.endedAt = fine;
    delete s.hr;
    await DB.put('sessions', s);
    for (let i = 0; i < sets.length; i++) {
      sets[i].ts = fine - (sets.length - i) * 180000;
      await DB.put('sets', sets[i]);
    }
    const picchi = [150, 155, 160, 165];
    window.__salute = (from, to) => {
      const out = [];
      for (let t = from; t <= to; t += 2000) {
        let v = 100;
        sets.forEach((x, i) => { if (t >= x.ts - 6000 && t <= x.ts + 8000) v = picchi[i] - 8 + (t >= x.ts ? 8 : 0); });
        out.push([t, v]);
      }
      return out;
    };
  });
  await p.locator('#tabbar button[data-view="storico"]').click();
  await p.waitForTimeout(1000);
  const btn = p.locator('#storico-box [data-act="hr-fetch"]');
  check('allenamento senza battito: c e "Prendi il battito dal Watch"', (await btn.count()) === 1);
  await btn.click();
  await p.waitForTimeout(1500);
  check('il battito arriva', /aggiunto/.test(await p.locator('#toast').innerText()), await p.locator('#toast').innerText());

  await p.locator('#tabbar button[data-view="storico"]').click();
  await p.waitForTimeout(1000);
  check('c e il grafico grande con le serie', (await p.locator('.chart.hr.tall').count()) === 1);
  check('una fascia per esercizio', (await p.locator('.chart.hr .band').count()) === 2);
  check('un punto per ogni serie', (await p.locator('.chart.hr .mark').count()) === 4);
  const leg = (await p.locator('.hr-legend').innerText()).replace(/\s+/g, ' ');
  check('legenda: picco del primo esercizio 155', /1 .*155/.test(leg), leg);
  check('legenda: picco del secondo esercizio 165', /2 .*165/.test(leg), leg);
  const righe = await p.locator('.hr-sets').allInnerTexts();
  check('sotto ogni esercizio i picchi delle serie', righe.length === 2 && /150 · 155/.test(righe[0]) && /160 · 165/.test(righe[1]), JSON.stringify(righe));
  await p.screenshot({ path: require('os').tmpdir() + '/palestra-shots/N1-grafico.png', fullPage: true });

  await p.locator('[data-act="session-share"]').first().click();
  await p.waitForTimeout(1200);
  const testo = await p.locator('.share-preview').innerText();
  check('nel messaggio per il personal i picchi per esercizio', /battito 150 · 155/.test(testo) && /battito 160 · 165/.test(testo), testo.split('\n').filter((l) => /battito/i.test(l)).join(' | '));
  await p.locator('[data-act="share-other"]').click();
  check('"Altre app" usa il menu di iOS', (await msg('share')).length === 1);
  await p.locator('#modal-close').click();

  console.log('\n== il Watch non parte: si dice perche ==');
  await p.evaluate(() => { window.__msg = []; });
  await p.locator('#tabbar button[data-view="oggi"]').click(); await p.waitForTimeout(400);
  await p.locator('.ex-row').nth(0).click(); await p.waitForTimeout(500);
  await p.locator('[data-act="log-save"]').click(); await p.waitForTimeout(900);
  const rec = await msg('rest');
  check('il recupero va anche al Watch', rec.length === 1 && rec[0].until > Date.now(), JSON.stringify(rec));
  await p.evaluate(() => Native.restUntil(Date.now() + 300000));
  await p.waitForTimeout(300);
  check('+30 dal Watch: la pagina segue', /^0?(5:00|4:5\d)$/.test(await p.locator('#rest-time').textContent()), await p.locator('#rest-time').textContent());
  check('e non glielo rimanda', (await msg('rest')).length === 1);
  await p.evaluate(() => Native.status({ watch: 'non installata', detail: 'prova' }));
  await p.waitForTimeout(200);
  check('avviso: non installata', /non .* installata sul Watch/.test(await p.locator('#toast').innerText()));
  await p.locator('[data-act="close-log"]').click(); await p.waitForTimeout(400);
  await p.locator('#rest-skip').click(); await p.waitForTimeout(200);
  check('saltato il recupero, si ferma anche sul Watch', (await msg('restStop')).length === 1);
  await p.locator('[data-act="hr-options"]').first().click(); await p.waitForTimeout(400);
  const spiega = await p.locator('#modal-body').innerText();
  check('il cuore spiega cosa fare', /tocca Installa/.test(spiega) && /prova/.test(spiega), spiega.slice(0, 160));
  await p.locator('#modal-close').click(); await p.waitForTimeout(300);

  console.log('\n== Termina toccato sul Watch ==');
  check('prima l allenamento e aperto', (await p.locator('.session-bar:not(.resume)').count()) === 1);
  await p.evaluate(() => Native.endFromWatch());
  await p.waitForTimeout(1500);
  check('si chiude e si salva anche sull iPhone', (await p.locator('.session-bar:not(.resume)').count()) === 0 && /salvato/i.test(await p.locator('#toast').innerText()));

  console.log('\n== serie registrate dal polso ==');
  await p.evaluate(async () => {
    window.__msg = [];
    const r = (await DB.listRoutines()).filter((x) => x.name === 'Gambe')[0];
    r.items = [Object.assign(r.items[4], { sets: 3, rest: 60, reps: '8-10' }), Object.assign(r.items[0], { sets: 2 })];
    await DB.put('routines', r);
    const s = await DB.startSession({ name: 'vecchio' });
    const t = Date.now() - 7 * 86400000; let i = 0;
    for (const w of [110, 130, 150]) {
      const x = await DB.addSet({ sessionId: s.id, exerciseId: r.items[0].exerciseId, weight: w, reps: 10 });
      x.ts = t + (i++) * 1000; await DB.put('sets', x);
    }
    s.startedAt = t; s.endedAt = t + 3600000; await DB.put('sessions', s);
  });
  await p.reload(); await p.waitForTimeout(1800);
  await p.locator('#tabbar button[data-view="schede"]').click(); await p.waitForTimeout(400);
  await p.locator('[data-act="routine-open"]:has-text("Gambe")').first().click(); await p.waitForTimeout(400);
  await p.locator('[data-act="start-routine"]').first().click(); await p.waitForTimeout(1200);
  const piano = async () => { const l = (await msg('plan')).filter((m) => m.plan); return JSON.parse(l[l.length - 1].plan); };
  const pl = await piano();
  check('il programma arriva al Watch con la piramide', JSON.stringify(pl.ex[0].next) === '[[110,10],[130,10],[150,10]]' && pl.ex[0].rest === 60 && pl.cur === pl.ex[0].id, JSON.stringify(pl.ex[0]));
  await p.locator('[data-act="step"][data-f="weight"][data-d="1"]').click(); await p.waitForTimeout(300);
  check('peso cambiato sul telefono: lo sa anche il Watch', (await piano()).ex[0].next.map((x) => x[0]).join() === '112.5,132.5,152.5', JSON.stringify((await piano()).ex[0].next));
  const manda = (lista) => p.evaluate((l) => { sessionStorage.setItem('polso', JSON.stringify(l)); Native.wrist(); }, lista);
  const una = (id, ex, w, t) => ({ id: 'polso-' + id, session: pl.session, ex, w, r: 10, t });
  await manda([una('a', pl.ex[0].id, 115, Date.now())]); await p.waitForTimeout(900);
  const serie = () => p.evaluate((s) => DB.setsOfSession(s).then((l) => l.map((x) => x.weight).join()), pl.session);
  check('la serie del polso e scritta', (await serie()) === '115' && /1\/3/.test(await p.locator('#modal-body').innerText()), await serie());
  check('confermata all app', (await msg('wristAck'))[0].ids[0] === 'polso-a');
  check('parte il recupero di quell esercizio', /^0?(1:00|0:5\d)$/.test(await p.locator('#rest-time').textContent()), await p.locator('#rest-time').textContent());
  const p2 = await piano();
  check('il Watch sa che e scritta, e il resto della piramide sale', p2.ids[0] === 'polso-a' && p2.ex[0].done === 1 && p2.ex[0].next[0][0] === 135, JSON.stringify(p2));
  await manda([una('a', pl.ex[0].id, 115, Date.now())]); await p.waitForTimeout(700);
  check('consegna doppia, serie una sola', (await serie()) === '115', await serie());

  // Telefono bloccato 40 minuti: l'app web si riapre e trova le serie e la fine.
  await p.evaluate(async (d) => {
    const m = Date.now(), min = 60000;
    const s = await DB.get('sessions', d.session); s.startedAt = m - 50 * min; await DB.put('sessions', s);
    const a = await DB.get('sets', 'polso-a'); a.ts = m - 45 * min; await DB.put('sets', a);
    const q = (id, ex, w, t) => ({ id: 'polso-' + id, session: d.session, ex, w, r: 8, t });
    sessionStorage.setItem('polso', JSON.stringify([q('b', d.e1, 135, m - 30 * min), q('c', d.e2, 80, m - 2 * min)]));
  }, { session: pl.session, e1: pl.ex[0].id, e2: pl.ex[1].id });
  await p.reload(); await p.waitForTimeout(1800);
  check('serie arrivate tardi: scritte, e l allenamento resta aperto', (await serie()) === '115,135,80' && (await p.locator('.session-bar:not(.resume)').count()) === 1, await serie());
  // gli allenamenti delle prove prima sono cominciati dopo questo: via
  await p.evaluate(async (id) => { for (const s of await DB.listSessions()) if (s.id !== id) await DB.deleteSession(s.id); }, pl.session);
  const fineT = await p.evaluate((s) => { const t = Date.now() - 60000; sessionStorage.setItem('polso', JSON.stringify([{ id: 'fine-1', session: s, end: true, t }])); Native.wrist(); return t; }, pl.session);
  await p.waitForTimeout(1500);
  const fin = await p.evaluate((s) => DB.get('sessions', s).then((x) => x.endedAt), pl.session);
  check('Termina dal polso: vale l ora del polso, col riepilogo', fin === fineT && (await p.locator('.riepilogo').count()) === 1, String(fin - fineT));
  check('al Watch il programma sparisce', (await msg('plan')).slice(-1)[0].plan === '');

  console.log('\n== scheda avviata dal Watch, telefono bloccato ==');
  await p.evaluate(() => { window.__msg = []; });
  await p.reload(); await p.waitForTimeout(1800);
  const sch = JSON.parse((await msg('routines')).slice(-1)[0].routines);
  const gambe = sch.filter((r) => r.name === 'Gambe')[0];
  check('le schede arrivano al Watch con i pesi dell ultima volta', !!gambe && gambe.ex.length === 2 && gambe.ex[0].rest === 60 && gambe.ex[0].next.length === 3 && gambe.ex[0].next[0][0] === 115, JSON.stringify(gambe));
  const ses = await p.evaluate(async (g) => {
    const m = Date.now(), min = 60000, session = 'polso-prova';
    const q = (id, ex, w, t) => ({ id: 'polso-' + id, session, ex, w, r: 10, t });
    // un allenamento dimenticato aperto sul telefono
    const v = await DB.startSession({ name: 'dimenticato' }); v.startedAt = m - 60 * min; await DB.put('sessions', v);
    sessionStorage.setItem('polso', JSON.stringify([
      { id: 'avvio-1', session, start: true, routine: g.id, name: g.name, t: m - 40 * min },
      q('x1', g.ex[0].id, 115, m - 35 * min), q('x2', g.ex[0].id, 135, m - 3 * min)]));
    return { session, v: v.id };
  }, gambe);
  await p.reload(); await p.waitForTimeout(1800);
  const st = await p.evaluate(async (d) => {
    const a = await DB.activeSession(), v = await DB.get('sessions', d.v), l = await DB.setsOfSession(d.session);
    return { attiva: a && a.id, nome: a && a.name, piano: a && a.plan.length, vecchio: !!v.endedAt, serie: l.map((x) => x.weight).join() };
  }, ses);
  check('l allenamento nasce sul telefono con le sue serie', st.attiva === 'polso-prova' && st.nome === 'Gambe' && st.piano === 2 && st.serie === '115,135', JSON.stringify(st));
  check('quello dimenticato si chiude', st.vecchio);
  const pw = JSON.parse((await msg('plan')).slice(-1)[0].plan);
  check('e il Watch ritrova lo stesso allenamento', pw.session === 'polso-prova' && pw.ex[0].done === 2 && pw.ids.length === 2, JSON.stringify(pw.ex[0]));
  await p.evaluate((d) => { sessionStorage.setItem('polso', JSON.stringify([{ id: 'fine-2', session: d.session, end: true, t: Date.now() }])); Native.wrist(); }, ses);
  await p.waitForTimeout(1500);
  check('e si chiude dal polso', !(await p.evaluate(() => DB.activeSession())));

  console.log('\n== fine recupero ==');
  await p.evaluate(() => { window.__msg = []; });
  await p.locator('#tabbar button[data-view="impostazioni"]').click(); await p.waitForTimeout(600);
  const prova = p.locator('[data-act="test-sound"]');
  if (await prova.count()) {
    await prova.click(); await p.waitForTimeout(300);
    check('vibra il telefono e il polso', (await msg('buzz')).length === 1);
  }

  console.log('\n===== ' + (bad ? bad + ' FALLITI' : 'tutti passati') + ' =====');
  console.log(errs.length ? 'errori JS: ' + errs.slice(0, 5).join(' | ') : 'nessun errore JavaScript');
  await browser.close();
  process.exit(bad || errs.length ? 1 : 0);
})().catch((e) => { console.error('CRASH:', e.message); process.exit(2); });
