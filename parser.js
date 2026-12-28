// Convierte las tablas del PDF en días y ejercicios usando la posición del texto.
function joinItems(items) {
  const lines = [];
  [...items].sort((a, b) => b.y - a.y || a.x - b.x).forEach(it => {
    const l = lines.find(l => Math.abs(l.y - it.y) <= 3);
    l ? l.items.push(it) : lines.push({ y: it.y, items: [it] });
  });
  return lines.map(l => {
    let out = '', end = null;
    l.items.sort((a, b) => a.x - b.x).forEach(it => {
      if (end !== null && it.x - end > 1.5) out += ' ';
      out += it.str; end = it.x + it.w;
    });
    return { y: l.y, text: out.replace(/\s+/g, ' ').trim() };
  });
}
const text = items => joinItems(items).map(l => l.text).join(' ').replace(/\s+/g, ' ').trim();

function splitRow(code, name, sets, reps, rest) {
  const abs = /^abs\b/i.test(name);
  name = name.replace(/^abs\s*(\(\s*superset\s*\))?\s*:?\s*/i, '');
  const names = name.split(/\s+\+\s+/);
  let parts = reps.split(/\s*\+\s*|\s+y\s+/);
  if (names.length === 1 || parts.length !== names.length) parts = names.map(() => reps);
  return names.map((n, i) => ({
    code: (abs ? 'Abs' : code) + (names.length > 1 ? ' · ' + (i + 1) : ''),
    name: n.trim(), sets, reps: parts[i].trim(), rest
  }));
}

export function parsePages(pages) {
  const days = []; let day = null;
  for (const raw of pages) {
    const items = raw.filter(i => i.str.trim() && i.y > 50);
    const lines = joinItems(items);
    const marks = lines.filter(l => /^D[IÍ]A\s*\d/i.test(l.text) || /^Ejercicio\b.*Sets/i.test(l.text))
      .sort((a, b) => b.y - a.y);
    marks.forEach((m, k) => {
      if (/^D[IÍ]A/i.test(m.text)) {
        day = { title: m.text.replace(/^D[IÍ]A/i, 'Día'), exercises: [] };
        days.push(day); return;
      }
      if (!day) return;
      const bottom = k + 1 < marks.length ? marks[k + 1].y + 6 : 0;
      const head = items.filter(i => Math.abs(i.y - m.y) <= 3);
      const col = w => head.find(i => i.str.trim().startsWith(w));
      const hSets = col('Sets'), hReps = col('Reps'), hTempo = col('Tempo'), hRest = col('Descanso');
      if (!hSets || !hReps || !hRest) return;
      const xName = col('Ejercicio').x - 5, xSets = hSets.x - 10, xReps = hSets.x + hSets.w + 4,
            xRest = hRest.x - 6, xTempo = hTempo ? hTempo.x - 5 : xRest;
      let body = items.filter(i => i.y < m.y - 6 && i.y > bottom);
      const cardio = body.filter(i => i.x < xSets && /^cardio/i.test(i.str.trim()));
      if (cardio.length) { const cut = Math.max(...cardio.map(i => i.y)) + 14; body = body.filter(i => i.y > cut); }
      const anchors = body.filter(i => i.x >= xSets && i.x < xReps && /^\d{1,2}$/.test(i.str.trim()))
        .sort((a, b) => b.y - a.y).map(a => ({ y: a.y, sets: +a.str, items: [] }));
      if (!anchors.length) return;
      body.forEach(i => anchors.reduce((best, a) => Math.abs(a.y - i.y) < Math.abs(best.y - i.y) ? a : best).items.push(i));
      anchors.forEach(a => {
        // El número de fila (1, 4a…) va en su propia columna, a veces centrado entre dos renglones.
        const isCode = i => i.x < xName && /^(\d[a-c]?|[a-c])$/.test(i.str.trim());
        const code = a.items.filter(isCode).sort((p, q) => p.x - q.x).map(i => i.str.trim()).join('');
        const name = text(a.items.filter(i => i.x < xSets && !isCode(i)));
        if (!name) return;
        day.exercises.push(...splitRow(code, name, a.sets,
          text(a.items.filter(i => i.x >= xReps && i.x < xTempo)),
          text(a.items.filter(i => i.x >= xRest))));
      });
    });
  }
  return days.filter(d => d.exercises.length);
}

export async function extractPages(pdfjs, data) {
  const task = pdfjs.getDocument({ data });
  const doc = await task.promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    pages.push(content.items.filter(i => i.str !== undefined)
      .map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width })));
  }
  await task.destroy();
  return pages;
}
