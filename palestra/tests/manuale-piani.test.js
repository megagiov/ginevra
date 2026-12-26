// Manuale per muscolo, piani pronti, allenamento guidato, pagina Salute.
const { chromium } = require('playwright');
let bad = 0;
const check = (n, c, x) => { if (!c) bad++; console.log((c ? '  ok  ' : ' FAIL ') + n + (x ? ' \u2014 ' + x : '')); };
const URL = process.env.PALESTRA_URL || 'http://127.0.0.1:8777/index.html';

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const errs = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'it-IT' });
  await ctx.addInitScript(() => {
    window.__msg = [];
    window.webkit = { messageHandlers: { palestra: { postMessage: (m) => {
      window.__msg.push(m);
      if (m.type !== 'request') return;
      const g = 86400000, ora = Date.now();
      const s = (n, f) => Array.from({ length: n }, (_, i) => [ora - (n - 1 - i) * g, f(i)]);
      setTimeout(() => Native.reply(m.id, m.what === 'healthSummary'
        ? { eta: 41, serie: { riposo: s(30, (i) => 60 + i % 4), peso: s(5, (i) => 82 - i / 2), passi: s(30, (i) => (i === 29 ? 100 : 8000)), sonno: s(20, () => 7.2) } }
        : { samples: [] }), 40);
    } } } };
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('dialog', (d) => d.accept());
  const click = async (q, ms) => { await p.locator(q).first().click(); await p.waitForTimeout(ms || 350); };
  const largo = () => p.evaluate(() => document.documentElement.scrollWidth);
  await p.goto(URL, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1500);

  console.log('\n== manuale ==');
  await click('#tabbar [data-view="manuale"]');
  check('14 gruppi da toccare', (await p.locator('[data-act="man-group"]').count()) === 14);
  await click('[data-act="man-group"][data-id="quadricipiti"]');
  const primi = (await p.locator('.man .ex-name').allInnerTexts()).slice(0, 12).join(' | ');
  check('gli esercizi comuni vengono prima', /squat con bilanciere|leg press|leg extension/i.test(primi), primi);
  await p.locator('#man-q').fill('bulgaro'); await p.waitForTimeout(500);
  check('la ricerca trova i nuovi', (await p.locator('.man .ex-row').count()) >= 3);
  check('senza foto si vede la figura', (await p.locator('.man .fig svg').count()) >= 3);
  await click('[data-act="man-open"]');
  check('la scheda mostra i muscoli davanti e dietro', (await p.locator('#modal-body .corpo-doppio svg').count()) === 2);
  await click('[data-act="man-star"]');
  await click('[data-act="man-routine"]');
  await click('[data-act="man-to-routine"]', 700);
  check('aggiunto a una scheda', /aggiunto/i.test(await p.locator('#toast').innerText()));
  await click('[data-act="man-back"]');
  await click('[data-act="man-fav"][data-id="pref"]');
  check('il preferito si ritrova', (await p.locator('.man .ex-row').count()) === 1);
  check('niente scroll orizzontale', (await largo()) <= 390);

  console.log('\n== ricerca: come si parla ==');
  const cerca = await p.evaluate(() => {
    const t = (q) => { const r = Catalog.find(q); return { n: r.items.length, circa: r.circa, primo: r.items[0] ? r.items[0].n : '', tutti: r.items.slice(0, 5).map((x) => x.n).join('|') }; };
    return { flessioni: t('flessioni'), scambio: t('petto manubri'), scambio2: t('manubri petto'), errore: t('bilancere'), errore2: t('trazzioni'), sing: t('bicipite'), niente: t('unicorno'), push: t('pushup'), panca: t('panca') };
  });
  check('flessioni trova i piegamenti', /^Piegamenti/.test(cerca.flessioni.primo), cerca.flessioni.tutti);
  check('l ordine delle parole non conta', cerca.scambio.tutti === cerca.scambio2.tutti && /manubri/i.test(cerca.scambio.primo), cerca.scambio.tutti);
  check('perdona gli errori', /bilanciere/i.test(cerca.errore.primo) && /trazioni/i.test(cerca.errore2.primo), cerca.errore.primo + ' / ' + cerca.errore2.primo);
  check('singolare, inglese, panca', cerca.sing.n > 50 && /piegamenti|push/i.test(cerca.push.primo) && /^Panca/.test(cerca.panca.primo));
  check('una parola inventata non trova niente', cerca.niente.n === 0);

  console.log('\n== prima l attrezzo, poi il muscolo ==');
  await click('#tabbar [data-view="manuale"]');
  await click('.attrezzo[data-v="Corpo libero"]');
  await click('[data-act="man-group"][data-id="petto"]');
  const soloCl = await p.locator('.man .ex-meta').allInnerTexts();
  check('restano solo quelli a corpo libero', soloCl.length > 15 && soloCl.every((x) => /Corpo libero/.test(x)), soloCl.length + '');

  console.log('\n== creare una scheda ==');
  await click('#tabbar [data-view="schede"]');
  await click('[data-act="routine-new"]');
  await click('.nomi .chip:has-text("Braccia")');
  await click('[data-act="scheda-avanti"]', 600);
  await p.locator('#man-q').fill('curl manubri'); await p.waitForTimeout(500);
  await p.locator('[data-act="sel-toggle"]').nth(0).click(); await p.locator('[data-act="sel-toggle"]').nth(1).click();
  await p.locator('#man-q').fill('dip'); await p.waitForTimeout(500);
  await p.locator('[data-act="sel-toggle"]').nth(0).click(); await p.locator('[data-act="sel-toggle"]').nth(1).click(); await p.locator('[data-act="sel-toggle"]').nth(1).click();
  const barra = await p.locator('#sel-barra').innerText();
  check('la barra conta gli scelti', /3 esercizi/.test(barra), barra);
  await click('#sel-barra', 1500);
  check('scheda salvata e aperta', /braccia/i.test(await p.locator('.scheda-title').innerText()) && (await p.locator('.mod-lista li').count()) === 3);
  await click('[data-act="item-serie"][data-d="1"]');
  await p.locator('[data-act="item-reps"]').first().selectOption('12-15'); await p.waitForTimeout(300);
  await click('[data-act="routine-edit"]');
  check('serie e ripetizioni cambiate', /4 × 12-15/.test(await p.locator('.ex-row .ex-last').first().innerText()), await p.locator('.ex-row .ex-last').first().innerText());
  await click('[data-act="routine-close"]');

  console.log('\n== piani: tutte le combinazioni esistono ==');
  const piani = await p.evaluate(() => {
    const guai = []; let n = 0;
    Plans.GOALS.forEach((g) => Plans.PLACES.forEach((l) => Plans.LEVELS.forEach((v) => {
      Plans.build(g.id, l.id, v.id).forEach((d) => {
        n++;
        if (d.items.length < Math.min(5, v.ex)) guai.push([g.id, l.id, v.id, d.name, d.items.length].join(' '));
        d.items.forEach((i) => { if (!Catalog.get(i.catalogId)) guai.push('manca ' + i.catalogId); });
      });
    })));
    return { n, guai };
  });
  check('esercizi validi e almeno 5 per giorno', !piani.guai.length, piani.n + ' giorni; ' + piani.guai.slice(0, 8).join(', '));

  console.log('\n== piano pronto e allenamento guidato ==');
  await click('#tabbar [data-view="schede"]');
  const prima = await p.locator('[data-act="routine-open"]').count();
  await click('[data-act="piani"]');
  await click('[data-v="petto"]'); await click('[data-v="palestra"]'); await click('[data-v="base"]', 600);
  await click('[data-act="piani-crea"]', 3000);
  check('tre schede in piu', (await p.locator('[data-act="routine-open"]').count()) === prima + 3);
  await click('[data-act="routine-open"]:has-text("Petto pesante")');
  check('durata e avanzamento', /5 esercizi \u00b7 15 serie/.test(await p.locator('.scheda-testa').innerText()), (await p.locator('.scheda-testa').innerText()).replace(/\s+/g, ' '));
  await click('[data-act="start-routine"]', 900);
  const box = async () => (await p.locator('.guida').innerText()).replace(/\s+/g, ' ');
  check('1 di 5, tre cerchi', /1 di 5/i.test(await box()) && (await p.locator('.cerchio').count()) >= 3, await box());
  const vecchio = await p.locator('#modal-title').innerText();
  await click('[data-act="ex-swap"]', 600);
  await click('[data-act="swap-to"]', 1200);
  const nuovo = await p.locator('#modal-title').innerText();
  check('Cambia mette un altro esercizio al suo posto', nuovo !== vecchio && /1 di 5/i.test(await box()), vecchio + ' -> ' + nuovo);
  await click('[data-act="log-save"]', 900);
  check('il recupero gira nel cerchio', (await p.locator('#c-rest.va').count()) === 1 && /01:5/.test(await box()), await box());
  check('una sola indicazione del recupero', await p.locator('#sheet-rest').isHidden());
  await click('[data-act="rest-toggle"]');
  check('toccando il cerchio si ferma', (await p.locator('#c-rest.va').count()) === 0);
  await click('[data-act="log-next"]', 600);
  check('Prossimo apre il secondo', /2 di 5/i.test(await box()), await box());
  await click('[data-act="close-log"]');

  console.log('\n== un allenamento vero: piramide, recuperi, prossimo, riepilogo ==');
  await p.evaluate(async () => {
    const s0 = await DB.activeSession(); if (s0) await DB.endSession(s0.id);
    const r = (await DB.listRoutines()).filter((x) => x.name === 'Gambe')[0];
    r.items = [Object.assign(r.items[4], { rest: 60, reps: '8-10' }), r.items[0]];
    await DB.put('routines', r);
    const s = await DB.startSession({ name: 'vecchio' });
    for (const w of [110, 130, 150, 160]) await DB.addSet({ sessionId: s.id, exerciseId: r.items[0].exerciseId, weight: w, reps: 10, warmup: false, note: '' });
    const t = Date.now() - 7 * 86400000; let i = 0;
    for (const x of (await DB.setsOfSession(s.id)).sort((m, n) => m.weight - n.weight)) { x.ts = t + (i++) * 1000; await DB.put('sets', x); }
    s.startedAt = t; s.endedAt = t + 3600000; await DB.put('sessions', s);
  });
  await p.reload(); await p.waitForTimeout(1800);
  await click('#tabbar [data-view="schede"]');
  if (await p.locator('[data-act="routine-close"]').count()) await click('[data-act="routine-close"]');
  await click('[data-act="routine-open"]:has-text("Gambe")');
  await click('[data-act="start-routine"]', 900);
  check('consiglia di salire', (await p.locator('.consiglio').count()) === 1);
  const inVista = await p.evaluate(() => {
    const giu = (q) => document.querySelector(q).closest('.stepper').getBoundingClientRect().bottom;
    return { reps: Math.round(giu('#val-reps')), pulsante: Math.round(document.querySelector('#modal-body .btn.huge').getBoundingClientRect().top) };
  });
  check('peso, ripetizioni e Registra insieme nello schermo', inVista.reps <= inVista.pulsante, JSON.stringify(inVista));
  const pesi = [];
  for (let i = 0; i < 4; i++) {
    if (i === 1) for (let k = 0; k < 2; k++) await click('[data-act="step"][data-f="weight"][data-d="1"]', 60);   // oggi 5 kg in piu'
    pesi.push(await p.locator('#val-weight').innerText());
    await click('[data-act="log-save"]', 800);
    if (i === 0) check('recupero di questo esercizio: 1 minuto', /00:5\d|01:00/.test(await p.locator('#c-rest').innerText()), await p.locator('#c-rest').innerText());
  }
  check('segue la piramide e l aumento di oggi', pesi.join(' ') === '110 135 155 165', pesi.join(' '));
  const gr = p.locator('#modal-body .btn.huge');
  check('finite le serie, il pulsante grande e il prossimo', /prossimo/i.test(await gr.innerText()) && (await gr.boundingBox()).y < 844, await gr.innerText());
  await click('[data-act="close-log"]');
  await click('[data-act="end-session"]', 1500);
  const rie = (await p.locator('.riepilogo').innerText()).replace(/\s+/g, ' ');
  check('riepilogo con record e invio al personal', /4 serie/i.test(rie) && /Record: Calf/i.test(rie) && /personal/i.test(rie), rie);

  console.log('\n== salute ==');
  await click('#tabbar [data-view="storico"]', 600);
  await click('.seg-vista [data-view="salute"]', 800);
  const sal = (await p.locator('#salute-box').innerText()).replace(/\s+/g, ' ');
  check('dati da Salute', /Battito a riposo/i.test(sal) && /Sonno/i.test(sal) && /80,0/.test(sal));
  check('la media dei passi salta la giornata in corso', /media 8\.?000/.test(sal));
  check('eta presa da Salute', (await p.evaluate(() => DB.getSettings().then((s) => s.age))) === 41);
  await p.locator('[name="peso"]').fill('79.5'); await p.locator('[name="vita"]').fill('88');
  await click('[data-act="misure-salva"]', 700);
  check('misure salvate, vita nel grafico', /Vita 88/.test((await p.locator('#salute-box').innerText()).replace(/\s+/g, ' ')));
  check('niente scroll orizzontale', (await largo()) <= 390);

  console.log('\n===== ' + (bad ? bad + ' FALLITI' : 'tutti passati') + ' =====');
  console.log(errs.length ? 'errori JS: ' + errs.slice(0, 5).join(' | ') : 'nessun errore JavaScript');
  await browser.close();
  process.exit(bad || errs.length ? 1 : 0);
})().catch((e) => { console.error('CRASH:', e.message); process.exit(2); });
