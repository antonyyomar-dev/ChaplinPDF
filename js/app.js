'use strict';
/* ==========================================================================
   Aplicación: navegación (inicio / herramientas), barra superior, vista previa,
   descarga, atajos de teclado y tema claro/oscuro.
   ========================================================================== */
(() => {
  const { $, $$, S, Toast, busy, on, emit, History, Editor, main, prev, Doc, saveBlob, openFile, closeDoc, errMsg, clamp, setupDrop, setScale, fit, goTo } = CP;
  CP.initPosGrids(); CP.initScopes();

  /* ---------- Vistas y herramientas ---------- */
  const setView = v => { document.body.dataset.view = v; if (v === 'home') { $('#homeResume').hidden = !S.doc; $('#resumeName').textContent = S.name; } emit('ui'); };
  function setTool(t) {
    S.tool = t; document.body.dataset.tool = t;
    $$('.tool').forEach(s => s.hidden = s.dataset.t !== t); $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    Editor.setGhosts([]); emit('tool', t); emit('ui');
  }
  const openTool = t => { setTool(t); setView('work'); };
  $$('#cards .card').forEach(c => c.onclick = () => openTool(c.dataset.t));
  $$('#tabs button').forEach(b => b.onclick = () => setTool(b.dataset.t));
  $('#brand').onclick = e => { e.preventDefault(); setView('home'); };
  $('#homeResume').onclick = () => setView('work');

  /* ---------- Apertura de PDF ---------- */
  async function openPdf(files) {
    const fromHome = document.body.dataset.view === 'home'; if (fromHome) setView('work');
    const ok = await openFile(files[0]); if (!ok && fromHome && !S.doc) setView('home');
  }
  setupDrop($('#homeDrop'), $('#pdfInput'), openPdf); setupDrop($('#pdfDrop2'), $('#pdfInput2'), openPdf);
  const viewer = $('#viewer');
  viewer.addEventListener('dragover', e => { if ([...(e.dataTransfer.types || [])].includes('Files')) e.preventDefault(); });
  viewer.addEventListener('drop', e => { if (e.dataTransfer.files.length) { e.preventDefault(); openPdf([...e.dataTransfer.files]); } });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => { if (!e.target.closest || !e.target.closest('.drop,#viewer')) e.preventDefault(); });

  /* ---------- Barra superior ---------- */
  $('#btnUndo').onclick = () => History.doUndo(); $('#btnRedo').onclick = () => History.doRedo();
  $('#btnPrev').onclick = () => goTo(S.current - 1); $('#btnNext').onclick = () => goTo(S.current + 1);
  $('#pageInput').onchange = e => goTo(+e.target.value);
  $('#btnZoomIn').onclick = () => setScale(S.scale * 1.2); $('#btnZoomOut').onclick = () => setScale(S.scale / 1.2); $('#btnFit').onclick = fit;
  $('#btnReset').onclick = () => {
    if ((S.placements.length || History.undo.length) && !confirm('Se descartarán los cambios y se cerrará el documento. ¿Continuar?')) return;
    closeDoc(); Toast.show('Documento cerrado. No se guardó nada en el navegador.', 'info', 2500);
  };
  const setTheme = t => { document.documentElement.dataset.theme = t; $('#btnTheme use').setAttribute('href', t === 'dark' ? '#i-sun' : '#i-moon'); try { localStorage.setItem('cp-theme', t); } catch { } };
  $('#btnTheme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  let saved = null; try { saved = localStorage.getItem('cp-theme'); } catch { } setTheme(saved === 'dark' ? 'dark' : 'light');

  /* ---------- Visor: página actual, zoom con Ctrl+rueda, deseleccionar ---------- */
  let scrollRaf = 0, pending = null;
  viewer.addEventListener('scroll', () => {
    cancelAnimationFrame(scrollRaf);
    scrollRaf = requestAnimationFrame(() => { if (!S.doc || S.tool === 'org') return; const c = main.currentPage(); if (c !== S.current) { S.current = c; emit('ui'); } });
  });
  viewer.addEventListener('wheel', e => {
    if (!(e.ctrlKey || e.metaKey) || !S.doc || S.tool === 'org') return; e.preventDefault();
    pending = (pending || S.scale) * (e.deltaY < 0 ? 1.1 : 1 / 1.1);
    clearTimeout(viewer._t); viewer._t = setTimeout(() => { setScale(pending); pending = null; }, 60);
  }, { passive: false });
  viewer.addEventListener('pointerdown', e => { if (!e.target.closest('.it') && S.selectedId) Editor.select(null); });

  /* ---------- Vista previa y descarga ---------- */
  async function confirmAndPreview() {
    if (!S.doc) return; busy(true, 'Preparando vista previa…');
    try {
      S.result = S.placements.length ? await CP.buildFinal() : S.bytes.slice(0);
      const { doc, pages, dims } = await Doc.parse(S.result); if (S.resultDoc) S.resultDoc.destroy(); S.resultDoc = doc;
      $('#modal').classList.add('on'); $('#modal').setAttribute('aria-hidden', 'false');
      prev.show(pages, dims, clamp(($('#previewScroll').clientWidth - 48) / CP.maxW(dims), 0.3, 1.4)); $('#previewScroll').scrollTop = 0;
    } catch (e) { console.error(e); Toast.show('No se pudo generar el PDF: ' + errMsg(e), 'error', 7000); } finally { busy(false); }
  }
  function closeModal() {
    $('#modal').classList.remove('on'); $('#modal').setAttribute('aria-hidden', 'true');
    setTimeout(() => { prev.destroy(); if (S.resultDoc) { S.resultDoc.destroy(); S.resultDoc = null; } S.result = null; }, 300);   // libera los archivos temporales
  }
  $('#btnConfirm').onclick = confirmAndPreview; $('#btnBack').onclick = $('#btnCloseModal').onclick = closeModal;
  $('#modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal') closeModal(); });
  $('#btnDownload').onclick = () => {
    if (!S.result) return; const tag = S.placements.some(p => p.type === 'sig') ? '-firmado' : '-editado';
    saveBlob(new Blob([S.result], { type: 'application/pdf' }), (S.name || 'documento').replace(/\.pdf$/i, '') + tag + '.pdf');
    Toast.show('PDF descargado. El archivo original no se modificó.', 'success');
  };

  /* ---------- Atajos ---------- */
  document.addEventListener('keydown', e => {
    if (e.target.matches && e.target.matches('input:not([type=range]):not([type=checkbox]):not([type=radio]),select,textarea')) return;
    if ($('#modal').classList.contains('on')) { if (e.key === 'Escape') closeModal(); return; }
    if (document.body.dataset.view !== 'work') return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? History.doRedo() : History.doUndo(); }
    else if (mod && k === 'y') { e.preventDefault(); History.doRedo(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && S.selectedId) { e.preventDefault(); Editor.remove(S.selectedId); }
    else if (e.key === 'Escape') Editor.select(null);
    else if (S.selectedId && e.key.startsWith('Arrow')) {
      e.preventDefault(); const p = CP.sel(), st = e.shiftKey ? 10 : 1;
      p.x += e.key === 'ArrowRight' ? st : e.key === 'ArrowLeft' ? -st : 0; p.y += e.key === 'ArrowDown' ? st : e.key === 'ArrowUp' ? -st : 0;
      Editor.fit(p); Editor.refresh(p); clearTimeout(Editor._nt); Editor._nt = setTimeout(() => History.commit(), 400);
    }
  });

  /* ---------- Estado de la interfaz ---------- */
  on('ui', () => {
    const doc = !!S.doc;
    $('#btnUndo').disabled = !History.undo.length; $('#btnRedo').disabled = !History.redo.length;
    ['btnPrev', 'btnNext', 'pageInput', 'btnZoomIn', 'btnZoomOut', 'btnFit', 'btnReset', 'btnConfirm'].forEach(id => $('#' + id).disabled = !doc);
    $('#pageTotal').textContent = doc ? S.dims.length : 0; $('#pageInput').max = S.dims.length || 1;
    if (document.activeElement !== $('#pageInput')) $('#pageInput').value = S.current;
    $('#zoomLabel').textContent = Math.round(S.scale * 100) + '%';
    $('#docInfo').hidden = !doc; if (doc) { $('#docName').textContent = S.name; $('#docMeta').textContent = `${S.dims.length} pág. · ${CP.fmtSize(S.size)}`; }
  });
  setTool('sign'); setView('home'); emit('ui'); emit('sel');
})();
