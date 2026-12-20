'use strict';
/* ==========================================================================
   Texto personalizado, marcas de agua y búsqueda/resaltado de palabras.
   ========================================================================== */
(() => {
  const { $, $$, mk, S, Toast, Editor, on, busy, tick, posXY, scopePages, fontsReady, makeText, makeStamp, clean, goTo } = CP;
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

  /* ---------- Sello o logo propio (imagen) ---------- */
  const IMG = { raw: null, canvas: null, id: null, url: '' };
  const loadImg = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('No se pudo leer la imagen.')); i.src = url; });
  function imgProcess() {
    if (!IMG.raw) return; let c;
    if ($('#imgNoBg').checked) c = CP.SigProc.process(IMG.raw, { threshold: +$('#imgThr').value, sharpen: 0, ink: 'original' });
    else { const sc = Math.min(1, CP.CFG.sigMaxDim / Math.max(IMG.raw.naturalWidth, IMG.raw.naturalHeight)); c = mk('canvas'); c.width = Math.max(1, Math.round(IMG.raw.naturalWidth * sc)); c.height = Math.max(1, Math.round(IMG.raw.naturalHeight * sc)); c.getContext('2d').drawImage(IMG.raw, 0, 0, c.width, c.height); }
    $('#imgWarn').hidden = !!c; IMG.canvas = c; IMG.id = null;
    if (c) { IMG.url = c.toDataURL('image/png'); $('#imgPreview').src = IMG.url; } CP.emit('ui');
  }
  const imgId = () => { if (!IMG.canvas) return null; if (!IMG.id) { IMG.id = CP.uid(); S.sigs.set(IMG.id, { url: IMG.url, ratio: IMG.canvas.height / IMG.canvas.width }); } return IMG.id; };
  async function loadImgFile(file) {
    if (!file) return;
    if (!/\.(png|jpe?g)$/i.test(file.name) && !/^image\/(png|jpeg)$/.test(file.type)) return Toast.show('Formato no compatible: usa PNG, JPG o JPEG.', 'error');
    if (file.size > CP.CFG.maxImgMB * 1048576) return Toast.show(`La imagen supera ${CP.CFG.maxImgMB} MB.`, 'error');
    const h = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (!(h[0] === 0x89 && h[1] === 0x50 && h[2] === 0x4e && h[3] === 0x47) && !(h[0] === 0xff && h[1] === 0xd8)) return Toast.show('El archivo no es una imagen PNG/JPG válida.', 'error');
    const url = URL.createObjectURL(file);
    try { IMG.raw = await loadImg(url); } catch (e) { return Toast.show(e.message, 'error'); } finally { URL.revokeObjectURL(url); }
    // Si la imagen ya tiene transparencia se respeta; si tiene fondo, se quita
    const t = mk('canvas'); t.width = t.height = 64; const tc = t.getContext('2d', { willReadFrequently: true }); tc.drawImage(IMG.raw, 0, 0, 64, 64);
    const d = tc.getImageData(0, 0, 64, 64).data; let alpha = false; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { alpha = true; break; }
    $('#imgNoBg').checked = !alpha; imgProcess(); if (!IMG.canvas) Toast.show('No se detectó contenido en la imagen.', 'warn');
  }
  CP.setupDrop($('#imgDrop'), $('#imgInput'), f => loadImgFile(f[0]));
  $('#btnChangeImg').onclick = () => $('#imgInput').click();
  $('#btnRemoveImg').onclick = () => { IMG.raw = null; IMG.canvas = null; IMG.id = null; CP.emit('ui'); };
  $('#imgNoBg').onchange = imgProcess; $('#imgThr').addEventListener('input', e => { $('#valImgThr').textContent = e.target.value; clearTimeout(IMG.t); IMG.t = setTimeout(imgProcess, 40); });
  bindOut('#imgSize', '#valImgSize', '%'); bindOut('#imgRot', '#valImgRot', '°'); bindOut('#imgOp', '#valImgOp', '%');
  $('#btnAddImg').onclick = () => {
    const id = imgId(); if (!id) return Toast.show('Primero sube tu sello o logo.', 'warn');
    let pages; try { pages = scopePages($('#imgScope')); } catch (e) { return Toast.show(e.message, 'error'); }
    const pos = $('#imgPos').dataset.pos, pct = +$('#imgSize').value, ratio = S.sigs.get(id).ratio;
    const items = pages.map(n => { const d = S.dims[n - 1], w = d.w * pct / 100, h = w * ratio, { x, y } = posXY(pos, d, w, h, Math.min(d.w, d.h) * 0.05); return { type: 'img', page: n, sigId: id, x, y, w, h, rot: +$('#imgRot').value, opacity: +$('#imgOp').value / 100 }; });
    Editor.addItems(items, { select: items.length === 1 }); Toast.show(`Sello añadido en ${items.length} página(s). Puedes moverlo, girarlo o cambiar su tamaño y opacidad.`, 'success');
  };
  on('ui', () => { $('#imgPanel').hidden = !IMG.raw; $('#imgDrop').hidden = !!IMG.raw; $('#btnAddImg').disabled = !(S.doc && IMG.canvas); $('#btnAddImg').textContent = pagesLabel(); });
  const pagesLabel = () => 'Añadir sello';

  /* ---------- Sello de texto ---------- */
  bindOut('#stSize', '#valStSize', ' pt'); bindOut('#stRot', '#valStRot', '°'); bindOut('#stOp', '#valStOp', '%');
  const markPreset = () => $$('#stPresets .chip-btn').forEach(x => x.classList.toggle('on', x.dataset.v === $('#stText').value.trim().toUpperCase()));
  $$('#stPresets .chip-btn').forEach(b => b.onclick = () => { $('#stText').value = b.dataset.v; $('#stColor').value = b.dataset.c; markPreset(); });
  $('#stText').addEventListener('input', markPreset); markPreset();
  $('#btnAddStamp').onclick = async () => {
    await fontsReady; let pages; try { pages = scopePages($('#stScope')); } catch (e) { return Toast.show(e.message, 'error'); }
    const date = new Date().toLocaleDateString('es', { day: '2-digit', month: '2-digit', year: 'numeric' }), pos = $('#stPos').dataset.pos;
    const sub = [$('#stSub').value.trim(), $('#stDate').checked ? date : ''].filter(Boolean).join(' · ');
    const items = pages.map(n => {
      const d = S.dims[n - 1], it = makeStamp({ page: n, text: $('#stText').value.trim(), sub, size: +$('#stSize').value, color: $('#stColor').value, opacity: +$('#stOp').value / 100, rot: +$('#stRot').value, border: $('#stBorder').value });
      const { x, y } = posXY(pos, d, it.w, it.h, Math.min(d.w, d.h) * 0.08); it.x = x; it.y = y; return it;
    });
    if (!items.length || !items[0].text.trim()) return Toast.show('Escribe el texto del sello.', 'warn');
    Editor.addItems(items, { select: items.length === 1 }); Toast.show(`Sello añadido en ${items.length} página(s). Puedes moverlo, girarlo o cambiar su tamaño y color.`, 'success');
  };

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
    $('#btnAddText').disabled = !doc; $('#btnAddText').textContent = `Añadir texto a la página ${S.current}`; $('#btnAddWm').disabled = !doc; $('#btnAddStamp').disabled = !doc;
    $('#btnFind').disabled = !doc || !$('#fTerm').value.trim(); $('#btnMarkManual').disabled = !doc; $('#btnMarkManual').textContent = `Añadir marca manual en la página ${S.current}`;
  });
})();
