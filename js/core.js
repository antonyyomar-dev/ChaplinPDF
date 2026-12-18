'use strict';
/* ==========================================================================
   ChaplinPDF · núcleo: utilidades, estado, visor, historial, carga de PDF y ZIP.
   Todo se procesa en el navegador. Los módulos se comunican mediante window.CP.
   ========================================================================== */
(() => {
  const CP = window.CP = {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const mk = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
  const tick = () => new Promise(r => setTimeout(r, 0));
  const maxW = dims => Math.max(...dims.map(d => d.w));
  const CFG = { minScale: 0.25, maxScale: 4, maxPdfMB: 150, maxImgMB: 15, sigMaxDim: 1400 };

  // Eventos internos: render (capas), ui (controles), doc (documento nuevo), sel, tool, hist
  const hooks = {};
  const on = (e, f) => (hooks[e] ||= []).push(f);
  const emit = (e, ...a) => (hooks[e] || []).forEach(f => f(...a));

  const Toast = {
    show(msg, type = 'info', ms = 4500) {
      const t = mk('div', 'toast ' + type, msg); $('#toasts').append(t);
      requestAnimationFrame(() => t.classList.add('in'));
      setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 300); }, ms);
    }
  };
  const busy = (isOn, msg = 'Procesando…', pct = null) => {
    $('#busyMsg').textContent = msg; $('#busy').classList.toggle('on', isOn);
    const bar = $('#busyBar'); bar.parentElement.hidden = pct == null; bar.style.width = (pct ?? 0) + '%';
  };

  if (!window.pdfjsLib || !window.PDFLib) { Toast.show('No se pudieron cargar las librerías incluidas en el sitio. Recarga la página.', 'error', 12000); return; }
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
  const PDFJS_OPTS = { cMapUrl: 'vendor/cmaps/', cMapPacked: true, standardFontDataUrl: 'vendor/standard_fonts/' };

  /* ---------- Estado compartido ---------- */
  const S = {
    bytes: null, name: '', size: 0, doc: null, pages: [], dims: [], scale: 1, current: 1, tool: 'sign',
    placements: [], selectedId: null,           // elementos añadidos (firmas, textos, marcas), en puntos PDF
    sigs: new Map(), cache: null, raw: null, proc: null, procUrl: '', opts: { threshold: 30, sharpen: 35, ink: 'original' },
    result: null, resultDoc: null, merge: []
  };

    class PdfViewer {
    constructor(box, scroller, { layers = false } = {}) {
      Object.assign(this, { box, scroller, layers, pages: [], dims: [], els: [], layerEls: [], st: [], scale: 1, io: null });
    }
    show(pages, dims, scale) { this.pages = pages; this.dims = dims; this.build(scale); }
    clear() {
      this.st.forEach(s => s.task && s.task.cancel());
      if (this.io) this.io.disconnect();
      this.box.replaceChildren(); this.els = []; this.layerEls = []; this.st = [];
    }
    destroy() { this.clear(); this.pages = []; this.dims = []; }
    build(scale) {
      this.clear(); this.scale = scale;
      // ancho mínimo explícito: centra páginas pequeñas y permite scroll horizontal con zoom alto
      this.box.style.minWidth = maxW(this.dims) * scale + 2 * (parseFloat(getComputedStyle(this.box).paddingLeft) || 0) + 'px';
      this.io = new IntersectionObserver(es => es.forEach(en => {
        const i = +en.target.dataset.i; en.isIntersecting ? this.render(i) : this.release(i);
      }), { root: this.scroller, rootMargin: '900px 0px' });
      this.dims.forEach((d, i) => {
        const p = mk('div', 'page'); p.dataset.i = i; p.dataset.n = `${i + 1}`;
        p.style.width = d.w * scale + 'px'; p.style.height = d.h * scale + 'px';
        const cv = mk('canvas'); p.append(cv);
        let layer = null; if (this.layers) { layer = mk('div', 'sig-layer'); p.append(layer); }
        this.box.append(p); this.els.push(p); this.layerEls.push(layer);
        this.st.push({ canvas: cv, done: false, busy: false, task: null });
        this.io.observe(p);
      });
    }
    async render(i) {
      const st = this.st[i]; if (!st || st.done || st.busy) return;
      st.busy = true; const page = this.pages[i], scale = this.scale;
      try {
        const dpr = Math.min(window.devicePixelRatio || 1, 2), vp = page.getViewport({ scale: scale * dpr });
        st.canvas.width = Math.floor(vp.width); st.canvas.height = Math.floor(vp.height);
        st.task = page.render({ canvasContext: st.canvas.getContext('2d'), viewport: vp });
        await st.task.promise; st.done = true;
      } catch (e) { if (!e || e.name !== 'RenderingCancelledException') console.error(e); }
      finally { st.busy = false; st.task = null; }
    }
    release(i) {
      const st = this.st[i]; if (!st) return;
      if (st.task) st.task.cancel();
      if (st.done) { st.canvas.width = st.canvas.height = 0; st.done = false; }
    }
    currentPage() {
      const r = this.scroller.getBoundingClientRect(), line = r.top + r.height * 0.4; let best = 0, bd = Infinity;
      this.els.forEach((p, i) => { const b = p.getBoundingClientRect(); const d = line < b.top ? b.top - line : line > b.bottom ? line - b.bottom : 0; if (d < bd) { bd = d; best = i; } });
      return best + 1;
    }
  }
  const main = new PdfViewer($('#pages'), $('#viewer'), { layers: true });
  const prev = new PdfViewer($('#previewPages'), $('#previewScroll'));

  /* ---------- Documento ---------- */
  const errMsg = e => {
    const n = e && e.name;
    if (n === 'PasswordException') return 'El PDF está protegido con contraseña. Quita la protección y vuelve a intentarlo.';
    if (n === 'InvalidPDFException' || n === 'FormatError') return 'El archivo está dañado o no es un PDF válido.';
    return (e && e.message) || 'Error desconocido.';
  };
  const Doc = {
    async parse(bytes) {
      const doc = await pdfjsLib.getDocument({ data: bytes.slice(0), ...PDFJS_OPTS }).promise, pages = [], dims = [];
      for (let i = 1; i <= doc.numPages; i++) { const pg = await doc.getPage(i), vp = pg.getViewport({ scale: 1 }); pages.push(pg); dims.push({ w: vp.width, h: vp.height }); }
      return { doc, pages, dims };
    },
    fitScale() { const w = $('#viewer').clientWidth; return w < 150 ? 1 : clamp((w - 64) / maxW(S.dims), CFG.minScale, 1.6); },
    async set(bytes, name, fit) {
      const { doc, pages, dims } = await this.parse(bytes), old = S.doc;
      Object.assign(S, { bytes, doc, pages, dims, size: bytes.length });
      if (name != null) S.name = name;
      S.current = clamp(S.current, 1, dims.length); if (fit) S.scale = this.fitScale();
      document.body.classList.add('has-doc'); main.show(pages, dims, S.scale);
      if (old) old.destroy();
      emit('doc'); emit('render');
    }
  };
  // Abre un archivo local con todas las validaciones
  async function openFile(file) {
    if (!file) return false;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { Toast.show('Archivo no compatible: selecciona un PDF.', 'error'); return false; }
    if (file.size > CFG.maxPdfMB * 1048576) { Toast.show(`El PDF supera ${CFG.maxPdfMB} MB.`, 'error'); return false; }
    if (!(await file.slice(0, 1024).text()).includes('%PDF-')) { Toast.show('Archivo no compatible: no parece un PDF real.', 'error'); return false; }
    if (S.doc && (S.placements.length || History.undo.length) && !confirm('Se perderán los cambios del documento actual. ¿Continuar?')) return false;
    busy(true, 'Abriendo documento…');
    try { await openBytes(new Uint8Array(await file.arrayBuffer()), file.name); Toast.show('Documento cargado.', 'success', 2500); return true; }
    catch (e) { console.error(e); Toast.show('No se pudo abrir el PDF: ' + errMsg(e), 'error', 7000); return false; }
    finally { busy(false); }
  }
  async function openBytes(bytes, name) {
    S.placements = []; S.selectedId = null; S.current = 1;
    await Doc.set(bytes, name, true); History.reset();
  }
  // Sustituye el documento (resultado de una herramienta) conservando el historial
  async function replaceDoc(bytes, name) {
    S.placements = []; S.selectedId = null;
    await Doc.set(bytes, name); History.commit();
  }
  // Bytes del documento con los elementos pendientes ya aplicados (los usan las herramientas de páginas)
  const currentBytes = () => S.placements.length ? CP.buildFinal() : Promise.resolve(S.bytes);
  function closeDoc() {
    main.destroy(); if (S.doc) S.doc.destroy();
    Object.assign(S, { bytes: null, name: '', doc: null, pages: [], dims: [], placements: [], selectedId: null, current: 1, scale: 1, result: null });
    History.reset(); document.body.classList.remove('has-doc'); emit('doc'); emit('render');
  }
  async function checkPdf(bytes) {   // valida un PDF cualquiera y devuelve su número de páginas
    const d = await pdfjsLib.getDocument({ data: bytes.slice(0), ...PDFJS_OPTS }).promise, n = d.numPages; d.destroy(); return n;
  }

  /* ---------- Zoom y navegación ---------- */
  function setScale(ns) {
    ns = clamp(ns, CFG.minScale, CFG.maxScale); if (!S.doc || Math.abs(ns - S.scale) < 0.001) return;
    const v = $('#viewer'), ry = v.scrollTop / Math.max(1, v.scrollHeight), rx = v.scrollLeft / Math.max(1, v.scrollWidth);
    S.scale = ns; main.build(ns); emit('render'); v.scrollTop = ry * v.scrollHeight; v.scrollLeft = rx * v.scrollWidth;
  }
  const fit = () => S.doc && setScale(Doc.fitScale());
  function goTo(n) { if (!S.doc) return; n = clamp(Math.round(n) || 1, 1, S.dims.length); S.current = n; main.els[n - 1].scrollIntoView({ behavior: 'smooth', block: 'start' }); emit('ui'); }

  /* ---------- Historial (deshacer / rehacer) de documento + elementos ---------- */
  const History = {
    undo: [], redo: [], present: null, working: false,
    snap() { return { b: S.bytes, p: JSON.stringify(S.placements) }; },
    reset() { this.undo = []; this.redo = []; this.present = this.snap(); emit('ui'); },
    commit() {
      const n = this.snap(), p = this.present;
      if (p && n.b === p.b && n.p === p.p) return emit('ui');
      if (p) { this.undo.push(p); const cap = S.bytes && S.bytes.length > 2e7 ? 5 : 25; while (this.undo.length > cap) this.undo.shift(); }
      this.redo = []; this.present = n; emit('ui');
    },
    async go(from, to) {
      if (!from.length || this.working) return; this.working = true;
      try {
        to.push(this.present); const st = from.pop(); this.present = st;
        S.placements = JSON.parse(st.p); S.selectedId = null;
        if (st.b !== S.bytes) { busy(true, 'Restaurando…'); try { await Doc.set(st.b); } finally { busy(false); } }
        emit('render'); emit('sel');
      } finally { this.working = false; }
    },
    doUndo() { return this.go(this.undo, this.redo); }, doRedo() { return this.go(this.redo, this.undo); }
  };

  /* ---------- ZIP (sin compresión) y descargas ---------- */
  const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
  function zip(files) {   // files: [{name, data:Uint8Array}] → Blob
    const enc = new TextEncoder(), parts = [], cen = [], u16 = n => [n & 255, n >> 8 & 255], u32 = n => [n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24 & 255];
    let off = 0;
    for (const f of files) {
      const nm = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
      const lh = new Uint8Array([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(sz), ...u32(sz), ...u16(nm.length), ...u16(0)]);
      parts.push(lh, nm, f.data); cen.push({ nm, crc, sz, off }); off += lh.length + nm.length + sz;
    }
    const start = off;
    for (const c of cen) {
      const h = new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c.crc), ...u32(c.sz), ...u32(c.sz), ...u16(c.nm.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(c.off)]);
      parts.push(h, c.nm); off += h.length + c.nm.length;
    }
    parts.push(new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(cen.length), ...u16(cen.length), ...u32(off - start), ...u32(start), 0, 0]));
    return new Blob(parts, { type: 'application/zip' });
  }
  function saveBlob(blob, name) {
    const a = mk('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  /* ---------- Rangos de páginas ("1-3, 5, 8-") ---------- */
  function parseRanges(str, total) {
    const out = [];
    for (const part of str.split(',').map(s => s.trim()).filter(Boolean)) {
      const m = part.match(/^(\d*)\s*-\s*(\d*)$/); let a, b;
      if (m && (m[1] || m[2])) { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : total; }
      else if (/^\d+$/.test(part)) a = b = +part;
      else throw new Error(`Rango no válido: “${part}”.`);
      if (a < 1 || b > total || a > b) throw new Error(`El rango “${part}” está fuera del documento (1–${total}).`);
      out.push([a, b]);
    }
    if (!out.length) throw new Error('Escribe al menos un rango, por ejemplo 1-3, 5.');
    return out;
  }
  const rangesToPages = r => [...new Set(r.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, k) => a + k)))].sort((x, y) => x - y);

  /* ---------- Componentes reutilizables: rejilla de posición y selector de páginas ---------- */
  const POS_LABEL = { tl: 'Arriba izquierda', tc: 'Arriba centro', tr: 'Arriba derecha', ml: 'Centro izquierda', mc: 'Centro', mr: 'Centro derecha', bl: 'Abajo izquierda', bc: 'Abajo centro', br: 'Abajo derecha' };
  function initPosGrids() {
    $$('.posgrid').forEach(el => {
      const rows = el.dataset.mid === '0' ? ['t', 'b'] : ['t', 'm', 'b']; el.classList.toggle('two', rows.length === 2);
      rows.forEach(r => ['l', 'c', 'r'].forEach(c => {
        const b = mk('button', 'pos' + (el.dataset.pos === r + c ? ' on' : '')); b.type = 'button'; b.dataset.p = r + c; b.title = POS_LABEL[r + c]; b.setAttribute('aria-label', POS_LABEL[r + c]);
        b.onclick = () => { el.dataset.pos = r + c; $$('.pos', el).forEach(x => x.classList.toggle('on', x === b)); emit('posgrid', el); }; el.append(b);
      }));
    });
  }
  function initScopes() {
    $$('.scope').forEach(el => {
      const sel = mk('select'); [['cur', 'Solo la página actual'], ['all', 'Todas las páginas'], ['odd', 'Páginas impares'], ['even', 'Páginas pares'], ['range', 'Rango personalizado…']].forEach(([v, t]) => { const o = mk('option', '', t); o.value = v; sel.append(o); });
      sel.value = el.dataset.def || 'all';
      const inp = mk('input'); inp.type = 'text'; inp.placeholder = 'Ej.: 1-3, 5, 8-'; inp.hidden = sel.value !== 'range';
      sel.onchange = () => { inp.hidden = sel.value !== 'range'; if (!inp.hidden) inp.focus(); emit('scope', el); }; inp.oninput = () => emit('scope', el);
      el.append(sel, inp);
    });
  }
  // Devuelve la lista de páginas (1..n) del selector; lanza Error con mensaje claro si el rango no es válido
  function scopePages(el) {
    const v = $('select', el).value, n = S.dims.length, all = Array.from({ length: n }, (_, i) => i + 1);
    if (v === 'cur') return [S.current]; if (v === 'all') return all;
    if (v === 'odd') return all.filter(p => p % 2); if (v === 'even') return all.filter(p => p % 2 === 0);
    return rangesToPages(parseRanges($('input', el).value, n));
  }
  // Posición (x,y en puntos) de una caja w×h dentro de una página según el código de la rejilla
  function posXY(pos, d, w, h, m) {
    const x = pos[1] === 'l' ? m : pos[1] === 'c' ? (d.w - w) / 2 : d.w - w - m;
    const y = pos[0] === 't' ? m : pos[0] === 'm' ? (d.h - h) / 2 : d.h - h - m;
    return { x, y };
  }

  // Zona de arrastrar/seleccionar archivos: handler(files[]) con todos los archivos elegidos
  function setupDrop(zone, input, handler) {
    input.addEventListener('change', () => { const f = [...input.files]; input.value = ''; if (f.length) handler(f); });
    zone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    ['dragenter', 'dragover'].forEach(t => zone.addEventListener(t, e => { e.preventDefault(); zone.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(t => zone.addEventListener(t, () => zone.classList.remove('over')));
    zone.addEventListener('drop', e => { e.preventDefault(); const f = [...e.dataTransfer.files]; if (f.length) handler(f); });
  }

  Object.assign(CP, { setupDrop, $, $$, clamp, uid, mk, fmtSize, tick, maxW, CFG, on, emit, Toast, busy, S, PdfViewer, main, prev, errMsg, Doc, openFile, openBytes, replaceDoc, currentBytes, closeDoc, checkPdf,
    setScale, fit, goTo, History, zip, saveBlob, parseRanges, rangesToPages, initPosGrids, initScopes, scopePages, posXY });
})();
