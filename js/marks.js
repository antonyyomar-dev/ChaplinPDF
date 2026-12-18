'use strict';
/* ==========================================================================
   Texto personalizado, marcas de agua y búsqueda/resaltado de palabras.
   ========================================================================== */
(() => {
  const { $, $$, mk, S, Toast, Editor, on, busy, tick, posXY, scopePages, fontsReady, makeText, clean, goTo } = CP;
  const bindOut = (id, out, suf) => $(id).addEventListener('input', e => $(out).textContent = e.target.value + suf);
  bindOut('#txtSize', '#valTxtSize', ' pt'); bindOut('#wmSize', '#valWmSize', ' pt'); bindOut('#wmRot', '#valWmRot', '°'); bindOut('#wmOp', '#valWmOp', '%');

  /* ---------- Texto ---------- */
  $('#btnAddText').onclick = async () => {
    await fontsReady; const raw = $('#txtInput').value, page = S.current;
    const it = makeText({ page, text: raw, size: +$('#txtSize').value, color: $('#txtColor').value });
    if (!it.text.trim()) return Toast.show('Escribe un texto con letras latinas, números o símbolos comunes.', 'warn');
    if (it.text !== raw) Toast.show('Se omitieron caracteres que el PDF estándar no admite (por ejemplo emojis).', 'warn');
    const c = Editor.viewCenter(page); it.x = c.x - it.w / 2; it.y = c.y - it.h / 2; Editor.addItems([it]); $('#txtInput').value = '';
  };
  $('#txtInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !$('#btnAddText').disabled) $('#btnAddText').click(); });

  /* ---------- Marca de agua ---------- */
  $$('#wmPresets .chip-btn').forEach(b => b.onclick = () => { $('#wmText').value = b.dataset.v; $$('#wmPresets .chip-btn').forEach(x => x.classList.toggle('on', x === b)); });
  $('#wmText').addEventListener('input', () => $$('#wmPresets .chip-btn').forEach(x => x.classList.toggle('on', x.dataset.v === $('#wmText').value)));
  $('#wmPresets .chip-btn').classList.add('on');
  $('#btnAddWm').onclick = async () => {
    await fontsReady; let pages; try { pages = scopePages($('#wmScope')); } catch (e) { return Toast.show(e.message, 'error'); }
    const text = $('#wmText').value.trim(), pos = $('#wmPos').dataset.pos;
    const items = pages.map(n => {
      const d = S.dims[n - 1], it = makeText({ page: n, text, size: +$('#wmSize').value, color: $('#wmColor').value, bold: true, opacity: +$('#wmOp').value / 100, rot: +$('#wmRot').value });
      const { x, y } = posXY(pos, d, it.w, it.h, Math.min(d.w, d.h) * 0.08); it.x = x; it.y = y; return it;
    });
    if (!items.length || !items[0].text.trim()) return Toast.show('Escribe el texto de la marca de agua.', 'warn');
    Editor.addItems(items, { select: false }); Toast.show(`Marca de agua añadida en ${items.length} página(s). Puedes moverla o ajustarla.`, 'success');
  };

  /* ---------- Buscar y marcar ---------- */
  const COLORS = ['#ffd84d', '#7ddc8a', '#5cc8ff', '#ff8fc7', '#ffa94d', '#ff5c5c'];
  const sw = $('#fSwatches'); sw.dataset.c = COLORS[0];
  COLORS.forEach((c, i) => { const b = mk('button', 'swatch' + (i ? '' : ' on')); b.type = 'button'; b.style.background = c; b.dataset.c = c; b.title = c; sw.append(b); });
  const custom = mk('input', 'swatch custom'); custom.type = 'color'; custom.value = '#ffd84d'; custom.title = 'Otro color'; sw.append(custom);
  sw.addEventListener('click', e => { const b = e.target.closest('.swatch:not(.custom)'); if (!b) return; sw.dataset.c = b.dataset.c; $$('.swatch', sw).forEach(x => x.classList.toggle('on', x === b)); });
  custom.addEventListener('input', () => { sw.dataset.c = custom.value; $$('.swatch', sw).forEach(x => x.classList.toggle('on', x === custom)); });

  const textCache = new Map(); let matches = [];
  const getText = async n => { if (!textCache.has(n)) textCache.set(n, await S.pages[n - 1].getTextContent()); return textCache.get(n); };
  const foldCh = ch => ((ch.normalize('NFD')[0] || ch).toLowerCase()[0]) || ch;     // sin tildes ni mayúsculas, manteniendo la longitud
  const fold = s => s.split('').map(foldCh).join('');
  const isWord = ch => !!ch && /[\p{L}\p{N}]/u.test(ch);
  const mctx = mk('canvas').getContext('2d');

  // Rectángulo (en puntos de la vista a escala 1) de los caracteres [a,b) de un fragmento de texto
  function segRect(tc, sg, a, b, vp) {
    const it = tc.items[sg.idx], [A, B, C, D, E, F] = it.transform, fs = Math.hypot(C, D) || it.height || 10, la = Math.hypot(A, B) || 1, lc = Math.hypot(C, D) || 1;
    mctx.font = `${fs}px ${(tc.styles[it.fontName] || {}).fontFamily || 'sans-serif'}`;
    const total = mctx.measureText(it.str).width, fr = k => total > 0 ? mctx.measureText(it.str.slice(0, k)).width / total : k / it.str.length;
    const t0 = fr(a) * it.width, t1 = fr(b) * it.width, ux = A / la, uy = B / la, vx = C / lc, vy = D / lc;
    const pts = [[t0, -0.2 * fs], [t1, -0.2 * fs], [t1, 0.8 * fs], [t0, 0.8 * fs]].map(([t, h]) => vp.convertToViewportPoint(E + ux * t + vx * h, F + uy * t + vy * h));
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  async function pageMatches(n, q, whole) {
    const tc = await getText(n), vp = S.pages[n - 1].getViewport({ scale: 1 }), segs = []; let str = '';
    tc.items.forEach((it, idx) => { if (typeof it.str !== 'string') return; if (it.str) { segs.push({ idx, s: str.length, e: str.length + it.str.length }); str += it.str; } if (it.hasEOL) str += ' '; });
    const f = fold(str), out = []; let i = 0;
    while ((i = f.indexOf(q, i)) >= 0) {
      const j = i + q.length; if (whole && (isWord(f[i - 1]) || isWord(f[j]))) { i++; continue; }
      const groups = [];   // une los fragmentos de una misma línea en un solo rectángulo
      for (const sg of segs) {
        if (sg.e <= i || sg.s >= j) continue; const r = segRect(tc, sg, Math.max(i, sg.s) - sg.s, Math.min(j, sg.e) - sg.s, vp), cy = r.y + r.h / 2, g = groups.find(g => Math.abs(g.cy - cy) < r.h * 0.5);
        if (g) { const x1 = Math.min(g.x, r.x), y1 = Math.min(g.y, r.y), x2 = Math.max(g.x + g.w, r.x + r.w), y2 = Math.max(g.y + g.h, r.y + r.h); Object.assign(g, { x: x1, y: y1, w: x2 - x1, h: y2 - y1, cy: (y1 + y2) / 2 }); }
        else groups.push({ ...r, cy });
      }
      groups.forEach(g => out.push({ page: n, x: g.x, y: g.y, w: g.w, h: g.h })); i = j;
    }
    return out;
  }
  async function find() {
    const term = $('#fTerm').value.trim(); if (!term) return Toast.show('Escribe una palabra o frase.', 'warn');
    busy(true, 'Buscando…', 0); const q = fold(term), all = [];
    try {
      for (let n = 1; n <= S.pages.length; n++) { all.push(...await pageMatches(n, q, $('#fWhole').checked)); if (n % 5 === 0) { busy(true, `Buscando… página ${n}/${S.pages.length}`, n / S.pages.length * 100); await tick(); } }
    } catch (e) { console.error(e); Toast.show('No se pudo leer el texto del documento: ' + CP.errMsg(e), 'error'); } finally { busy(false); }
    matches = all; Editor.setGhosts(all); showResult(term);
  }
  function showResult(term) {
    const box = $('#fResult'); box.hidden = false; box.replaceChildren();
    if (!matches.length) {
      box.textContent = `Sin coincidencias para “${term}”.`;
      box.append(mk('div', 'hint', 'Solo se puede buscar en PDF con texto real; en documentos escaneados (imágenes) usa la marca manual.')); $('#btnMarkAll').disabled = true; return;
    }
    const per = new Map(); matches.forEach(m => per.set(m.page, (per.get(m.page) || 0) + 1));
    box.append(mk('b', '', `${matches.length} coincidencia(s) en ${per.size} página(s)`));
    const list = mk('div', 'pglist'); per.forEach((c, pg) => { const b = mk('button', 'pgchip', `Pág. ${pg} · ${c}`); b.onclick = () => goTo(pg); list.append(b); }); box.append(list);
    $('#btnMarkAll').disabled = false;
  }
  $('#btnFind').onclick = find;
  $('#fTerm').addEventListener('keydown', e => { if (e.key === 'Enter' && !$('#btnFind').disabled) find(); });
  $('#fTerm').addEventListener('input', () => { matches = []; Editor.setGhosts([]); $('#fResult').hidden = true; $('#btnMarkAll').disabled = true; CP.emit('ui'); });

  const style = () => { const mode = $('input[name=fmode]:checked').value; return { mode, color: sw.dataset.c, opacity: mode === 'highlight' ? 0.4 : 1 }; };
  $('#btnMarkAll').onclick = () => {
    if (!matches.length) return; const st = style(), n = matches.length;
    const items = matches.map(m => ({ type: 'hl', page: m.page, x: m.x, y: m.y, w: m.w, h: m.h, rot: 0, ...st })); matches = []; Editor.ghosts = [];
    Editor.addItems(items, { select: false }); $('#fResult').hidden = true; $('#btnMarkAll').disabled = true;
    Toast.show(`${n} coincidencia(s) marcadas. Puedes cambiar el color o eliminar cada marca.`, 'success');
  };
  $('#btnMarkManual').onclick = () => {
    const page = S.current, c = Editor.viewCenter(page), w = 140, h = 16; Editor.addItems([{ type: 'hl', page, x: c.x - w / 2, y: c.y - h / 2, w, h, rot: 0, ...style() }]);
  };
  on('doc', () => { textCache.clear(); matches = []; $('#fResult').hidden = true; $('#btnMarkAll').disabled = true; });
  on('ui', () => {
    const doc = !!S.doc;
    $('#btnAddText').disabled = !doc; $('#btnAddText').textContent = `Añadir texto a la página ${S.current}`; $('#btnAddWm').disabled = !doc;
    $('#btnFind').disabled = !doc || !$('#fTerm').value.trim(); $('#btnMarkManual').disabled = !doc; $('#btnMarkManual').textContent = `Añadir marca manual en la página ${S.current}`;
  });
})();
