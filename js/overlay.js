'use strict';
/* ==========================================================================
   Capa de elementos sobre las páginas: firmas, textos/marcas de agua y marcas de
   resaltado. Se mueven, redimensionan y rotan; se aplican al PDF con pdf-lib.
   Coordenadas en puntos PDF (1 pt = 1/72"), independientes del zoom.
   ========================================================================== */
(() => {
  const { $, $$, mk, clamp, uid, S, main, History, Toast, on, emit } = CP;
  const { PDFDocument, StandardFonts, degrees, rgb } = PDFLib;
  const FONT = 'Helvetica,Arial,"Liberation Sans",sans-serif', BASELINE = 0.2535;   // baseline sobre la base de una línea de 1.2·size

  /* ---------- Fuentes estándar (medición y filtrado de caracteres) ---------- */
  const Fonts = {};
  const fontsReady = (async () => { const d = await PDFDocument.create(); Fonts.reg = await d.embedFont(StandardFonts.Helvetica); Fonts.bold = await d.embedFont(StandardFonts.HelveticaBold); })();
  const clean = (t, bold) => { const f = bold ? Fonts.bold : Fonts.reg; return [...t].filter(ch => { try { f.encodeText(ch); return true; } catch { return false; } }).join(''); };
  const measure = (text, size, bold) => ({ w: Math.max(2, (bold ? Fonts.bold : Fonts.reg).widthOfTextAtSize(text || ' ', size)), h: size * 1.2 });
  function makeText(o) {   // {page,text,size,color,bold,opacity,rot,x,y}
    const text = clean(o.text, o.bold), m = measure(text, o.size, o.bold);
    return { type: 'text', page: o.page, text, size: o.size, color: o.color, bold: !!o.bold, opacity: o.opacity ?? 1, rot: o.rot || 0, x: o.x || 0, y: o.y || 0, w: m.w, h: m.h };
  }
  // Sello: texto en negrita (+ línea secundaria) dentro de un borde; el tamaño de la caja sale del texto
  const stampBox = p => { const s = p.size, sz = s * 0.45, mw = Fonts.bold.widthOfTextAtSize(p.text || ' ', s), sw = p.sub ? Fonts.reg.widthOfTextAtSize(p.sub, sz) : 0, px = s * 0.6, py = s * 0.35;
    return { w: Math.max(mw, sw) + 2 * px, h: 2 * py + s * 1.2 + (p.sub ? sz * 1.2 : 0), sz, px, py, mw, sw }; };
  function makeStamp(o) {   // {page,text,sub,size,color,opacity,rot,border,x,y}
    const p = { type: 'stamp', page: o.page, text: clean(o.text, true), sub: clean(o.sub || '', false), size: o.size, color: o.color, opacity: o.opacity ?? 1, rot: o.rot || 0, border: o.border || 'single', x: o.x || 0, y: o.y || 0 };
    const b = stampBox(p); p.w = b.w; p.h = b.h; return p;
  }
  const hexRgb = c => { const n = parseInt(c.slice(1), 16); return rgb((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); };
  const getP = id => S.placements.find(p => p.id === id) || null;
  const sel = () => getP(S.selectedId);
  const nodeOf = id => document.querySelector(`.it[data-id="${id}"]`);

  /* ---------- Editor ---------- */
  const Editor = {
    ghosts: [],
    setGhosts(list) { this.ghosts = list; this.render(); },
    render() {
      main.layerEls.forEach(l => l && l.replaceChildren());
      S.placements.forEach(p => { const l = main.layerEls[p.page - 1]; if (l) l.append(this.build(p)); });
      this.ghosts.forEach(g => { const l = main.layerEls[g.page - 1]; if (l) l.append(this.ghostNode(g)); });
      emit('ui');
    },
    ghostNode(g) {   // vista previa no interactiva (resultados de búsqueda, numeración)
      const k = S.scale, n = mk('div', 'pvbox' + (g.text ? ' pvt' : ''));
      Object.assign(n.style, { left: g.x * k + 'px', top: g.y * k + 'px', width: g.w * k + 'px', height: g.h * k + 'px' });
      if (g.text) { n.textContent = g.text; n.style.font = `400 ${g.size * k}px/${g.h * k}px ${FONT}`; n.style.color = g.color; }
      return n;
    },
    style(n, p) {
      const k = S.scale;
      Object.assign(n.style, { left: p.x * k + 'px', top: p.y * k + 'px', width: p.w * k + 'px', height: p.h * k + 'px', transform: `rotate(${p.rot || 0}deg)` });
      if (p.type === 'img') n.style.opacity = p.opacity ?? 1;
      if (p.type === 'text') { n.style.font = `${p.bold ? 700 : 400} ${p.size * k}px/${p.h * k}px ${FONT}`; n.style.color = p.color; n.style.opacity = p.opacity; }
      if (p.type === 'stamp') {
        const b = stampBox(p), bt = Math.max(0.8, p.size * 0.09);
        n.style.opacity = p.opacity; n.style.color = p.color; n.dataset.border = p.border; n.style.setProperty('--c', p.color); n.style.setProperty('--bt', bt * k + 'px'); n.style.setProperty('--gap', bt * 1.3 * k + 'px');
        $('.t', n).style.font = `700 ${p.size * k}px/${p.size * 1.2 * k}px ${FONT}`; $('.ts', n).style.font = `400 ${b.sz * k}px/${b.sz * 1.2 * k}px ${FONT}`;
      }
      if (p.type === 'hl') { n.dataset.mode = p.mode; n.style.setProperty('--c', p.color); n.style.setProperty('--o', p.opacity); n.style.setProperty('--t', Math.max(1.2, p.h * k * 0.09) + 'px'); }
    },
    refresh(p) { const n = nodeOf(p.id); if (!n) return; const t = $('.t', n); if (t && t.textContent !== p.text) t.textContent = p.text; if (p.type === 'stamp') { const s = $('.ts', n); if (s.textContent !== (p.sub || '')) s.textContent = p.sub || ''; } this.style(n, p); },
    build(p) {
      const n = mk('div', `it it-${p.type}` + (p.id === S.selectedId ? ' selected' : '')); n.dataset.id = p.id;
      if (p.type === 'sig' || p.type === 'img') { const img = new Image(); img.src = S.sigs.get(p.sigId).url; img.draggable = false; n.append(img); }
      else if (p.type === 'text') n.append(mk('span', 't', p.text));
      else if (p.type === 'stamp') { const i = mk('div', 'st-in'); i.append(mk('span', 't', p.text), mk('span', 'ts', p.sub || '')); n.append(i); }
      else n.append(mk('i', 'hlbox'));
      ['nw', 'ne', 'sw', 'se'].forEach(c => { const h = mk('span', 'handle ' + c); h.dataset.corner = c; n.append(h); });
      const del = mk('button', 'it-del', '✕'); del.title = 'Eliminar'; del.addEventListener('click', e => { e.stopPropagation(); this.remove(p.id); });
      n.append(del); this.style(n, p); n.addEventListener('pointerdown', e => this.down(e)); return n;
    },
    select(id) {
      S.selectedId = id; const q = getP(id); if (q && q.type === 'sig') S.lastSigId = id;   // modelo para «Firmar todas las páginas»
      $$('.it').forEach(n => n.classList.toggle('selected', n.dataset.id === id)); emit('sel');
    },
    fit(p) {
      const d = S.dims[p.page - 1];
      if (p.type === 'text' || p.type === 'stamp') { p.x = clamp(p.x + p.w / 2, 0, d.w) - p.w / 2; p.y = clamp(p.y + p.h / 2, 0, d.h) - p.h / 2; return; }
      const r = p.h / p.w; if (p.w > d.w) { p.w = d.w; p.h = p.w * r; } if (p.h > d.h) { p.h = d.h; p.w = p.h / r; }
      p.x = clamp(p.x, 0, d.w - p.w); p.y = clamp(p.y, 0, d.h - p.h);
    },
    addItems(list, { select = true } = {}) {
      list.forEach(p => { p.id = uid(); p.rot = p.rot || 0; this.fit(p); S.placements.push(p); });
      if (select && list.length) { const l = list[list.length - 1]; S.selectedId = l.id; if (l.type === 'sig') S.lastSigId = l.id; }
      this.render(); emit('sel'); History.commit();
    },
    viewCenter(page) {
      const k = S.scale, vr = $('#viewer').getBoundingClientRect(), pr = main.els[page - 1].getBoundingClientRect();
      return { x: (clamp(vr.left + vr.width / 2, pr.left, pr.right) - pr.left) / k, y: (clamp(vr.top + vr.height / 2, pr.top, pr.bottom) - pr.top) / k };
    },
    remove(id) { S.placements = S.placements.filter(p => p.id !== id); if (S.selectedId === id) S.selectedId = null; this.render(); emit('sel'); History.commit(); },
    removeAll() { const n = S.placements.length; S.placements = []; S.selectedId = null; this.render(); emit('sel'); History.commit(); return n; },
    duplicate(id) { const p = getP(id); if (!p) return; const q = { ...p, x: p.x + 14, y: p.y + 14 }; this.addItems([q]); },
    retext(p, patch) {   // cambia texto, tamaño o negrita manteniendo el centro
      Object.assign(p, patch); const m = p.type === 'stamp' ? stampBox(p) : measure(p.text, p.size, p.bold), cx = p.x + p.w / 2, cy = p.y + p.h / 2;
      p.w = m.w; p.h = m.h; p.x = cx - m.w / 2; p.y = cy - m.h / 2; this.fit(p); this.refresh(p);
    },

    drag: null,
    down(e) {
      if (e.target.classList.contains('it-del') || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const node = e.currentTarget, p = getP(node.dataset.id); if (!p) return;
      e.preventDefault(); e.stopPropagation(); const fa = document.activeElement; if (fa && fa !== document.body && fa.blur) fa.blur();   // el teclado (Supr, flechas) pasa al elemento
      this.select(p.id); node.setPointerCapture(e.pointerId);
      this.drag = { mode: e.target.dataset.corner ? 'resize' : 'move', corner: e.target.dataset.corner, id: p.id, node, sx: e.clientX, sy: e.clientY, orig: { ...p }, moved: false, pid: e.pointerId };
      node.onpointermove = ev => this.move(ev); node.onpointerup = node.onpointercancel = ev => this.up(ev);
    },
    move(e) {
      const D = this.drag; if (!D || e.pointerId !== D.pid) return;
      const k = S.scale, dx = (e.clientX - D.sx) / k, dy = (e.clientY - D.sy) / k, p = getP(D.id), o = D.orig;
      if (Math.abs(dx) + Math.abs(dy) > 0.5) D.moved = true;
      if (D.mode === 'move') { p.x = o.x + dx; p.y = o.y + dy; } else this.resize(p, o, dx, dy, D.corner);
      this.style(D.node, p); if (D.mode === 'resize') emit('sel');
    },
    // Redimensiona desde una esquina manteniendo proporción (marcas de resaltado: libre) y la esquina opuesta fija
    resize(p, o, dx, dy, corner) {
      if (o.type === 'hl') {
        let { x, y, w, h } = o;
        if (corner.includes('e')) w = Math.max(4, o.w + dx); else { w = Math.max(4, o.w - dx); x = o.x + o.w - w; }
        if (corner.includes('s')) h = Math.max(3, o.h + dy); else { h = Math.max(3, o.h - dy); y = o.y + o.h - h; }
        return Object.assign(p, { x, y, w, h });
      }
      const sx = corner.includes('e') ? 1 : -1, sy = corner.includes('s') ? 1 : -1, t = o.rot * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
      const lx = dx * c + dy * s, ly = -dx * s + dy * c, ratio = o.h / o.w, d = S.dims[o.page - 1];
      const w1 = o.w + sx * lx, w2 = (o.h + sy * ly) / ratio;
      let w = Math.abs(w1 - o.w) >= Math.abs(w2 - o.w) ? w1 : w2;
      const fr = o.type === 'text' || o.type === 'stamp'; w = clamp(w, fr ? 10 : 20, fr ? d.w * 4 : Math.min(d.w, d.h / ratio)); const h = w * ratio;
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2, ax = -sx * o.w / 2, ay = -sy * o.h / 2;
      const awx = cx + ax * c - ay * s, awy = cy + ax * s + ay * c, nax = -sx * w / 2, nay = -sy * h / 2;
      const ncx = awx - (nax * c - nay * s), ncy = awy - (nax * s + nay * c);
      p.w = w; p.h = h; p.x = ncx - w / 2; p.y = ncy - h / 2; if (fr) p.size = o.size * w / o.w;
    },
    up(e) {
      const D = this.drag; if (!D || e.pointerId !== D.pid) return;
      const p = getP(D.id); D.node.onpointermove = D.node.onpointerup = D.node.onpointercancel = null; this.drag = null;
      if (D.mode === 'move' && D.moved) {   // ¿se soltó sobre otra página?
        const r = D.node.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const idx = main.els.findIndex(pe => { const b = pe.getBoundingClientRect(); return cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom; });
        if (idx >= 0 && idx + 1 !== p.page) { const b = main.els[idx].getBoundingClientRect(); p.page = idx + 1; p.x = (cx - b.left) / S.scale - p.w / 2; p.y = (cy - b.top) / S.scale - p.h / 2; }
      }
      this.fit(p); this.render(); emit('sel'); History.commit();
    }
  };

  /* ---------- Exportación: aplica los elementos sobre una copia del PDF (no toca el original) ---------- */
  async function buildFinal(base = S.bytes, items = S.placements) {
    await fontsReady;
    const out = await PDFDocument.load(base.slice(0), { ignoreEncryption: true, updateMetadata: false });
    const pdfPages = out.getPages(), imgs = new Map(), fonts = {};
    for (const p of items) {
      const target = pdfPages[p.page - 1], pg = S.pages[p.page - 1], vp = pg.getViewport({ scale: 1 }), R = ((pg.rotate % 360) + 360) % 360;
      const [ux, uy] = vp.convertToPdfPoint(p.x + p.w / 2, p.y + p.h / 2);               // centro en el espacio del PDF
      const phi = (-(p.rot || 0) + R) * Math.PI / 180, c = Math.cos(phi), s = Math.sin(phi), hw = p.w / 2, hh = p.h / 2, deg = degrees(phi * 180 / Math.PI);
      const at = (lx, ly) => ({ x: ux + lx * c - ly * s, y: uy + lx * s + ly * c });      // punto local (y hacia arriba) → PDF
      if (p.type === 'sig' || p.type === 'img') {
        if (!imgs.has(p.sigId)) imgs.set(p.sigId, await out.embedPng(await (await fetch(S.sigs.get(p.sigId).url)).arrayBuffer()));
        const o = at(-hw, -hh); target.drawImage(imgs.get(p.sigId), { x: o.x, y: o.y, width: p.w, height: p.h, rotate: deg, opacity: p.opacity ?? 1 });
      } else if (p.type === 'text') {
        if (!p.text.trim()) continue;
        const key = p.bold ? 'b' : 'r'; fonts[key] ||= await out.embedFont(p.bold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica);
        const o = at(-hw, -hh + BASELINE * p.size);
        target.drawText(p.text, { x: o.x, y: o.y, size: p.size, font: fonts[key], color: hexRgb(p.color), opacity: p.opacity, rotate: deg });
      } else if (p.type === 'stamp') {
        const b = stampBox(p), bt = Math.max(0.8, p.size * 0.09), g = bt * 1.3, col = hexRgb(p.color);
        fonts.b ||= await out.embedFont(StandardFonts.HelveticaBold); fonts.r ||= await out.embedFont(StandardFonts.Helvetica);
        const rect = inset => { const o = at(-hw + inset, -hh + inset); target.drawRectangle({ x: o.x, y: o.y, width: p.w - 2 * inset, height: p.h - 2 * inset, borderColor: col, borderWidth: bt, borderOpacity: p.opacity, rotate: deg }); };
        if (p.border !== 'none') rect(bt / 2); if (p.border === 'double') rect(bt + g + bt / 2);
        const top = hh - b.py;
        if (p.text.trim()) { const o1 = at(-b.mw / 2, top - p.size * 1.2 + BASELINE * p.size); target.drawText(p.text, { x: o1.x, y: o1.y, size: p.size, font: fonts.b, color: col, opacity: p.opacity, rotate: deg }); }
        if (p.sub) { const o2 = at(-b.sw / 2, top - p.size * 1.2 - b.sz * 1.2 + BASELINE * b.sz); target.drawText(p.sub, { x: o2.x, y: o2.y, size: b.sz, font: fonts.r, color: col, opacity: p.opacity, rotate: deg }); }
      } else if (p.type === 'hl') {
        const col = hexRgb(p.color), [x1, y1] = vp.convertToPdfPoint(p.x, p.y), [x2, y2] = vp.convertToPdfPoint(p.x + p.w, p.y + p.h);
        const X = Math.min(x1, x2), Y = Math.min(y1, y2), W = Math.abs(x2 - x1), H = Math.abs(y2 - y1), th = Math.max(0.8, p.h * 0.09);
        if (p.mode === 'highlight') target.drawRectangle({ x: X, y: Y, width: W, height: H, color: col, opacity: p.opacity });
        else if (p.mode === 'box') target.drawRectangle({ x: X, y: Y, width: W, height: H, borderColor: col, borderWidth: th, borderOpacity: p.opacity });
        else {
          const yy = p.y + p.h * (p.mode === 'underline' ? 0.92 : 0.52), [ax, ay] = vp.convertToPdfPoint(p.x, yy), [bx, by] = vp.convertToPdfPoint(p.x + p.w, yy);
          target.drawLine({ start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness: th, color: col, opacity: p.opacity });
        }
      }
    }
    return await out.save();
  }

  /* ---------- Panel del elemento seleccionado ---------- */
  const TYPE_NAME = { sig: 'Firma', text: 'Texto', hl: 'Marca', stamp: 'Sello de texto', img: 'Sello' };
  function syncSel() {
    const p = sel(), box = $('#selPanel'); box.hidden = !p; if (!p) return;
    $('#selType').textContent = TYPE_NAME[p.type];
    $$('[data-for]', box).forEach(el => el.hidden = !el.dataset.for.split(' ').includes(p.type));
    const sz = $('#selSize');
    if (p.type === 'sig' || p.type === 'img') { sz.min = 3; sz.max = 90; sz.value = p.w / S.dims[p.page - 1].w * 100; $('#valSelSize').textContent = Math.round(sz.value) + '%'; }
    if (p.type === 'text' || p.type === 'stamp') { sz.min = 6; sz.max = 300; sz.value = p.size; $('#valSelSize').textContent = Math.round(p.size) + ' pt'; if (document.activeElement !== $('#selText')) $('#selText').value = p.text; $('#selBold').checked = !!p.bold; }
    if (p.type === 'stamp') { if (document.activeElement !== $('#selSub')) $('#selSub').value = p.sub || ''; $('#selBorder').value = p.border; }
    $('#selRot').value = p.rot || 0; $('#valSelRot').textContent = Math.round(p.rot || 0) + '°';
    if (p.type !== 'sig') { $('#selOp').value = Math.round(p.opacity * 100); $('#valSelOp').textContent = Math.round(p.opacity * 100) + '%'; $('#selColor').value = p.color || '#000000'; }
    if (p.type === 'hl') $('#selMode').value = p.mode;
  }
  const bind = (id, ev, fn) => $(id).addEventListener(ev, e => { const p = sel(); if (p) { fn(p, e.target); if (ev === 'input') syncValueLabels(p); } });
  function syncValueLabels(p) {
    if (p.type === 'sig' || p.type === 'img') $('#valSelSize').textContent = Math.round(p.w / S.dims[p.page - 1].w * 100) + '%'; else if (p.type === 'text' || p.type === 'stamp') $('#valSelSize').textContent = Math.round(p.size) + ' pt';
    $('#valSelRot').textContent = Math.round(p.rot || 0) + '°'; $('#valSelOp').textContent = Math.round((p.opacity ?? 1) * 100) + '%';
  }
  bind('#selText', 'input', (p, t) => Editor.retext(p, { text: clean(t.value, p.bold) }));
  bind('#selSize', 'input', (p, t) => {
    if (p.type === 'text' || p.type === 'stamp') return Editor.retext(p, { size: +t.value });
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2, r = p.h / p.w; p.w = S.dims[p.page - 1].w * +t.value / 100; p.h = p.w * r; p.x = cx - p.w / 2; p.y = cy - p.h / 2; Editor.fit(p); Editor.refresh(p);
  });
  bind('#selSub', 'input', (p, t) => Editor.retext(p, { sub: clean(t.value, false) }));
  bind('#selBorder', 'change', (p, t) => { p.border = t.value; Editor.refresh(p); History.commit(); });
  $('#selSub').addEventListener('change', () => History.commit());
  bind('#selRot', 'input', (p, t) => { p.rot = +t.value; Editor.refresh(p); });
  bind('#selOp', 'input', (p, t) => { p.opacity = +t.value / 100; Editor.refresh(p); });
  bind('#selColor', 'input', (p, t) => { p.color = t.value; Editor.refresh(p); });
  bind('#selBold', 'change', (p, t) => { Editor.retext(p, { bold: t.checked }); History.commit(); });
  bind('#selMode', 'change', (p, t) => { p.mode = t.value; Editor.refresh(p); History.commit(); });
  ['#selText', '#selSize', '#selRot', '#selOp', '#selColor'].forEach(id => $(id).addEventListener('change', () => History.commit()));
  $('#btnDup').onclick = () => S.selectedId && Editor.duplicate(S.selectedId);
  $('#btnDeleteSel').onclick = () => S.selectedId && Editor.remove(S.selectedId);
  $('#btnClearAll').onclick = () => { const n = Editor.removeAll(); if (n) Toast.show(`Se quitaron ${n} elemento(s). Puedes deshacer con Ctrl+Z.`, 'info'); };

  on('render', () => Editor.render());
  on('sel', syncSel);
  on('ui', () => { const n = S.placements.length; $('#itemCount').textContent = n; $('#btnClearAll').disabled = !n; $('#itemsBar').hidden = !n; });
  Object.assign(CP, { Editor, buildFinal, fontsReady, makeText, makeStamp, clean, hexRgb, getP, sel, nodeOf, FONT });
})();
