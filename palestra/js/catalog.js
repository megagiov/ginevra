/* Catalogo esercizi: 876 schede con foto da free-exercise-db (dominio
 * pubblico) piu' quelle scritte a mano in tools/extra-it.json. Il file data/catalog.json viene caricato solo quando apri il
 * catalogo la prima volta, poi resta in cache. Le foto stanno sul CDN e il
 * service worker le conserva man mano che le apri. */
const Catalog = (function () {
  let data = null;
  let loading = null;

  function load() {
    if (data) return Promise.resolve(data);
    if (loading) return loading;
    loading = fetch('data/catalog.json')
      .then((r) => {
        if (!r.ok) throw new Error('catalogo non raggiungibile (HTTP ' + r.status + ')');
        return r.json();
      })
      .then((json) => { data = json; loading = null; return data; })
      .catch((e) => { loading = null; throw e; });
    return loading;
  }

  // L'indirizzo delle foto non deve dipendere dal catalogo: all'apertura la
  // lista si disegna prima che il catalogo sia caricato, e senza questo
  // l'indirizzo usciva monco (relativo) e tutte le foto sparivano.
  const CDN = 'https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@main/exercises/';

  function imageUrl(rel) {
    if (!rel) return '';
    if (/^https?:\/\//.test(rel)) return rel;
    return ((data && data.cdn) || CDN) + rel;
  }

  function normalize(s) {
    return String(s || '').toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  /* ---------- ricerca ----------
   * Deve trovare anche scrivendo come si parla: singolare o plurale
   * ("bicipite"), sinonimi ("flessioni"), parole in qualunque ordine
   * ("petto manubri"), in inglese e con qualche errore di battitura. */

  const VUOTE = { con: 1, per: 1, di: 1, da: 1, del: 1, della: 1, al: 1, alla: 1, ai: 1, alle: 1, il: 1, lo: 1, la: 1, le: 1, i: 1, gli: 1, a: 1, e: 1, su: 1, in: 1, un: 1, una: 1, esercizi: 1, esercizio: 1, l: 1, dell: 1, all: 1, the: 1, with: 1 };
  // parole in piu' secondo muscolo, attrezzo e inizio del nome
  const PIU_MUSCOLO = {
    Petto: 'pettorali pettorale', Dorsali: 'schiena dorso', Dorso: 'schiena dorsali', Lombari: 'schiena bassa', Trapezio: 'schiena collo',
    Spalle: 'spalla deltoidi deltoide', Bicipiti: 'braccia', Tricipiti: 'braccia', Avambracci: 'polsi presa',
    Addominali: 'addome pancia core obliqui abs', Quadricipiti: 'gambe cosce coscia', Femorali: 'gambe cosce coscia posteriori ischiocrurali',
    Glutei: 'gambe sedere culo', Abduttori: 'gambe glutei anca', Adduttori: 'gambe interno coscia', Polpacci: 'gambe polpaccio calf'
  };
  const PIU_ATTREZZO = { 'Corpo libero': 'casa senza attrezzi calisthenics', Elastici: 'casa elastico banda', Manubri: 'pesi pesetti', Bilanciere: 'asta sbarra pesi', 'Bilanciere EZ': 'asta sagomato pesi', Cavi: 'cavo ercolina', Macchina: 'macchinario multipower' };
  const PIU_NOME = [
    [/^piegament/, 'flessioni flessione push up pushup', 15], [/trazion/, 'pull up pullup chin sbarra'], [/^panca/, 'distensioni spinte bench press'],
    [/^(lento|shoulder|military)/, 'spinte sopra testa military shoulder press'], [/stacc/, 'deadlift'], [/affond/, 'lunge'], [/^remator/, 'row remata vogata'],
    [/^croci|aperture/, 'aperture fly croci'], [/^scrollat/, 'shrug'], [/french press/, 'skullcrusher'], [/^calf/, 'polpacci'], [/lat machine/, 'tirata avanti pulldown'],
    [/push down/, 'pushdown spinte basso tricipiti'], [/sollevamento gambe|leg raise/, 'leg raise alzate gambe'], [/^dip/, 'parallele'], [/ponte|hip thrust/, 'bridge ponte'], [/pressa|leg press/, 'pressa leg press']
  ];

  // "manubri", "manubrio" -> "manubr"
  function radice(w) {
    const r = w.replace(/[aeiou]+$/, '');
    return r.length >= 3 ? r : w;
  }
  function parole(s) {
    return normalize(s).split(/[^a-z0-9]+/).filter((w) => w && !VUOTE[w]).map(radice);
  }

  // Quanti errori separano due parole (lettere sbagliate, in piu', scambiate).
  function distanza(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return 99;
    let p2 = null, p1 = [], cur;
    for (let j = 0; j <= b.length; j++) p1[j] = j;
    for (let i = 1; i <= a.length; i++) {
      cur = [i];
      for (let j = 1; j <= b.length; j++) {
        const c = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(p1[j] + 1, cur[j - 1] + 1, p1[j - 1] + c);
        if (p2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], p2[j - 2] + 1);
      }
      p2 = p1; p1 = cur;
    }
    return p1[b.length];
  }

  // Indice: per ogni esercizio, parola -> importanza. Si fa una volta sola.
  let indice = null, vocab = null;
  function preparaIndice() {
    indice = {}; vocab = {};
    data.items.forEach((it) => {
      const t = {};
      const metti = (testo, peso) => parole(testo).forEach((w) => { if (!(t[w] >= peso)) t[w] = peso; vocab[w] = 1; });
      const nome = normalize(it.n);
      metti(it.n, 10);
      // il muscolo conta piu' del nome: "petto" e' la panca, non un rematore
      // "con petto appoggiato"
      it.m.forEach((m) => { metti(m, 12); metti(PIU_MUSCOLO[m] || '', 11); });
      metti(it.eq, 8); metti(PIU_ATTREZZO[it.eq] || '', 6);
      PIU_NOME.forEach(([re, w, peso]) => { if (re.test(nome)) metti(w, peso || 10); });
      metti(it.en || '', 5); metti(it.cat, 5); metti(it.k || '', 4);
      indice[it.id] = t;
    });
    vocab = Object.keys(vocab);
  }

  // Le parole dell'archivio che possono voler dire quella scritta.
  function simili(q) {
    const out = {};
    vocab.forEach((w) => {
      if (w === q) out[w] = 1;
      else if (w.indexOf(q) === 0) out[w] = 0.85;
      else if (q.length >= 4 && w.indexOf(q) > 0) out[w] = 0.4;
    });
    if (!Object.keys(out).length && q.length >= 4) {
      const max = q.length >= 7 ? 2 : 1;
      vocab.forEach((w) => {
        const d = distanza(q, w, max);
        const inizio = w.length > q.length ? distanza(q, w.slice(0, q.length), 1) : 99;
        if (d <= max) out[w] = 0.6 / d;
        else if (inizio <= 1) out[w] = 0.4;
      });
    }
    return out;
  }

  // Filtro per attrezzo: il bilanciere EZ e' un bilanciere.
  function stessoAttrezzo(it, eq) {
    return !eq || it.eq === eq || (eq === 'Bilanciere' && it.eq === 'Bilanciere EZ');
  }

  // Torna { items, circa }: circa = nessuno ha tutte le parole scritte, sono
  // quelli che ci vanno piu' vicino.
  function find(query, filters) {
    if (!data) return { items: [], circa: false };
    if (!indice) preparaIndice();
    const f = filters || {};
    const lista = data.items.filter((it) =>
      (!f.muscle || it.m.indexOf(f.muscle) !== -1 || it.s.indexOf(f.muscle) !== -1) && stessoAttrezzo(it, f.equipment));
    // "push up" e "pushup" sono la stessa cosa, idem "pull up"
    const q = normalize(query).replace(/\b(push|pull|chin|sit|step) ?-?up(s?)\b/g, '$1 up');
    const termini = parole(q).filter((w, i, a) => a.indexOf(w) === i);
    if (!termini.length) return { items: lista, circa: false };
    const cerca = termini.map(simili);
    const inizio = normalize(query).trim();
    const voti = [];
    lista.forEach((it) => {
      const t = indice[it.id];
      let trovati = 0, tot = 0;
      cerca.forEach((c) => {
        let best = 0;
        for (const w in c) if (t[w] && t[w] * c[w] > best) best = t[w] * c[w];
        if (best) trovati++;
        tot += best;
      });
      if (!trovati) return;
      if (normalize(it.n).indexOf(inizio) === 0) tot += 4;
      voti.push({ it, trovati, tot: tot - rank(it) * 0.9 - it.n.length / 60 });
    });
    const max = voti.reduce((m, v) => Math.max(m, v.trovati), 0);
    return {
      items: voti.filter((v) => v.trovati === max).sort((a, b) => b.tot - a.tot || a.it.n.localeCompare(b.it.n, 'it')).map((v) => v.it),
      circa: max < termini.length
    };
  }

  function search(query, filters) { return find(query, filters).items; }

  function get(id) {
    if (!data) return null;
    return data.items.filter((i) => i.id === id)[0] || null;
  }

  // Quelli che si fanno davvero in palestra vanno prima: senza ordine, sotto
  // "Quadricipiti" lo squat finiva dopo decine di varianti rare.
  let noti = null;
  function rank(it) {
    if (!noti) {
      noti = {};
      Object.keys(Plans.slots).forEach((k) => Plans.slots[k].forEach((id) => { noti[id] = 1; }));
      SEED.EXERCISES.forEach((e) => { if (e[4]) noti[e[4]] = 1; });
    }
    if (noti[it.id]) return 0;
    if (/^nuovo-/.test(it.id)) return 1;
    return (it.cat === 'Forza' ? 2 : 4) + (it.lvl === 'Avanzato' ? 1 : 0);
  }

  // Esercizi di un gruppo del Manuale: { m: [muscoli] } oppure { cat: 'Cardio' }.
  function group(g) {
    if (!data) return [];
    return data.items.filter((it) => (g.cat ? it.cat === g.cat
      : it.cat !== 'Stretching' && it.cat !== 'Cardio' && it.m.some((m) => g.m.indexOf(m) !== -1)))
      .sort((a, b) => rank(a) - rank(b) || a.n.localeCompare(b.n, 'it'));
  }

  // Al posto di un esercizio: stesso muscolo principale, i piu' comuni prima.
  function similar(it, max) {
    return group({ m: [it.m[0]] }).filter((x) => x.id !== it.id && x.cat === it.cat).slice(0, max || 12);
  }

  function muscles() {
    if (!data) return [];
    const set = {};
    data.items.forEach((i) => i.m.forEach((m) => { set[m] = (set[m] || 0) + 1; }));
    return Object.keys(set).sort((a, b) => a.localeCompare(b, 'it'));
  }

  function equipment() {
    if (!data) return [];
    const set = {};
    data.items.forEach((i) => { set[i.eq] = (set[i.eq] || 0) + 1; });
    return Object.keys(set).sort((a, b) => a.localeCompare(b, 'it'));
  }

  // Unita' di misura sensata a partire dall'attrezzo.
  function unitFor(item) {
    if (!item) return 'kg';
    if (item.cat === 'Stretching' || item.cat === 'Cardio' || Plans.timed(item.id)) return 'time';
    if (item.eq === 'Corpo libero') return 'bw';
    return 'kg';
  }

  return { load, search, find, stessoAttrezzo, get, imageUrl, muscles, equipment, group, similar, unitFor, loaded: () => !!data };
})();
