'use strict';
/* ==========================================================================
   Herramientas de páginas: organizar (reordenar, rotar, eliminar), unir, dividir y numerar.
   ========================================================================== */
(() => {
  const { $, $$, mk, S, Toast, busy, tick, on, emit, Editor, fmtSize, setupDrop, scopePages, parseRanges, rangesToPages, posXY, zip, saveBlob, fontsReady, makeText, currentBytes, replaceDoc, openBytes, checkPdf, errMsg } = CP;
  const { PDFDocument, degrees } = PDFLib;
  const baseName = () => (S.name || 'documento').replace(/\.pdf$/i, '');
  // Carga con pdf-lib y normaliza atributos heredados (tamaño, rotación) para copiar páginas sin perder nada
  async function loadLib(bytes) { const d = await PDFDocument.load(bytes.slice(0), { ignoreEncryption: true }); d.getPages().forEach(p => p.node.normalize && p.node.normalize()); return d; }
  const pdfBlob = d => new Blob([d], { type: 'application/pdf' });

  /* ======================= ORGANIZAR ======================= */
  const grid = $('#grid'); let io = null, drag = null, ignoreClick = false;
  const cells = () => [...grid.children];
  const isDirty = cs => cs.length !== S.pages.length || cs.some((c, k) => c._it.rot || c._it.i !== k);

  function mkCell(i) {
    const c = mk('div', 'cell'), vp = S.pages[i].getViewport({ scale: 1 }), ar = vp.width / vp.height; c._it = { i, rot: 0, ar };
    c.innerHTML = '<div class="thumb"><canvas></canvas></div><span class="num"></span><div class="cbtns"><button type="button" data-a="l" title="Girar a la izquierda">↺</button><button type="button" data-a="r" title="Girar a la derecha">↻</button><button type="button" data-a="d" title="Eliminar página">✕</button></div><span class="grip" title="Arrastra para reordenar">⠿</span>';
    const cv = $('canvas', c); cv.style.aspectRatio = ar; if (ar >= 1) { cv.style.width = '100%'; } else { cv.style.height = '100%'; }
    return c;
  }
  async function renderThumb(c) {
    const it = c._it, pg = S.pages[it.i], cv = $('canvas', c), vp0 = pg.getViewport({ scale: 1 }), k = Math.min(2, 240 / Math.max(vp0.width, vp0.height)), vp = pg.getViewport({ scale: k });
    cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
    try { await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise; } catch (e) { console.warn(e); }
  }
  function orgBuild() {
    if (io) io.disconnect(); grid.replaceChildren();
    if (S.doc) {
      io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { io.unobserve(en.target); renderThumb(en.target); } }), { root: $('#viewer'), rootMargin: '500px' });
      S.pages.forEach((_, i) => { const c = mkCell(i); grid.append(c); io.observe(c); });
    }
    renumber(); orgInfo();
  }
  function renumber() { cells().forEach((c, k) => $('.num', c).textContent = k + 1); }
  function orgInfo() {
    const cs = cells(), n = cs.length, k = cs.filter(c => c.classList.contains('sel')).length, dirty = isDirty(cs), doc = !!S.doc;
    $('#orgInfo').textContent = doc ? `${n} página(s) · ${k} seleccionada(s)` : 'Abre un PDF para empezar.';
    $('#btnRotL').disabled = $('#btnRotR').disabled = $('#btnOrgAll').disabled = !doc;
    $('#btnOrgAll').textContent = n && k === n ? 'Quitar selección' : 'Seleccionar todo'; $('#btnOrgDel').disabled = !(k > 0 && k < n);
    $('#btnOrgApply').disabled = $('#btnOrgReset').disabled = !dirty;
  }
  const rotCell = (c, d) => { const it = c._it; it.rot = (it.rot + d + 360) % 360; $('canvas', c).style.transform = `rotate(${it.rot}deg)`; };
  const targets = () => { const s = cells().filter(c => c.classList.contains('sel')); return s.length ? s : cells(); };
  function delCells(list) { if (list.length >= cells().length) return Toast.show('El documento debe conservar al menos una página.', 'warn'); list.forEach(c => c.remove()); renumber(); orgInfo(); }

  grid.addEventListener('click', e => {
    if (ignoreClick) return; const c = e.target.closest('.cell'); if (!c) return; const b = e.target.closest('button[data-a]');
    if (b) { const a = b.dataset.a; if (a === 'd') delCells([c]); else { rotCell(c, a === 'l' ? -90 : 90); orgInfo(); } return; }
    if (!e.target.closest('.grip')) { c.classList.toggle('sel'); orgInfo(); }
  });
  $('#btnRotL').onclick = () => { targets().forEach(c => rotCell(c, -90)); orgInfo(); };
  $('#btnRotR').onclick = () => { targets().forEach(c => rotCell(c, 90)); orgInfo(); };
  $('#btnOrgDel').onclick = () => delCells(cells().filter(c => c.classList.contains('sel')));
  $('#btnOrgAll').onclick = () => { const cs = cells(), all = cs.every(c => c.classList.contains('sel')); cs.forEach(c => c.classList.toggle('sel', !all)); orgInfo(); };
  $('#btnOrgReset').onclick = () => orgBuild();
  $('#btnOrgApply').onclick = async () => {
    const items = cells().map(c => c._it); if (!items.length) return;
    busy(true, 'Aplicando cambios…');
    try {
      const src = await loadLib(await currentBytes()), out = await PDFDocument.create(), pgs = await out.copyPages(src, items.map(x => x.i));
      pgs.forEach((p, k) => { if (items[k].rot) p.setRotation(degrees((p.getRotation().angle + items[k].rot) % 360)); out.addPage(p); });
      await replaceDoc(await out.save()); Toast.show(`Listo: el documento ahora tiene ${items.length} página(s).`, 'success');
    } catch (e) { console.error(e); Toast.show('No se pudieron aplicar los cambios: ' + errMsg(e), 'error'); } finally { busy(false); }
  };

  // Reordenar arrastrando (ratón: toda la miniatura; táctil: el asa ⠿)
  grid.addEventListener('pointerdown', e => {
    const c = e.target.closest('.cell'); if (!c || e.target.closest('.cbtns')) return;
    if (e.pointerType === 'mouse' ? e.button !== 0 : !e.target.closest('.grip')) return;
    drag = { c, sx: e.clientX, sy: e.clientY, on: false, pid: e.pointerId, g: null, ox: 0, oy: 0 };
  });
  window.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pid) return;
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
      const r = drag.c.getBoundingClientRect(), g = mk('div', 'dragghost'), cv = mk('canvas'), src = $('canvas', drag.c);
      cv.width = src.width || 10; cv.height = src.height || 10; try { cv.getContext('2d').drawImage(src, 0, 0); } catch { } g.append(cv); g.style.width = r.width + 'px'; g.style.height = r.height + 'px'; document.body.append(g);
      Object.assign(drag, { on: true, g, ox: e.clientX - r.left, oy: e.clientY - r.top }); drag.c.classList.add('ph');
    }
    drag.g.style.left = e.clientX - drag.ox + 'px'; drag.g.style.top = e.clientY - drag.oy + 'px';
    const el = document.elementFromPoint(e.clientX, e.clientY), over = el && el.closest && el.closest('.cell');
    if (over && over !== drag.c && over.parentNode === grid) grid.insertBefore(drag.c, drag.c.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING ? over.nextSibling : over);
    const v = $('#viewer'), vr = v.getBoundingClientRect(); if (e.clientY < vr.top + 50) v.scrollTop -= 16; else if (e.clientY > vr.bottom - 50) v.scrollTop += 16;
  });
  const endDrag = e => {
    if (!drag || e.pointerId !== drag.pid) return;
    if (drag.on) { drag.g.remove(); drag.c.classList.remove('ph'); ignoreClick = true; setTimeout(() => ignoreClick = false, 0); renumber(); orgInfo(); }
    drag = null;
  };
  window.addEventListener('pointerup', endDrag); window.addEventListener('pointercancel', endDrag);

  /* ======================= UNIR ======================= */
  const mlist = $('#mergeList');
  function renderMerge() {
    mlist.replaceChildren();
    S.merge.forEach((f, i) => {
      const li = mk('li'), nm = mk('span', 'mn', f.name), meta = mk('small', '', `${f.pages} pág. · ${fmtSize(f.size)}`); nm.append(meta);
      const bt = mk('span', 'mb'); [['↑', 'Subir', -1], ['↓', 'Bajar', 1], ['✕', 'Quitar', 0]].forEach(([t, title, d]) => {
        const b = mk('button', 'icon-btn', t); b.title = title; b.type = 'button';
        b.onclick = () => { if (!d) S.merge.splice(i, 1); else { const j = i + d; if (j < 0 || j >= S.merge.length) return; [S.merge[i], S.merge[j]] = [S.merge[j], S.merge[i]]; } renderMerge(); }; bt.append(b);
      }); li.append(nm, bt); mlist.append(li);
    });
    $('#btnMerge').disabled = S.merge.length < 2; $('#btnMerge').textContent = S.merge.length >= 2 ? `Unir ${S.merge.length} archivos` : 'Unir archivos';
  }
  async function addMergeFiles(files) {
    busy(true, 'Leyendo archivos…');
    try {
      for (const f of files) {
        if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') { Toast.show(`“${f.name}” no es un PDF y se omitió.`, 'error'); continue; }
        try { const bytes = new Uint8Array(await f.arrayBuffer()); S.merge.push({ id: CP.uid(), name: f.name, bytes, size: f.size, pages: await checkPdf(bytes) }); }
        catch (e) { Toast.show(`No se pudo leer “${f.name}”: ${errMsg(e)}`, 'error', 6000); }
      }
    } finally { busy(false); renderMerge(); }
  }
  setupDrop($('#mergeDrop'), $('#mergeInput'), addMergeFiles);
  $('#btnMergeCur').onclick = async () => { const bytes = await currentBytes(); S.merge.push({ id: CP.uid(), name: S.name, bytes, size: bytes.length, pages: S.dims.length }); renderMerge(); };
  $('#btnMerge').onclick = async () => {
    const files = S.merge.slice(); if (files.length < 2) return;
    busy(true, 'Uniendo…', 0);
    try {
      const out = await PDFDocument.create();
      for (let k = 0; k < files.length; k++) {
        busy(true, `Uniendo ${k + 1}/${files.length}: ${files[k].name}`, k / files.length * 100); await tick();
        const src = await loadLib(files[k].bytes); (await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p));
      }
      const bytes = await out.save(); S.merge = []; renderMerge();
      if (S.doc) await replaceDoc(bytes, 'unido.pdf'); else await openBytes(bytes, 'unido.pdf');
      CP.fit(); Toast.show(`PDF unido: ${files.length} archivos, ${out.getPageCount()} páginas.`, 'success');
    } catch (e) { console.error(e); Toast.show('No se pudieron unir los archivos: ' + errMsg(e), 'error', 7000); } finally { busy(false); }
  };

  /* ======================= DIVIDIR ======================= */
  function splitJobs() {
    const n = S.dims.length, mode = $('#splitMode').value, b = baseName();
    if (mode === 'each') return S.dims.map((_, i) => ({ name: `${b}-p${i + 1}.pdf`, pages: [i] }));
    const rs = parseRanges($('#splitRanges').value, n);
    if (mode === 'extract') return [{ name: `${b}-extracto.pdf`, pages: rangesToPages(rs).map(p => p - 1) }];
    return rs.map(([a, z], k) => ({ name: `${b}-parte${k + 1}-p${a === z ? a : a + '-' + z}.pdf`, pages: Array.from({ length: z - a + 1 }, (_, j) => a - 1 + j) }));
  }
  function splitInfo() {
    const info = $('#splitInfo'), mode = $('#splitMode').value; $('#splitRangeBox').hidden = mode === 'each'; info.classList.remove('bad');
    $('#splitRangeBox').firstChild.textContent = mode === 'extract' ? 'Páginas a extraer' : 'Rangos de páginas';
    if (!S.doc) { info.textContent = 'Abre un PDF para empezar.'; return; }
    try {
      const j = splitJobs(); info.textContent = j.length === 1 ? `Se creará 1 archivo con ${j[0].pages.length} página(s).` : `Se crearán ${j.length} archivos (ZIP). Documento de ${S.dims.length} páginas.`;
    } catch (e) { info.textContent = $('#splitRanges').value.trim() ? e.message : `Documento de ${S.dims.length} páginas. Escribe los rangos, por ejemplo 1-3, 5, 8-.`; info.classList.toggle('bad', !!$('#splitRanges').value.trim()); }
  }
  $('#splitMode').onchange = splitInfo; $('#splitRanges').oninput = splitInfo;
  $('#btnSplit').onclick = async () => {
    let jobs; try { jobs = splitJobs(); } catch (e) { return Toast.show(e.message, 'error'); }
    busy(true, 'Dividiendo…', 0);
    try {
      const src = await loadLib(await currentBytes()), files = [];
      for (let k = 0; k < jobs.length; k++) {
        const out = await PDFDocument.create(); (await out.copyPages(src, jobs[k].pages)).forEach(p => out.addPage(p)); files.push({ name: jobs[k].name, data: await out.save() });
        if (k % 3 === 0) { busy(true, `Creando archivo ${k + 1}/${jobs.length}`, k / jobs.length * 100); await tick(); }
      }
      if (files.length === 1) saveBlob(pdfBlob(files[0].data), files[0].name); else saveBlob(zip(files), `${baseName()}-dividido.zip`);
      Toast.show(files.length === 1 ? 'Archivo descargado.' : `${files.length} archivos descargados en un ZIP.`, 'success');
    } catch (e) { console.error(e); Toast.show('No se pudo dividir el documento: ' + errMsg(e), 'error', 7000); } finally { busy(false); }
  };

  /* ======================= NUMERAR ======================= */
  async function numItems() {
    await fontsReady; const pages = scopePages($('#numScope')), fmt = $('#numFmt').value, start = Math.round(+$('#numStart').value) || 0, size = +$('#numSize').value, m = +$('#numMargin').value, pos = $('#numPos').dataset.pos, last = S.dims.length + start - 1;
    return pages.map(n => {
      const it = makeText({ page: n, text: fmt.replace('{n}', n - 1 + start).replace('{total}', last), size, color: $('#numColor').value }), { x, y } = posXY(pos, S.dims[n - 1], it.w, it.h, m);
      it.x = x; it.y = y; return it;
    });
  }
  async function numGhost() {
    if (S.tool !== 'num' || !S.doc) return;
    try { Editor.setGhosts((await numItems()).map(it => ({ page: it.page, x: it.x, y: it.y, w: it.w, h: it.h, text: it.text, size: it.size, color: it.color }))); } catch { Editor.setGhosts([]); }
  }
  [['#numSize', '#valNumSize', ' pt'], ['#numMargin', '#valNumMargin', ' pt']].forEach(([i, o, s]) => $(i).addEventListener('input', e => $(o).textContent = e.target.value + s));
  ['#numFmt', '#numStart', '#numSize', '#numMargin', '#numColor'].forEach(id => $(id).addEventListener('input', numGhost));
  on('posgrid', el => { if (el.id === 'numPos') numGhost(); }); on('scope', el => { if (el.id === 'numScope') numGhost(); });
  $('#btnNum').onclick = async () => {
    let items; try { items = await numItems(); } catch (e) { return Toast.show(e.message, 'error'); }
    busy(true, 'Numerando páginas…');
    try { const bytes = await CP.buildFinal(await currentBytes(), items); await replaceDoc(bytes); Editor.setGhosts([]); Toast.show(`Numeración aplicada en ${items.length} página(s).`, 'success'); }
    catch (e) { console.error(e); Toast.show('No se pudo numerar: ' + errMsg(e), 'error'); } finally { busy(false); }
  };

  /* ======================= Integración ======================= */
  on('tool', t => { grid.hidden = t !== 'org'; if (t === 'org') orgBuild(); if (t === 'num') numGhost(); if (t === 'split') splitInfo(); });
  on('doc', () => { if (S.tool === 'org') orgBuild(); if (S.tool === 'num') numGhost(); splitInfo(); });
  on('ui', () => {
    const doc = !!S.doc; $('#btnNum').disabled = !doc; $('#btnSplit').disabled = !doc; $('#btnMergeCur').hidden = !doc;
  });
  renderMerge(); splitInfo();
})();
