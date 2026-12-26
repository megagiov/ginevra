#!/usr/bin/env node
/* Aggiunge al catalogo gli esercizi scritti a mano (tools/extra-it.json):
 * quelli che si fanno oggi in palestra e che nel dataset pubblico mancano.
 * Non hanno foto: l'app mostra la figura dei muscoli (js/muscles.js).
 * Si puo' lanciare da solo; build-catalog.js lo chiama alla fine. */
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'data', 'catalog.json');

function aggiungi(cat) {
  const extra = require('./extra-it.json').map(([id, n, en, m, s, eq, lvl, f, r, tipo]) => ({
    id: 'nuovo-' + id, n, en, m, s, eq, cat: tipo || 'Forza', lvl, f, img: [], ins: [], r,
    k: [m, s].join(' ').replace(/,/g, ' ').toLowerCase()
  }));
  // Nel dataset molti esercizi a corpo libero stanno sotto "Altro": cosi' il
  // filtro per attrezzo non li trovava.
  const attrezzi = require('./attrezzi-it.json');
  cat.items.forEach((i) => { if (attrezzi[i.id]) i.eq = attrezzi[i.id]; });
  const nomi = {};
  cat.items = cat.items.filter((i) => !/^nuovo-/.test(i.id));
  cat.items.forEach((i) => { nomi[i.n.toLowerCase()] = 1; });
  extra.forEach((e) => {
    if (nomi[e.n.toLowerCase()]) throw new Error('Doppione: ' + e.n);
    nomi[e.n.toLowerCase()] = 1;
  });
  cat.items = cat.items.concat(extra).sort((a, b) => a.n.localeCompare(b.n, 'it'));
  cat.count = cat.items.length;
  return extra.length;
}
module.exports = aggiungi;

if (require.main === module) {
  const cat = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  const quanti = aggiungi(cat);
  fs.writeFileSync(OUT, JSON.stringify(cat));
  console.log('Aggiunti ' + quanti + ' esercizi: ora sono ' + cat.count);
}
