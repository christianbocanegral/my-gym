export const norm = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ' ').trim();
export const EQUIP = ['Barra libre', 'Smith', 'Mancuernas', 'Máquina', 'Polea', 'Asistida', 'Peso corporal', 'Otro'];
const WORDS = [[/smith/i, 'Smith'], [/assist|assit|asistid/i, 'Asistida'], [/dumbbell|mancuerna/i, 'Mancuernas'],
  [/barbell|ez.?bar/i, 'Barra libre'], [/cable|polea/i, 'Polea'], [/machine|pec deck|máquina/i, 'Máquina']];
const found = name => WORDS.filter(([re]) => re.test(name)).map(w => w[1]);
// Si el nombre deja claro el equipo, se preselecciona.
export function guessEquip(name) {
  const f = found(name);
  if (/\s(or|o)\s/i.test(name)) return '';
  if (f.includes('Smith')) return 'Smith';
  return f[0] || '';
}
// Hay que elegirlo cuando los pesos cambian según el equipo y el nombre no lo define.
export const needsEquip = name => !guessEquip(name) &&
  /\s(or|o)\s|press|deadlift|squat|thrust|bridge|lunge|\brow\b|peso muerto|sentadilla|remo/i.test(name);
export const keyOf = ex => norm(ex.name) + (ex.equip ? '|' + norm(ex.equip) : '');
export const isAssisted = ex => ex.equip ? ex.equip === 'Asistida'
  : /assist|assit|asistid/i.test(ex.name) && !/\s(or|o)\s/i.test(ex.name);
// Peso que representa la sesión: el mayor, o en asistidos la menor ayuda.
export const bestWeight = (sets, assisted) => (assisted ? Math.min : Math.max)(...sets.map(s => +s.w || 0));
export const isTime = reps => /seg|min/i.test(reps);
export function range(reps) {
  const m = String(reps).match(/(\d+)\s*(?:-|–|a)\s*(\d+)/);
  if (m) return [+m[1], +m[2]];
  const n = String(reps).match(/\d+/);
  return n ? [+n[0], +n[0]] : null;
}
// Sesiones anteriores de un ejercicio, de la más reciente a la más antigua.
export function historyOf(sessions, key, skipId) {
  const out = [];
  sessions.filter(s => s.id !== skipId).sort((a, b) => b.date.localeCompare(a.date)).forEach(s => {
    const sets = s.exercises.filter(e => keyOf(e) === key).flatMap(e => e.sets.filter(x => x.done));
    if (sets.length) out.push({ date: s.date, sets });
  });
  return out;
}
// Progresión doble: primero subir reps dentro del rango, luego subir peso.
export function suggest(last, ex, step) {
  if (!last || isTime(ex.reps)) return null;
  const r = range(ex.reps); if (!r) return null;
  const [lo, hi] = r;
  const assisted = isAssisted(ex);
  const top = bestWeight(last.sets, assisted);
  const reps = last.sets.filter(s => (+s.w || 0) === top).map(s => +s.r || 0);
  const complete = reps.length >= ex.sets;
  if (assisted) {
    const less = Math.max(0, top - step);
    if (complete && reps.every(n => n >= hi))
      return top ? { up: true, text: `Baja la ayuda a ${less} lb (hiciste ${hi}+ reps en todas las series)` }
                 : { up: true, text: '¡Ya las haces sin ayuda! Busca más repeticiones' };
    if (reps.every(n => n < lo)) return { text: `Quedaste abajo de ${lo} reps: sube la ayuda a ${top + step} lb` };
    return { text: `${top ? `Quédate con ${top} lb de ayuda` : 'Sin ayuda'} y busca llegar a ${hi} reps en las ${ex.sets} series` };
  }
  if (complete && reps.every(n => n >= hi))
    return top ? { up: true, text: `Sube a ${top + step} lb (hiciste ${hi}+ reps en todas las series)` }
               : { up: true, text: `Llegaste a ${hi} reps en todas: agrega peso si puedes` };
  if (top && reps.every(n => n < lo))
    return { text: `Quedaste abajo de ${lo} reps: prueba con ${Math.max(0, top - step)} lb` };
  return { text: `${top ? `Quédate en ${top} lb` : 'Peso corporal'} y busca llegar a ${hi} reps en las ${ex.sets} series` };
}

// Fechas locales (no UTC) y semanas de lunes a domingo.
export const dayKey = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
export const monday = d => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x; };
export function weekStats(sessions, goal, now = new Date()) {
  const weeks = new Map();
  sessions.forEach(s => {
    const k = dayKey(monday(s.date));
    weeks.set(k, (weeks.get(k) || new Set()).add(dayKey(s.date)));
  });
  const d = monday(now), count = () => weeks.get(dayKey(d))?.size || 0;
  const done = count();
  let streak = done >= goal ? 1 : 0;
  // La semana en curso no rompe la racha mientras no termine.
  for (d.setDate(d.getDate() - 7); count() >= goal; d.setDate(d.getDate() - 7)) streak++;
  return { done, streak };
}
