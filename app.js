import * as pdfjs from './pdf.min.mjs';
import { parsePages, extractPages } from './parser.js';
import { norm, EQUIP, guessEquip, needsEquip, isAssisted, bestWeight, keyOf, isTime, historyOf, suggest, dayKey, monday, weekStats } from './logic.js';
pdfjs.GlobalWorkerOptions.workerSrc = './pdf.worker.min.mjs';

const STORE = 'migym-v1';
const empty = () => ({ routines: [], activeId: null, sessions: [], current: null, goal: 5, steps: {}, equip: {}, lastBackup: null });
let db = empty();
try { db = { ...empty(), ...JSON.parse(localStorage.getItem(STORE)) }; }
catch { alert('No se pudieron leer tus datos. Restaura tu último respaldo.'); }
const save = () => {
  try { localStorage.setItem(STORE, JSON.stringify(db)); }
  catch { alert('No se pudo guardar. Exporta un respaldo ahora.'); }
};
navigator.storage?.persist?.();

const $ = s => document.querySelector(s);
const view = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const fmt = d => new Date(d).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });
const setsText = (sets, assisted) => sets.map(s => (assisted ? (+s.w ? s.w + ' lb de ayuda × ' : 'sin ayuda × ') : +s.w ? s.w + ' lb × ' : '') + (s.r || '—')).join(' · ');
const equipFor = name => guessEquip(name) || db.equip[norm(name)] || '';
const knownNames = () => [...new Set(['Assisted Pull-Ups', ...db.routines.flatMap(r => r.days.flatMap(d => d.exercises.map(e => e.name))),
  ...db.sessions.flatMap(s => s.exercises.map(e => e.name))])].sort();
let swapping = null;
let open = db.current; // entrenamiento en pantalla; solo es borrador cuando anotas algo
let month = new Date(), picked = dayKey(new Date());
const readonly = () => db.current && open && open.id !== db.current.id;
// Convierte lo que está en pantalla en borrador.
function keep() {
  if (db.current) return;
  if (!open.backfill) open.date = new Date().toISOString();
  db.current = open;
}
const dayNo = s => (s.title.match(/\d+/) || ['✓'])[0];
let tab = 'train', draft = null, chartKey = null;

function go(t) { tab = t; draft = null; swapping = null; open = null; render(); scrollTo(0, 0); }
function render() {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  ({ train: open ? workout : home, calendar, progress, history, data })[tab]();
}

function home() {
  if (draft) return review();
  const r = db.routines.find(x => x.id === db.activeId);
  const optional = d => /opcional/i.test(d.title);
  let next = null;
  if (r) {
    const main = r.days.map((d, i) => optional(d) ? -1 : i).filter(i => i >= 0);
    const prev = db.sessions.filter(s => s.routineId === r.id && main.includes(s.dayIndex)).sort((a, b) => a.date.localeCompare(b.date)).pop();
    next = prev ? main[(main.indexOf(prev.dayIndex) + 1) % main.length] : main[0];
  }
  const c = db.current;
  view.innerHTML = `<h1>Entrenar</h1>` + (c ? `<button class="card draft" data-a="resume"><b>Borrador: ${esc(c.title)}</b><span class="muted">${fmt(c.date)} · toca para continuar</span></button>` : '') + (r ? `<p class="muted">${esc(r.name)}</p>` + r.days.map((d, i) => {
      const last = db.sessions.filter(s => s.routineId === r.id && s.dayIndex === i).map(s => s.date).sort().pop();
      return `<button class="card day" data-a="start" data-i="${i}">${c && c.routineId === r.id && c.dayIndex === i ? '<small>Borrador</small>' : i === next ? '<small>Sigue</small>' : optional(d) ? '<small>Opcional</small>' : ''}<b>${esc(d.title)}</b><span class="muted">${d.exercises.length} ejercicios${last ? ' · último: ' + fmt(last) : ''}</span></button>`;
    }).join('') : `<div class="card">Importa el PDF de tu rutina para empezar.</div>`) +
    `<label class="btn ${r ? '' : 'primary'}">Importar rutina (PDF)<input type="file" id="pdf" accept="application/pdf,.pdf" hidden></label>` +
    (db.routines.length > 1 ? `<h2>Rutinas guardadas</h2><select id="routine">${db.routines.map(x => `<option value="${x.id}" ${x.id === db.activeId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : '') +
    (r ? `<button class="btn" data-a="editRoutine">Editar rutina actual</button>` : '');
}

async function importPdf(file) {
  view.innerHTML = '<p>Leyendo tu rutina…</p>';
  try {
    const days = parsePages(await extractPages(pdfjs, new Uint8Array(await file.arrayBuffer())));
    if (!days.length) throw new Error('No encontré tablas con columnas Ejercicio, Sets, Reps y Descanso.');
    draft = { id: uid(), name: file.name.replace(/\.pdf$/i, '') + ' · ' + new Date().toLocaleDateString('es-MX'), days };
  } catch (e) { alert('No se pudo importar el PDF. ' + e.message); }
  render();
}

function review() {
  view.innerHTML = `<h1>Revisa la rutina</h1><p class="muted">Compárala con tu PDF antes de guardar. Puedes corregir cualquier dato.</p>
    <input data-f="rname" value="${esc(draft.name)}">` +
    draft.days.map((d, i) => `<h2>${esc(d.title)}</h2>` + d.exercises.map((e, j) => `
      <div class="card" data-d="${i}" data-e="${j}">
        <input data-f="name" value="${esc(e.name)}" aria-label="Ejercicio">
        <div class="grid3">
          <label>Series<input data-f="sets" inputmode="numeric" value="${e.sets}"></label>
          <label>Reps<input data-f="reps" value="${esc(e.reps)}"></label>
          <label>Descanso<input data-f="rest" value="${esc(e.rest)}"></label>
        </div>
        <button class="link" data-a="removeEx">Quitar</button>
      </div>`).join('') + `<button class="btn" data-a="addEx" data-d="${i}">+ Ejercicio</button>`).join('') +
    `<button class="btn primary" data-a="saveRoutine">Guardar rutina</button><button class="btn" data-a="cancel">Cancelar</button>`;
}

function start(i, date) {
  const r = db.routines.find(x => x.id === db.activeId), d = r.days[i], c = db.current;
  if (c && !date && c.routineId === r.id && c.dayIndex === i) open = c;
  else open = { id: uid(), routineId: r.id, dayIndex: i, title: d.title, date: date || new Date().toISOString(), backfill: !!date,
    exercises: d.exercises.map(e => ({ ...e, equip: equipFor(e.name),
      sets: Array.from({ length: e.sets }, () => ({ w: '', r: '', done: false })), target: e.sets })) };
  tab = 'train'; swapping = null; render(); scrollTo(0, 0);
}

function workout() {
  const c = open, ro = readonly();
  view.innerHTML = `<button class="link back" data-a="back">← Semana</button><h1>${esc(c.title)}</h1>
    <p class="muted">${fmt(c.date)} · ${ro ? 'solo consulta' : db.current?.id === c.id ? 'borrador guardado' : 'sin anotaciones todavía'}</p>` +
    (ro ? `<div class="card">Tienes un borrador abierto (${esc(db.current.title)}). Termínalo o descártalo para anotar aquí.<button class="btn primary" data-a="resume">Ir al borrador</button></div>` : '') + c.exercises.map((e, j) => {
    const key = keyOf(e), past = historyOf(db.sessions, key, c.id).filter(h => h.date < c.date), last = past[0];
    const pending = needsEquip(e.name) && !e.equip;
    const step = db.steps[key] || 5;
    const tip = !pending && suggest(last, { name: e.name, equip: e.equip, reps: e.reps, sets: e.target }, step);
    return `<section class="card" data-e="${j}">
      <h3><small>${esc(e.code)}</small> ${esc(e.name)}</h3>
      <p class="muted">${e.target} × ${esc(e.reps)}${e.rest ? ' · descanso ' + esc(e.rest) : ''}</p>
      ${`<select data-f="equip"><option value="">${needsEquip(e.name) ? '¿Qué equipo usas hoy?' : 'Equipo (opcional)'}</option>${EQUIP.map(q => `<option ${q === e.equip ? 'selected' : ''}>${q}</option>`).join('')}</select>`}
      ${isAssisted(e) ? '<p class="tip">Asistido: anota los lb de ayuda. Menos ayuda es progreso.</p>' : ''}
      ${pending ? '' : last ? `<p class="last">Anterior (${fmt(last.date)}): ${esc(setsText(last.sets, isAssisted(e)))}</p>` : '<p class="muted">Sin registro anterior con este equipo.</p>'}
      ${tip ? `<p class="tip ${tip.up ? 'up' : ''}">${tip.text}</p><label class="step">Cambiar de <select data-f="step">${[2.5, 5, 10, 15, 20].map(n => `<option ${n === step ? 'selected' : ''}>${n}</option>`).join('')}</select> lb</label>` : ''}
      <div class="row head"><span>#</span><span>${isAssisted(e) ? 'Ayuda lb' : 'Libras'}</span><span>${isTime(e.reps) ? 'Tiempo' : 'Reps'}</span><span></span></div>
      ${e.sets.map((s, k) => {
        const p = !pending && last ? last.sets[k] || last.sets.at(-1) : null;
        return `<div class="row ${s.done ? 'done' : ''}" data-s="${k}"><span>${k + 1}</span>
          <input data-f="w" inputmode="decimal" value="${esc(s.w)}" placeholder="${esc(p?.w ?? '')}" aria-label="Libras serie ${k + 1}">
          <input data-f="r" inputmode="numeric" value="${esc(s.r)}" placeholder="${esc(p?.r ?? '')}" aria-label="Repeticiones serie ${k + 1}">
          <button data-a="done" aria-label="Serie ${k + 1} hecha">✓</button></div>`;
      }).join('')}
      <button class="link" data-a="addSet">+ serie</button><button class="link" data-a="delSet">− serie</button><button class="link" data-a="swap">Cambiar ejercicio</button>
      ${swapping === j ? `<input class="swap" list="names" placeholder="Nuevo ejercicio, ej. Assisted Pull-Ups">
        <datalist id="names">${knownNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        <button class="btn" data-a="swapToday">Cambiar solo hoy</button><button class="btn primary" data-a="swapAlways">Cambiar hoy y en la rutina</button>` : ''}
    </section>`;
  }).join('') + (ro ? '' : `<button class="btn primary" data-a="finish">Terminar entrenamiento</button>` +
    (db.current?.id === c.id ? `<button class="btn danger" data-a="discard">Descartar</button>` : ''));
  if (ro) view.querySelectorAll('section input, section select, section button').forEach(x => x.disabled = true);
}

function finish() {
  const c = db.current;
  if (!c.exercises.some(e => e.sets.some(s => s.done))) return alert('Marca con ✓ al menos una serie.');
  const typed = c.exercises.some(e => e.sets.some(s => !s.done && (s.w !== '' || s.r !== '')));
  if (typed && !confirm('Hay series con datos sin ✓ y no se guardarán. ¿Terminar así?')) return;
  const done = { ...c, exercises: c.exercises.map(e => ({ ...e, sets: e.sets.filter(s => s.done) })).filter(e => e.sets.length) };
  // Duración: de tu primera anotación a tu última serie marcada.
  if (!c.backfill && done.minutes === undefined && c.lastDone) {
    const min = Math.round((new Date(c.lastDone) - new Date(c.date)) / 60000);
    if (min > 0 && min <= 300) done.minutes = min;
  }
  db.sessions = db.sessions.filter(s => s.id !== c.id).concat(done);
  picked = dayKey(c.date); month = new Date(c.date);
  db.current = null; save(); go('calendar');
}

function calendar() {
  const y = month.getFullYear(), m = month.getMonth(), today = dayKey(new Date());
  const by = new Map();
  db.sessions.forEach(s => by.set(dayKey(s.date), (by.get(dayKey(s.date)) || []).concat(s)));
  const { done, streak } = weekStats(db.sessions, db.goal);
  const blanks = (new Date(y, m, 1).getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate();
  const cells = Array.from({ length: days }, (_, i) => {
    const k = dayKey(new Date(y, m, i + 1)), s = by.get(k);
    return `<button data-a="pick" data-k="${k}" class="${s ? 'on' : ''} ${k === today ? 'today' : ''} ${k === picked ? 'sel' : ''}">${i + 1}<small>${s ? 'D' + s.map(dayNo).join('+') : ''}</small></button>`;
  }).join('');
  const inMonth = [...by.keys()].filter(k => k.startsWith(dayKey(new Date(y, m, 1)).slice(0, 7))).length;
  const sel = by.get(picked) || [], r = db.routines.find(x => x.id === db.activeId);
  view.innerHTML = `<h1>Calendario</h1>
    <div class="card"><b>Esta semana: ${done} de ${db.goal}</b>${done >= db.goal ? ' ✓' : ''}
      <progress max="${db.goal}" value="${Math.min(done, db.goal)}"></progress>
      <span class="muted">Semanas seguidas cumplidas: ${streak}</span>
      <label class="step">Meta <select id="goal">${[1, 2, 3, 4, 5, 6, 7].map(n => `<option ${n === db.goal ? 'selected' : ''}>${n}</option>`).join('')}</select> días por semana</label></div>
    <div class="month"><button data-a="month" data-n="-1" aria-label="Mes anterior">‹</button><b>${month.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' })}</b><button data-a="month" data-n="1" aria-label="Mes siguiente">›</button></div>
    <div class="cal">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<span>${d}</span>`).join('')}${'<span></span>'.repeat(blanks)}${cells}</div>
    <p class="muted">${inMonth} días entrenados este mes</p>
    <h2>${fmt(picked + 'T12:00')}</h2>` +
    sel.map(s => `<div class="card" data-id="${s.id}"><b>${esc(s.title)}</b><p class="muted">${s.minutes ? 'Duración: ' + s.minutes + ' min' : 'Sin duración'}</p>
      ${s.exercises.map(e => `<p><b>${esc(e.name)}</b>${e.equip ? ` (${e.equip})` : ''}<br>${esc(setsText(e.sets, isAssisted(e)))}</p>`).join('')}
      <button class="link" data-a="editSession">Corregir</button><button class="link" data-a="minutes">Cambiar duración</button></div>`).join('') +
    (picked > today ? '' : !r ? '<p class="muted">Importa una rutina para agregar entrenamientos.</p>' : `<div class="card">Agregar un entrenamiento de este día
      <select id="pastDay">${r.days.map((d, i) => `<option value="${i}">${esc(d.title)}</option>`).join('')}</select>
      <button class="btn" data-a="addPast">Agregar</button></div>`);
}

function progress() {
  const names = new Map();
  db.sessions.forEach(s => s.exercises.forEach(e => names.set(keyOf(e), { label: e.name + (e.equip ? ` (${e.equip})` : ''), assisted: isAssisted(e) })));
  if (!names.size) return view.innerHTML = '<h1>Progreso</h1><div class="card">Aquí verás tus gráficas cuando termines tu primer entrenamiento.</div>';
  if (!names.has(chartKey)) chartKey = names.keys().next().value;
  const h = historyOf(db.sessions, chartKey).reverse();
  const weighted = h.some(x => x.sets.some(s => +s.w));
  const { assisted } = names.get(chartKey);
  const val = x => assisted ? bestWeight(x.sets, true) : Math.max(...x.sets.map(s => parseFloat(weighted ? s.w : s.r) || 0));
  const v = h.map(val), min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
  const px = i => h.length === 1 ? 180 : 44 + i * 296 / (h.length - 1), py = n => max === min ? 90 : 150 - (n - min) * 120 / span;
  view.innerHTML = `<h1>Progreso</h1><select id="chart">${[...names].sort((a, b) => a[1].label.localeCompare(b[1].label)).map(([k, n]) => `<option value="${esc(k)}" ${k === chartKey ? 'selected' : ''}>${esc(n.label)}</option>`).join('')}</select>
    <div class="card"><b>${assisted ? 'Ayuda mínima (lb): si baja, vas progresando' : weighted ? 'Peso máximo (lb)' : 'Mejor serie (reps o tiempo)'}</b>
    <svg viewBox="0 0 360 180" role="img" aria-label="Gráfica de progreso">
      ${(max === min ? [max] : [max, min]).map(n => `<line x1="40" x2="350" y1="${py(n)}" y2="${py(n)}" class="grid"/><text x="0" y="${py(n) + 4}">${n}</text>`).join('')}
      <polyline points="${v.map((n, i) => px(i) + ',' + py(n)).join(' ')}"/>
      ${v.map((n, i) => `<circle cx="${px(i)}" cy="${py(n)}" r="4"/>`).join('')}
      <text x="40" y="175">${fmt(h[0].date)}</text>${h.length > 1 ? `<text x="350" y="175" text-anchor="end">${fmt(h.at(-1).date)}</text>` : ''}
    </svg></div>` + h.slice().reverse().map(x => `<div class="card"><b>${fmt(x.date)}</b><br>${esc(setsText(x.sets, assisted))}</div>`).join('');
}

function history() {
  view.innerHTML = '<h1>Historial</h1>' + (db.sessions.length ? [...db.sessions].sort((a, b) => b.date.localeCompare(a.date)).map(s =>
    `<details class="card" data-id="${s.id}"><summary><b>${fmt(s.date)}</b> · ${esc(s.title)}${s.minutes ? ' · ' + s.minutes + ' min' : ''}</summary>
      ${s.exercises.map(e => `<p><b>${esc(e.name)}</b>${e.equip ? ` (${e.equip})` : ''}<br>${esc(setsText(e.sets, isAssisted(e)))}</p>`).join('')}
      <button class="link" data-a="editSession">Corregir</button><button class="link danger" data-a="delSession">Borrar</button></details>`).join('')
    : '<div class="card">Todavía no hay entrenamientos.</div>');
}

function data() {
  view.innerHTML = `<h1>Respaldo</h1><div class="card">Tus datos viven solo en este iPhone. Guarda un respaldo en Archivos o iCloud Drive cada semana.<br>
    <span class="muted">Último respaldo: ${db.lastBackup ? fmt(db.lastBackup) : 'nunca'}</span></div>
    <button class="btn primary" data-a="export">Guardar respaldo</button>
    <label class="btn">Restaurar respaldo<input type="file" id="restore" accept=".json,application/json" hidden></label>`;
}

async function exportData() {
  const stamp = new Date().toISOString();
  const file = new File([JSON.stringify({ ...db, lastBackup: stamp })], `respaldo-gym-${stamp.slice(0, 10)}.json`, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); }
    db.lastBackup = stamp; save(); render();
  } catch (e) { if (e.name !== 'AbortError') alert('No se pudo guardar el respaldo.'); }
}

async function restore(file) {
  try {
    const d = JSON.parse(await file.text());
    if (!Array.isArray(d.sessions) || !Array.isArray(d.routines)) throw 0;
    if (!confirm(`El respaldo tiene ${d.sessions.length} entrenamientos y reemplazará lo que hay ahora. ¿Continuar?`)) return;
    db = { ...empty(), ...d }; open = null; save(); go('train');
  } catch { alert('Ese archivo no es un respaldo válido.'); }
}

document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-a], [data-tab]'); if (!b) return;
  if (b.dataset.tab) return go(b.dataset.tab);
  const a = b.dataset.a, box = b.closest('[data-e]'), j = box && +box.dataset.e;
  if (a === 'start') return start(+b.dataset.i);
  if (a === 'back') return go('train');
  if (a === 'resume') { open = db.current; tab = 'train'; render(); return scrollTo(0, 0); }
  if (a === 'pick') { picked = b.dataset.k; return render(); }
  if (a === 'month') { month = new Date(month.getFullYear(), month.getMonth() + +b.dataset.n, 1); return render(); }
  if (a === 'addPast') {
    if (db.current) return alert('Primero termina o descarta el borrador que tienes abierto.');
    return start(+$('#pastDay').value, new Date(picked + 'T12:00').toISOString());
  }
  if (a === 'export') return exportData();
  if (a === 'finish') return finish();
  if (a === 'cancel') draft = null;
  if (a === 'discard') { if (!confirm('¿Descartar los cambios de este entrenamiento?')) return; db.current = null; open = null; }
  if (a === 'editRoutine') draft = structuredClone(db.routines.find(x => x.id === db.activeId));
  if (a === 'removeEx') draft.days[+box.dataset.d].exercises.splice(j, 1);
  if (a === 'addEx') draft.days[+b.dataset.d].exercises.push({ code: '', name: '', sets: 3, reps: '10-12', rest: '60 seg' });
  if (a === 'saveRoutine') {
    draft.days.forEach(d => d.exercises = d.exercises.filter(e => e.name.trim()));
    db.routines = db.routines.filter(r => r.id !== draft.id).concat(draft); db.activeId = draft.id; draft = null;
  }
  if (a === 'done') {
    const row = b.closest('[data-s]'), s = open.exercises[j].sets[+row.dataset.s];
    const ex = open.exercises[j];
    if (needsEquip(ex.name) && !ex.equip) return alert('Primero elige el equipo que estás usando.');
    if (!s.done) {
      // Si no escribiste nada, se usa el valor anterior que se ve en gris.
      row.querySelectorAll('input').forEach(i => { if (s[i.dataset.f] === '') s[i.dataset.f] = i.placeholder; });
      if (s.r === '') return alert('Anota las repeticiones.');
      if (isAssisted(ex) && s.w === '') return alert('Anota los lb de ayuda (0 si fue sin ayuda).');
    }
    s.done = !s.done;
    keep();
    if (s.done) db.current.lastDone = new Date().toISOString();
  }
  if (a === 'addSet') { open.exercises[j].sets.push({ w: '', r: '', done: false }); keep(); }
  if (a === 'delSet') {
    const sets = open.exercises[j].sets, l = sets.at(-1);
    if (sets.length < 2 || ((l.done || l.w || l.r) && !confirm('¿Borrar la última serie con sus datos?'))) return;
    sets.pop(); keep();
  }
  if (a === 'swap') swapping = swapping === j ? null : j;
  if (a === 'swapToday' || a === 'swapAlways') {
    const name = box.querySelector('.swap').value.trim(), ex = open.exercises[j];
    if (!name) return alert('Escribe el nombre del ejercicio nuevo.');
    if (ex.sets.some(s => s.done || s.w || s.r) && !confirm('Se borrarán las series anotadas en este ejercicio. ¿Continuar?')) return;
    if (a === 'swapAlways') {
      const day = db.routines.find(r => r.id === open.routineId)?.days[open.dayIndex];
      const target = day?.exercises.find(x => x.code === ex.code && x.name === ex.name);
      if (target) target.name = name; else alert('No lo encontré en la rutina; se cambió solo hoy.');
    }
    Object.assign(ex, { name, equip: equipFor(name), sets: Array.from({ length: ex.target }, () => ({ w: '', r: '', done: false })) });
    swapping = null; keep();
  }
  const id = b.closest('[data-id]')?.dataset.id;
  if (a === 'delSession') { if (!confirm('¿Borrar este entrenamiento?')) return; db.sessions = db.sessions.filter(s => s.id !== id); }
  if (a === 'editSession') {
    if (db.current) return alert('Primero termina el entrenamiento que tienes abierto.');
    db.current = open = structuredClone(db.sessions.find(s => s.id === id)); tab = 'train';
  }
  if (a === 'minutes') {
    const ses = db.sessions.find(s => s.id === id), v = prompt('Duración en minutos', ses.minutes || '');
    if (v === null) return;
    ses.minutes = Math.max(0, parseInt(v) || 0);
  }
  save(); render();
});

document.addEventListener('input', ev => {
  const t = ev.target, f = t.dataset.f; if (!f) return;
  const box = t.closest('[data-e]');
  if (draft) {
    if (f === 'rname') draft.name = t.value;
    else if (box) draft.days[+box.dataset.d].exercises[+box.dataset.e][f] = f === 'sets' ? Math.min(12, Math.max(1, parseInt(t.value) || 1)) : t.value;
  } else if (open && !readonly() && (f === 'w' || f === 'r')) {
    keep();
    const s = open.exercises[+box.dataset.e].sets[+t.closest('[data-s]').dataset.s];
    s[f] = f === 'w' ? t.value.replace(',', '.') : t.value;
    save();
  }
});

document.addEventListener('change', ev => {
  const t = ev.target, box = t.closest('[data-e]');
  if (t.id === 'pdf' && t.files[0]) importPdf(t.files[0]);
  else if (t.id === 'restore' && t.files[0]) restore(t.files[0]);
  else if (t.id === 'routine') { db.activeId = t.value; save(); render(); }
  else if (t.id === 'goal') { db.goal = +t.value; save(); render(); }
  else if (t.id === 'chart') { chartKey = t.value; render(); }
  else if (t.dataset.f === 'equip') {
    const e = open.exercises[+box.dataset.e];
    e.equip = t.value; db.equip[norm(e.name)] = t.value; save(); render();
  } else if (t.dataset.f === 'step') { db.steps[keyOf(open.exercises[+box.dataset.e])] = +t.value; save(); render(); }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js');
  navigator.serviceWorker.ready.then(() => { $('#offline').textContent = 'Lista para usar sin señal ✓ · versión 3'; });
}
render();
