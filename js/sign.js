'use strict';
/* ==========================================================================
   Firma: carga de imagen, eliminación de fondo, limpieza y colocación (una o varias páginas).
   ========================================================================== */
(() => {
  const { $, $$, mk, clamp, uid, S, CFG, Toast, Editor, on, emit, setupDrop } = CP;

  /* ---------- Procesado de firma: quita fondo, limpia y afina los trazos ---------- */
  const INK = { original: null, black: [18, 18, 24], blue: [20, 52, 170] };
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  function boxBlur(src, w, h) {
    const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; tmp[i] = (src[x > 0 ? i - 1 : i] + src[i] + src[x < w - 1 ? i + 1 : i]) / 3;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; out[i] = (tmp[y > 0 ? i - w : i] + tmp[i] + tmp[y < h - 1 ? i + w : i]) / 3;
    }
    return out;
  }
  const SigProc = {
    process(img, { threshold, sharpen, ink }) {
      const sc = Math.min(1, CFG.sigMaxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * sc)), h = Math.max(1, Math.round(img.naturalHeight * sc));
      const c = mk('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
      const im = ctx.getImageData(0, 0, w, h), d = im.data, n = w * h;

      // 1) Color del fondo (percentil alto por canal)
      const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
      for (let i = 0; i < n; i++) { hist[0][d[i * 4]]++; hist[1][d[i * 4 + 1]]++; hist[2][d[i * 4 + 2]]++; }
      const bg = hist.map(hs => { let acc = 0, v = 255; for (; v > 0; v--) { acc += hs[v]; if (acc >= n * 0.15) break; } return Math.max(v, 110); });

      // 2) Opacidad según cuánto se oscurece cada pixel respecto al fondo
      const a0 = new Float32Array(n), a1 = new Float32Array(n);
      const lo = threshold / 100 * 0.45, hi = lo + 0.35;
      for (let i = 0; i < n; i++) {
        const r = Math.min(1, d[i * 4] / bg[0]), g = Math.min(1, d[i * 4 + 1] / bg[1]), b = Math.min(1, d[i * 4 + 2] / bg[2]);
        a0[i] = 1 - Math.min(r, g, b);
        a1[i] = smooth(lo, hi, a0[i]);
      }

      // 3) Nitidez ligera (unsharp mask sobre el canal alfa)
      const s = sharpen / 100; let af = a1;
      if (s > 0) {
        const bl = boxBlur(a1, w, h), amt = s * 1.5, gain = 1 + s * 0.4;
        af = new Float32Array(n);
        for (let i = 0; i < n; i++) af[i] = clamp((a1[i] + amt * (a1[i] - bl[i])) * gain, 0, 1);
      }

      // 4) Color de tinta + recorte al área con trazos
      const col = INK[ink]; let minX = w, minY = h, maxX = -1, maxY = -1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x, o = i * 4, a = af[i];
        if (a > 0.04) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
        if (col) { d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; }
        else {
          const k = a0[i];
          if (k > 0.02) for (let ch = 0; ch < 3; ch++) d[o + ch] = clamp((d[o + ch] - bg[ch] * (1 - k)) / k, 0, 255);
          else { d[o] = d[o + 1] = d[o + 2] = 20; }
        }
        d[o + 3] = Math.round(a * 255);
      }
      if (maxX < 0) return null;
      ctx.putImageData(im, 0, 0);
      const pad = Math.round(Math.max(w, h) * 0.01) + 2;
      minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad); maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
      const cw = maxX - minX + 1, ch = maxY - minY + 1;
      const out = mk('canvas'); out.width = cw; out.height = ch;
      out.getContext('2d').drawImage(c, minX, minY, cw, ch, 0, 0, cw, ch);
      return out;
    }
  };

  /* ---------- Carga ---------- */
  const loadImage = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('No se pudo leer la imagen.')); i.src = url; });
  async function loadSignature(file) {
    if (!file) return;
    if (!/\.(png|jpe?g)$/i.test(file.name) && !/^image\/(png|jpeg)$/.test(file.type)) return Toast.show('Formato no compatible: usa PNG, JPG o JPEG.', 'error');
    if (file.size > CFG.maxImgMB * 1048576) return Toast.show(`La imagen supera ${CFG.maxImgMB} MB.`, 'error');
    const h = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (!(h[0] === 0x89 && h[1] === 0x50 && h[2] === 0x4e && h[3] === 0x47) && !(h[0] === 0xff && h[1] === 0xd8)) return Toast.show('El archivo no es una imagen PNG/JPG válida.', 'error');
    const url = URL.createObjectURL(file);
    try { S.raw = await loadImage(url); } catch (e) { return Toast.show(e.message, 'error'); } finally { URL.revokeObjectURL(url); }
    processSig(); if (!S.proc) Toast.show('No se detectaron trazos en la imagen.', 'warn');
  }
  function processSig() {
    if (!S.raw) return;
    const c = SigProc.process(S.raw, S.opts); $('#sigWarn').hidden = !!c;
    if (!c) { S.proc = null; S.procUrl = ''; return emit('ui'); }
    S.proc = c; S.procUrl = c.toDataURL('image/png'); $('#sigPreviewImg').src = S.procUrl; emit('ui');
  }
  let raf = 0; const queue = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(processSig); };
  // Registra la firma procesada actual (se reutiliza si no cambió) y devuelve su id
  function ensureSig() {
    if (!S.proc) return null;
    if (S.cache && S.cache.url === S.procUrl) return S.cache.id;
    const id = uid(); S.sigs.set(id, { url: S.procUrl, ratio: S.proc.height / S.proc.width }); S.cache = { url: S.procUrl, id }; return id;
  }

  /* ---------- Eventos ---------- */
  setupDrop($('#sigDrop'), $('#sigInput'), f => loadSignature(f[0]));
  $('#btnChangeSig').onclick = () => $('#sigInput').click();
  $('#btnRemoveSig').onclick = () => { S.raw = null; S.proc = null; S.procUrl = ''; emit('ui'); };
  $('#optThreshold').oninput = e => { S.opts.threshold = +e.target.value; $('#valThr').textContent = e.target.value; queue(); };
  $('#optSharpen').oninput = e => { S.opts.sharpen = +e.target.value; $('#valSharp').textContent = e.target.value; queue(); };
  $$('input[name=ink]').forEach(r => r.onchange = () => { S.opts.ink = r.value; queue(); });
  $('#sigSize').oninput = e => $('#valSigSize').textContent = e.target.value + '%';
  $('#sigRot').oninput = e => $('#valSigRot').textContent = e.target.value + '°';
  $('#sigAllSize').oninput = e => $('#valSigAll').textContent = e.target.value + '%';

  const sigItem = (id, page, x, y, w, rot) => ({ type: 'sig', page, sigId: id, x, y, w, h: w * S.sigs.get(id).ratio, rot });
  $('#btnAddSig').onclick = () => {
    const id = ensureSig(); if (!id) return Toast.show('Primero sube tu firma.', 'warn');
    const page = S.current, w = S.dims[page - 1].w * (+$('#sigSize').value) / 100, c = Editor.viewCenter(page), h = w * S.sigs.get(id).ratio;
    Editor.addItems([sigItem(id, page, c.x - w / 2, c.y - h / 2, w, +$('#sigRot').value)]);
  };
  // Modelo para «Firmar todas las páginas»: la firma seleccionada o, si no hay, la última que se editó
  const modelSig = () => { const s = CP.sel(); if (s && s.type === 'sig') return s; const l = CP.getP(S.lastSigId); return l && l.type === 'sig' ? l : null; };
  $('#btnSignAll').onclick = () => {
    let pages; try { pages = CP.scopePages($('#sigScope')); } catch (e) { return Toast.show(e.message, 'error'); }
    const tpl = $('#sigUseModel').checked ? modelSig() : null, id = tpl ? tpl.sigId : ensureSig(); if (!id) return Toast.show('Primero sube tu firma.', 'warn');
    const pos = $('#sigPos').dataset.pos, pct = +$('#sigAllSize').value, td = tpl && S.dims[tpl.page - 1];
    if (tpl) pages = pages.filter(n => n !== tpl.page);   // la página del modelo ya tiene su firma
    Editor.addItems(pages.map(n => {
      const d = S.dims[n - 1];
      if (tpl) {   // misma firma, mismo tamaño relativo, mismo giro y misma posición que el modelo
        const w = d.w * tpl.w / td.w, h = w * tpl.h / tpl.w, cx = d.w * (tpl.x + tpl.w / 2) / td.w, cy = d.h * (tpl.y + tpl.h / 2) / td.h;
        return sigItem(id, n, cx - w / 2, cy - h / 2, w, tpl.rot);
      }
      const w = d.w * pct / 100, h = w * S.sigs.get(id).ratio, { x, y } = CP.posXY(pos, d, w, h, d.w * 0.05); return sigItem(id, n, x, y, w, +$('#sigRot').value);
    }), { select: false });
    Toast.show(tpl ? `Se copió la firma de la página ${tpl.page} (mismo tamaño, giro y posición) a ${pages.length} página(s).` : `Firma añadida en ${pages.length} página(s). Puedes ajustar cada una antes de confirmar.`, 'success');
  };
  $('#btnReplaceSig').onclick = () => {
    const p = CP.sel(), id = ensureSig(); if (!p || p.type !== 'sig') return; if (!id) return Toast.show('Sube la nueva firma primero.', 'warn');
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2; p.sigId = id; p.h = p.w * S.sigs.get(id).ratio; p.x = cx - p.w / 2; p.y = cy - p.h / 2;
    Editor.fit(p); Editor.render(); CP.History.commit(); Toast.show('Firma reemplazada.', 'success', 2500);
  };

  // Arrastrar la firma del recuadro hasta una página
  let dragSig = false; const preview = $('#sigPreviewImg'), pagesBox = $('#pages');
  preview.addEventListener('dragstart', e => { dragSig = true; e.dataTransfer.setData('text/plain', 'firma'); e.dataTransfer.effectAllowed = 'copy'; });
  preview.addEventListener('dragend', () => { dragSig = false; });
  pagesBox.addEventListener('dragover', e => { if (dragSig) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  pagesBox.addEventListener('drop', e => {
    if (!dragSig) return; e.preventDefault(); dragSig = false;
    const pe = e.target.closest('.page'), id = ensureSig(); if (!pe || !id) return;
    const page = +pe.dataset.i + 1, r = pe.getBoundingClientRect(), w = S.dims[page - 1].w * (+$('#sigSize').value) / 100, h = w * S.sigs.get(id).ratio;
    Editor.addItems([sigItem(id, page, (e.clientX - r.left) / S.scale - w / 2, (e.clientY - r.top) / S.scale - h / 2, w, +$('#sigRot').value)]);
  });

  const refreshModel = () => {
    const ok = !!S.doc && !!S.proc;
    $('#btnAddSig').disabled = !ok; $('#btnSignAll').disabled = !(S.doc && (S.proc || modelSig())); $('#btnAddSig').textContent = `Añadir a la página ${S.current}`;
    $('#sigPanel').hidden = !S.raw; $('#sigDrop').hidden = !!S.raw;
    const t = S.doc && modelSig(), d = t && S.dims[t.page - 1]; $('#sigModelBox').hidden = !d;
    if (d) $('#sigModelInfo').textContent = `Copiar la firma de la pág. ${t.page} (${Math.round(t.w / d.w * 100)}%, ${Math.round(t.rot)}°, misma posición)`;
  };
  on('ui', refreshModel); on('render', refreshModel); on('sel', refreshModel);
  CP.ensureSig = ensureSig; CP.SigProc = SigProc;
})();
