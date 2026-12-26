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
  await click('[data-act="man-fav"]');
  check('il preferito si ritrova', (await p.locator('.man .ex-row').count()) === 1);
  check('niente scroll orizzontale', (await largo()) <= 390);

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
