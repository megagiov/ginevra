/* Piani di allenamento pronti: scegli obiettivo, dove ti alleni e livello, e
 * l'app prepara le schede con gli esercizi del catalogo. Sono schemi
 * generici da adattare (o far adattare al personal): niente pesi consigliati
 * a tavolino, i carichi li trovi tu e poi li ricorda l'app. */
const Plans = (function () {
  // movimento: [in palestra, a casa]
  const S = {
    panca: ['barbell-bench-press-medium-grip', 'pushups'],
    pancaInclinata: ['incline-dumbbell-press', 'decline-push-up'],
    pancaManubri: ['dumbbell-bench-press', 'push-up-wide'],
    chest: ['leverage-chest-press', 'nuovo-piegamenti-ginocchia'],
    croci: ['butterfly', 'dumbbell-flyes'],
    crociCavi: ['cable-crossover', 'dumbbell-flyes'],
    dipPetto: ['dips-chest-version', 'bench-dips'],
    lat: ['wide-grip-lat-pulldown', 'inverted-row'],
    trazioni: ['pullups', 'inverted-row'],
    pulley: ['seated-cable-rows', 'nuovo-rematore-elastico'],
    rematore: ['bent-over-barbell-row', 'one-arm-dumbbell-row'],
    rematoreManubrio: ['one-arm-dumbbell-row', 'one-arm-dumbbell-row'],
    rematorePetto: ['nuovo-rematore-petto-appoggiato', 'nuovo-bird-dog'],
    pullover: ['nuovo-pullover-cavo-corda', 'straight-arm-dumbbell-pullover'],
    iperestensioni: ['hyperextensions-back-extensions', 'superman'],
    squat: ['barbell-squat', 'goblet-squat'],
    pressa: ['leg-press', 'bodyweight-squat'],
    bulgaro: ['nuovo-squat-bulgaro-manubri', 'nuovo-squat-bulgaro-corpo-libero'],
    affondi: ['dumbbell-lunges', 'nuovo-affondi-inversi'],
    legExt: ['leg-extensions', 'nuovo-wall-sit'],
    legCurl: ['lying-leg-curls', 'nuovo-leg-curl-scivolato'],
    rumeno: ['romanian-deadlift', 'nuovo-stacco-rumeno-manubri'],
    hipThrust: ['barbell-hip-thrust', 'nuovo-hip-thrust-manubrio'],
    ponte: ['nuovo-hip-thrust-macchina', 'nuovo-ponte-glutei'],
    kickback: ['one-legged-cable-kickback', 'glute-kickback'],
    abduttori: ['thigh-abductor', 'nuovo-camminata-laterale-elastico'],
    adduttori: ['thigh-adductor', 'nuovo-affondi-laterali'],
    calf: ['standing-calf-raises', 'nuovo-calf-in-piedi-una-gamba'],
    calfSeduto: ['seated-calf-raise', 'nuovo-calf-in-piedi-una-gamba'],
    military: ['standing-military-press', 'dumbbell-shoulder-press'],
    lento: ['dumbbell-shoulder-press', 'dumbbell-shoulder-press'],
    arnold: ['arnold-dumbbell-press', 'nuovo-pike-push-up'],
    laterali: ['side-lateral-raise', 'side-lateral-raise'],
    lateraliCavo: ['nuovo-alzate-laterali-cavo', 'side-lateral-raise'],
    posteriori: ['reverse-machine-flyes', 'reverse-flyes'],
    facePull: ['face-pull', 'reverse-flyes'],
    scrollate: ['dumbbell-shrug', 'dumbbell-shrug'],
    curl: ['barbell-curl', 'dumbbell-bicep-curl'],
    curlManubri: ['incline-dumbbell-curl', 'concentration-curls'],
    martello: ['hammer-curls', 'hammer-curls'],
    curlCavo: ['nuovo-curl-bayesiano', 'nuovo-curl-elastico'],
    scott: ['preacher-curl', 'concentration-curls'],
    pushdown: ['triceps-pushdown', 'nuovo-piegamenti-diamante'],
    french: ['ez-bar-skullcrusher', 'nuovo-estensioni-manubrio-sopra-testa'],
    dipTric: ['dips-triceps-version', 'bench-dips'],
    kick: ['nuovo-estensioni-tricipiti-cavo-incrociato', 'tricep-dumbbell-kickback'],
    crunch: ['cable-crunch', 'crunches'],
    legRaise: ['hanging-leg-raise', 'reverse-crunch'],
    plank: ['plank', 'plank'],
    twist: ['russian-twist', 'russian-twist'],
    climber: ['mountain-climbers', 'mountain-climbers'],
    deadBug: ['dead-bug', 'dead-bug'],
    hollow: ['nuovo-hollow-hold', 'nuovo-hollow-hold'],
    cardio: ['nuovo-camminata-inclinata', 'nuovo-jumping-jack'],
    vogatore: ['rowing-stationary', 'nuovo-burpee']
  };
  // movimenti a tempo, in secondi
  const TEMPO = { plank: '30-45', legExt: null, hollow: '20-30', cardio: '60', vogatore: '60' };
  const A_TEMPO = ['plank', 'nuovo-hollow-hold', 'nuovo-wall-sit', 'nuovo-camminata-inclinata', 'nuovo-jumping-jack', 'rowing-stationary', 'nuovo-burpee', 'nuovo-bird-dog', 'mountain-climbers'];

  // giorni: prima i movimenti che contano di piu', perche' ai livelli bassi
  // se ne prendono solo i primi
  const GOALS = [
    { id: 'massa', n: 'Massa generale', d: 'Tutto il corpo, diviso per gruppi', m: ['Petto', 'Quadricipiti', 'Bicipiti'], tile: 'Petto', days: [
      ['Petto, spalle e tricipiti', 'panca pancaInclinata lento laterali pushdown croci french lateraliCavo'],
      ['Schiena e bicipiti', 'lat rematore pulley curl facePull martello pullover curlManubri'],
      ['Gambe e addome', 'squat pressa legCurl calf plank legExt rumeno legRaise']] },
    { id: 'tutto', n: 'Tutto il corpo', d: 'Tre giorni completi, ideale per ripartire', tile: 'Addominali', m: ['Addominali'], days: [
      ['Tutto il corpo A', 'pressa chest lat laterali plank curl pushdown calf'],
      ['Tutto il corpo B', 'rumeno pancaInclinata pulley lento crunch abduttori martello french'],
      ['Tutto il corpo C', 'affondi pancaManubri rematoreManubrio posteriori deadBug legCurl curl calf']] },
    { id: 'petto', n: 'Petto', d: 'Due giorni di petto, uno per il resto', tile: 'Petto', m: ['Petto'], days: [
      ['Petto pesante', 'panca pancaInclinata chest croci pushdown dipPetto french laterali'],
      ['Schiena e gambe', 'squat lat pulley legCurl curl calf rumeno facePull'],
      ['Petto e spalle', 'pancaManubri crociCavi lento laterali posteriori dipPetto pushdown lateraliCavo']] },
    { id: 'schiena', n: 'Schiena', d: 'Larghezza e spessore', tile: 'Dorsali', m: ['Dorsali', 'Dorso'], days: [
      ['Schiena larga', 'trazioni lat pullover curl facePull rematoreManubrio martello scrollate'],
      ['Petto e gambe', 'panca squat pancaInclinata legCurl pushdown calf laterali legExt'],
      ['Schiena spessa', 'rematore pulley rematorePetto iperestensioni posteriori curlManubri lat scrollate']] },
    { id: 'spalle', n: 'Spalle', d: 'Spalle larghe e tonde', tile: 'Spalle', m: ['Spalle'], days: [
      ['Spalle pesanti', 'military laterali posteriori arnold facePull scrollate lateraliCavo pushdown'],
      ['Schiena, petto e gambe', 'panca lat squat pulley legCurl curl calf croci'],
      ['Spalle e braccia', 'lento lateraliCavo facePull curl pushdown martello french posteriori']] },
    { id: 'braccia', n: 'Braccia', d: 'Bicipiti e tricipiti', tile: 'Bicipiti', m: ['Bicipiti', 'Tricipiti'], days: [
      ['Braccia pesanti', 'curl french martello pushdown curlManubri dipTric scott kick'],
      ['Petto, schiena e gambe', 'panca lat squat pulley legCurl laterali calf pancaInclinata'],
      ['Braccia leggere', 'curlCavo pushdown scott kick martello dipTric laterali posteriori']] },
    { id: 'glutei', n: 'Gambe e glutei', d: 'Due giorni di gambe, uno per la parte alta', tile: 'Glutei', m: ['Glutei', 'Quadricipiti'], days: [
      ['Glutei', 'hipThrust bulgaro rumeno abduttori kickback ponte adduttori plank'],
      ['Parte alta', 'lat chest lento pulley laterali curl pushdown crunch'],
      ['Gambe', 'squat pressa legCurl legExt calf affondi abduttori calfSeduto']] },
    { id: 'addome', n: 'Addome e fiato', d: 'Core e lavoro continuo', tile: 'Addominali', m: ['Addominali'], days: [
      ['Core e gambe', 'cardio crunch affondi plank climber twist calf deadBug'],
      ['Core e parte alta', 'cardio legRaise chest pulley hollow deadBug laterali twist'],
      ['Tutto e fiato', 'vogatore pressa climber lat plank crunch cardio legRaise']] }
  ];

  const LEVELS = [
    { id: 'nuovo', n: 'Mai allenato', d: 'Pochi esercizi, per imparare i movimenti', ex: 5, sets: 2, reps: '12-15', stelle: 0 },
    { id: 'base', n: 'Principiante', d: 'Meno di un anno', ex: 5, sets: 3, reps: '10-12', stelle: 1 },
    { id: 'medio', n: 'Intermedio', d: 'Più di un anno, regolare', ex: 6, sets: 4, reps: '8-12', stelle: 2 },
    { id: 'alto', n: 'Avanzato', d: 'Più di due anni, regolare', ex: 8, sets: 4, reps: '6-10', stelle: 3 }
  ];
  const PLACES = [
    { id: 'palestra', n: 'In palestra', d: 'Bilancieri, macchine e cavi' },
    { id: 'casa', n: 'A casa', d: 'Corpo libero, manubri ed elastici' }
  ];

  const trova = (lista, id) => lista.filter((x) => x.id === id)[0];

  // -> [{ name, items: [{ catalogId, sets, reps }] }]
  function build(goalId, placeId, levelId) {
    const g = trova(GOALS, goalId), l = trova(LEVELS, levelId);
    const p = placeId === 'casa' ? 1 : 0;
    return g.days.map(([nome, slots], i) => {
      const visti = {};
      const items = [];
      slots.split(' ').forEach((s) => {
        const id = S[s][p];
        if (visti[id] || items.length >= l.ex) return;
        visti[id] = 1;
        const tempo = A_TEMPO.indexOf(id) !== -1;
        items.push({ catalogId: id, sets: l.sets, reps: tempo ? (TEMPO[s] || '30') : l.reps });
      });
      return { name: 'Giorno ' + (i + 1) + ' \u00b7 ' + nome, items };
    });
  }

  return { GOALS, LEVELS, PLACES, build, slots: S, timed: (id) => A_TEMPO.indexOf(id) !== -1 };
})();
