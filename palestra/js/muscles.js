/* Figura del corpo con i muscoli, disegnata per questa app (niente immagini
 * di altri). Mezza figura davanti e mezza dietro: l'altra meta' e' lo
 * specchio. Serve per le tessere del Manuale, per dire quali muscoli lavora
 * un esercizio e al posto della foto dove la foto non c'e'.
 *
 *   Muscles.figure(['Petto'], { secondary: ['Tricipiti'], view: 'front' })
 *   Muscles.tile('Petto')     ritaglio ingrandito sulla zona
 */
const Muscles = (function () {
  // sagoma (meta' destra), centro x=100
  const CORPO = 'M100 6 C113 6 119 16 118 30 C117 41 112 48 109 51 L110 62 C116 69 128 71 139 75 ' +
    'C150 79 156 89 157 102 C158 114 161 124 161 137 C161 146 163 152 166 161 C171 176 173 196 174 214 ' +
    'C175 222 179 230 179 240 C179 251 175 259 171 260 C166 260 163 250 163 240 C163 230 161 224 160 216 ' +
    'C157 198 149 182 146 165 C143 150 140 138 138 126 C137 142 134 156 131 168 C129 178 130 188 132 198 ' +
    'C137 212 140 228 140 246 C140 276 135 304 131 326 C130 336 131 344 132 354 C134 372 130 394 125 412 ' +
    'C123 422 126 428 128 434 C129 440 124 442 116 442 C108 442 106 438 107 430 C108 414 107 398 106 382 ' +
    'C105 366 107 352 106 338 C105 312 103 284 100 246 Z';

  const DAVANTI = {
    Collo: ['M101 53 L108 53 L109 66 L101 76Z'],
    Trapezio: ['M111 62 C117 69 126 72 134 75 L119 79 L104 78Z'],
    Spalle: ['M136 77 C148 80 154 90 154 104 C154 110 152 113 149 110 C146 102 141 97 135 93 C132 88 132 81 136 77Z'],
    Petto: ['M101.5 84 C111 80 124 81 131 86 C136 92 140 99 140 107 C137 118 127 124 116 123 C108 122 103 118 101.5 113Z'],
    Bicipiti: ['M143 110 C149 111 154 117 156 128 C158 142 156 151 152 155 C147 151 143 138 142 124Z'],
    Avambracci: ['M149 159 C155 155 161 160 164 171 C169 187 170 201 170 214 L163 215 C160 197 151 180 149 159Z'],
    Addominali: [
      'M101.5 125 C106 125 112 126 115 128 L115 141 L101.5 141Z', 'M101.5 144 L115 144 L115 159 L101.5 159Z',
      'M101.5 162 L115 162 L115 178 L101.5 178Z', 'M101.5 181 L115 181 C115 200 109 218 101.5 228Z',
      'M118 128 C126 127 132 123 135 119 C135 138 131 154 128 168 C126 179 127 188 129 196 L119 212 C117 184 117 156 118 128Z'],
    Abduttori: ['M130 201 C135 212 137.5 226 137.5 242 C132 236 127 222 124 210Z'],
    Adduttori: ['M102 240 C108 238 113 236 116 232 C113 250 110 272 108 292 C105 280 103 262 102 240Z'],
    Quadricipiti: [
      'M119 230 C126 240 128 262 126 290 C125 306 121 318 117 322 C112 316 110 298 112 278 C113 258 116 240 119 230Z',
      'M125 226 C131 238 137 250 137 262 C136 286 132 308 128 324 C124 326 123 320 125 310 C129 284 130 252 125 226Z',
      'M109 294 C111 306 114 318 118 327 C117 335 112 338 108 334 C106 322 107 306 109 294Z'],
    Polpacci: ['M126 350 C131 358 132 374 128 394 C126 402 123 406 122 400 C121 382 122 364 126 350Z',
      'M108 348 C112 356 113 372 112 392 C110 390 108 374 107.5 362Z']
  };
  const DIETRO = {
    Collo: ['M101 50 L108 52 L108 60 L101 56Z'],
    Trapezio: ['M101 58 L109 62 C114 69 124 72 134 76 L124 88 C114 94 106 114 101.5 138Z'],
    Spalle: ['M137 77 C149 80 154 91 154 105 C153 112 150 112 147 107 C142 100 134 94 126 90Z'],
    Dorso: ['M124 92 C133 96 140 102 142 110 C140 118 130 121 119 121 C114 121 110 122 107 124 C110 111 116 98 124 92Z'],
    Dorsali: ['M140 117 C138 138 133 156 127 172 C124 178 120 180 117 176 C111 162 106 148 104 138 L107 128 C119 126 131 125 140 117Z'],
    Lombari: ['M101.5 146 C106 158 111 170 115 180 C120 188 120 194 115 198 C109 199 104 201 101.5 204Z'],
    Glutei: ['M101.5 207 C110 201 122 200 130 205 C137 214 139 228 136 240 C129 250 114 252 101.5 247Z'],
    Abduttori: ['M122 192 C128 191 131 196 133 203 C126 201 120 201 115 202Z'],
    Tricipiti: ['M144 112 C151 113 156 120 158 132 C159 145 157 153 153 156 C147 152 143 138 142 124Z'],
    Avambracci: ['M149 160 C155 155 161 160 164 171 C169 187 170 201 170 214 L163 215 C160 197 151 180 149 160Z'],
    Femorali: ['M105 253 C111 255 117 255 121 254 C122 276 119 304 113 332 C109 334 107 328 107 318 C107 296 105 274 105 253Z',
      'M124 253 C129 252 134 249 137 246 C138 276 133 304 128 328 C125 334 121 334 118 330 C122 306 125 280 124 253Z'],
    Adduttori: ['M101.5 250 L104 252 C104 266 105 280 106 294 C103 282 102 266 101.5 250Z'],
    Polpacci: ['M108 344 C114 340 118 344 119 354 C120 370 119 384 115 392 C110 390 107 370 108 344Z',
      'M122 344 C128 341 131 348 131 360 C132 374 129 386 124 392 C120 382 121 362 122 344Z']
  };

  // vista e ritaglio [x, y, larghezza, altezza] per ogni zona
  const ZONA = {
    Petto: ['front', [30, 48, 140, 100]], Spalle: ['front', [30, 38, 140, 100]],
    Bicipiti: ['front', [22, 72, 156, 111]], Avambracci: ['front', [12, 130, 176, 126]],
    Addominali: ['front', [30, 116, 140, 100]], Quadricipiti: ['front', [23, 222, 154, 110]],
    Adduttori: ['front', [23, 214, 154, 110]], Abduttori: ['front', [23, 182, 154, 110]],
    Collo: ['front', [44, 4, 112, 80]], Dorsali: ['back', [30, 88, 140, 100]],
    Dorso: ['back', [30, 58, 140, 100]], Lombari: ['back', [30, 120, 140, 100]],
    Trapezio: ['back', [30, 42, 140, 100]], Tricipiti: ['back', [22, 82, 156, 111]],
    Glutei: ['back', [30, 178, 140, 100]], Femorali: ['back', [23, 236, 154, 110]],
    Polpacci: ['back', [23, 326, 154, 110]]
  };

  let n = 0;

  function corpo(view, primari, secondari) {
    const parti = view === 'back' ? DIETRO : DAVANTI;
    let p = '<path class="m-corpo" d="' + CORPO + '"/>';
    Object.keys(parti).forEach((m) => {
      const cls = primari.indexOf(m) !== -1 ? 'm-on' : secondari.indexOf(m) !== -1 ? 'm-sec' : 'm-off';
      parti[m].forEach((d) => { p += '<path class="' + cls + '" d="' + d + '"/>'; });
    });
    if (view === 'back') p += '<path class="m-linea" d="M100 60 L100 204"/>';
    return p;
  }

  function svg(view, primari, secondari, box, cls) {
    const id = 'mm' + (++n);
    return '<svg class="corpo ' + (cls || '') + '" viewBox="' + box.join(' ') + '" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
      '<g id="' + id + '">' + corpo(view, primari, secondari) + '</g>' +
      '<use href="#' + id + '" transform="matrix(-1 0 0 1 200 0)"/></svg>';
  }

  function vista(primari) { const z = ZONA[primari[0]]; return z ? z[0] : 'front'; }

  function figure(primari, opts) {
    const o = opts || {};
    return svg(o.view || vista(primari), primari, o.secondary || [], [14, 0, 172, 446], o.cls);
  }

  // Davanti e dietro insieme, per la scheda dell'esercizio.
  function both(primari, secondari) {
    return '<div class="corpo-doppio">' + figure(primari, { view: 'front', secondary: secondari }) +
      figure(primari, { view: 'back', secondary: secondari }) + '</div>';
  }

  function tile(muscoli, cls) {
    const m = Array.isArray(muscoli) ? muscoli : [muscoli];
    const z = ZONA[m[0]];
    if (!z) return '';
    return svg(z[0], m, [], z[1], cls);
  }

  return { figure, both, tile, has: (m) => !!ZONA[m] };
})();
