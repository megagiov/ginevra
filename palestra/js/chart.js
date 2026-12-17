/* Grafico a linea in SVG, scritto a mano: nessuna libreria da scaricare,
 * quindi funziona anche senza rete. Restituisce una stringa SVG. */
const Chart = (function () {
  const W = 320;
  const PAD = { top: 12, right: 10, bottom: 26, left: 42 };

  function esc(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function niceTicks(min, max, count) {
    if (min === max) { min -= 1; max += 1; }
    const raw = (max - min) / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
    const start = Math.floor(min / step) * step;
    const ticks = [];
    for (let v = start; v <= max + step * 0.5; v += step) ticks.push(Math.round(v * 100) / 100);
    return ticks;
  }

  function fmtTime(ts) {
    const d = new Date(ts);
    return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function fmtDate(ts) {
    const d = new Date(ts);
    return d.getDate() + '/' + (d.getMonth() + 1);
  }

  // points: [{x: timestamp, y: numero}]
  // opts: format (valori), time (asse in ore:minuti invece che giorni),
  //       h (altezza), bands [{from, to, label}] fasce numerate (gli
  //       esercizi), marks [{x, y}] punti in evidenza (i picchi delle serie)
  function line(points, opts) {
    const o = opts || {};
    const H = o.h || 170;
    const fx = o.time ? fmtTime : fmtDate;
    if (!points || points.length === 0) {
      return '<p class="empty">Nessun dato ancora: registra qualche serie e il grafico si riempie.</p>';
    }
    if (points.length === 1) {
      const p = points[0];
      return '<p class="empty">Una sola sessione registrata (' + esc(fmtDate(p.x)) + ': ' +
        esc(o.format ? o.format(p.y) : p.y) + '). Dalla seconda in poi vedi la curva.</p>';
    }

    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const xMin = Math.min.apply(null, xs), xMax = Math.max.apply(null, xs);
    const yMinRaw = Math.min.apply(null, ys), yMaxRaw = Math.max.apply(null, ys);
    const ticks = niceTicks(yMinRaw, yMaxRaw, 4);
    const yMin = Math.min(ticks[0], yMinRaw), yMax = Math.max(ticks[ticks.length - 1], yMaxRaw);

    const plotW = W - PAD.left - PAD.right;
    const plotH = H - PAD.top - PAD.bottom;
    const sx = (x) => PAD.left + (xMax === xMin ? plotW / 2 : ((x - xMin) / (xMax - xMin)) * plotW);
    const sy = (y) => PAD.top + plotH - (yMax === yMin ? plotH / 2 : ((y - yMin) / (yMax - yMin)) * plotH);

    let out = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart' + (o.cls ? ' ' + o.cls : '') +
      '" preserveAspectRatio="none" role="img" aria-label="' + esc(o.label || 'Andamento nel tempo') + '">';

    (o.bands || []).forEach((b, i) => {
      const x1 = sx(Math.max(xMin, b.from)), x2 = sx(Math.min(xMax, b.to));
      const w = Math.max(3, x2 - x1);
      out += '<rect x="' + x1.toFixed(1) + '" y="' + PAD.top + '" width="' + w.toFixed(1) + '" height="' + plotH +
        '" class="band' + (i % 2 ? ' alt' : '') + '"/>';
      out += '<text x="' + (x1 + w / 2).toFixed(1) + '" y="' + (PAD.top + 11) + '" class="band-n" text-anchor="middle">' +
        esc(b.label) + '</text>';
    });

    ticks.forEach((t) => {
      const y = sy(t);
      out += '<line x1="' + PAD.left + '" y1="' + y.toFixed(1) + '" x2="' + (W - PAD.right) +
        '" y2="' + y.toFixed(1) + '" class="grid"/>';
      out += '<text x="' + (PAD.left - 5) + '" y="' + (y + 4.5).toFixed(1) + '" class="axis" text-anchor="end">' +
        esc(t) + '</text>';
    });

    const d = points.map((p, i) => (i ? 'L' : 'M') + sx(p.x).toFixed(1) + ' ' + sy(p.y).toFixed(1)).join(' ');
    const area = d + ' L' + sx(points[points.length - 1].x).toFixed(1) + ' ' + (PAD.top + plotH) +
      ' L' + sx(points[0].x).toFixed(1) + ' ' + (PAD.top + plotH) + ' Z';
    out += '<path d="' + area + '" class="area"/>';
    out += '<path d="' + d + '" class="line"/>';

    if (!o.marks) {
      points.forEach((p) => {
        out += '<circle cx="' + sx(p.x).toFixed(1) + '" cy="' + sy(p.y).toFixed(1) + '" r="2.6" class="dot"><title>' +
          esc(fx(p.x) + ' — ' + (o.format ? o.format(p.y) : p.y)) + '</title></circle>';
      });
    } else {
      o.marks.forEach((m) => {
        if (m.x < xMin || m.x > xMax) return;
        out += '<circle cx="' + sx(m.x).toFixed(1) + '" cy="' + sy(m.y).toFixed(1) + '" r="3.4" class="mark"><title>' +
          esc(fx(m.x) + ' — ' + (o.format ? o.format(m.y) : m.y)) + '</title></circle>';
      });
    }

    const first = points[0], last = points[points.length - 1];
    out += '<text x="' + PAD.left + '" y="' + (H - 6) + '" class="axis">' + esc(fx(first.x)) + '</text>';
    out += '<text x="' + (W - PAD.right) + '" y="' + (H - 6) + '" class="axis" text-anchor="end">' +
      esc(fx(last.x)) + '</text>';
    out += '</svg>';
    return out;
  }

  return { line };
})();
