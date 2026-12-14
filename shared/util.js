// TA Toolbox — shared helpers (plain script, exposes window.TA)
(function () {
  const TA = {};

  TA.$ = (sel, root = document) => root.querySelector(sel);
  TA.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  TA.toast = (msg) => {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.remove('show'), 1600);
  };

  TA.copy = async (text) => {
    try { await navigator.clipboard.writeText(text); TA.toast('복사됨'); }
    catch { TA.toast('복사 실패 — 직접 선택해서 복사하세요'); }
  };

  TA.download = (blob, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  TA.canvasToBlob = (canvas, type = 'image/png', q) =>
    new Promise((res) => canvas.toBlob(res, type, q));

  TA.loadImage = (file) => new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = URL.createObjectURL(file);
  });

  TA.isPow2 = (n) => n > 0 && (n & (n - 1)) === 0;
  TA.nextPow2 = (n) => Math.pow(2, Math.ceil(Math.log2(Math.max(1, n))));
  TA.clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // natural sort: frame_2 < frame_10
  TA.naturalCompare = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

  // Wire a drop zone: element with class .drop containing an <input type=file>
  TA.dropZone = (el, onFiles) => {
    const input = el.querySelector('input[type=file]');
    el.addEventListener('click', () => input && input.click());
    input && input.addEventListener('change', () => { onFiles(Array.from(input.files)); input.value = ''; });
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('over'); });
    el.addEventListener('dragleave', () => el.classList.remove('over'));
    el.addEventListener('drop', (e) => {
      e.preventDefault(); el.classList.remove('over');
      onFiles(Array.from(e.dataTransfer.files));
    });
  };

  // Bind <input type=range> to a sibling <output>
  TA.bindRanges = (root = document) => {
    TA.$$('.range-field', root).forEach((f) => {
      const r = f.querySelector('input[type=range]');
      const o = f.querySelector('output');
      if (!r || !o) return;
      const d = r.dataset.digits ? +r.dataset.digits : (String(r.step).split('.')[1] || '').length;
      const upd = () => { o.textContent = (+r.value).toFixed(d); };
      r.addEventListener('input', upd);
      upd();
    });
  };

  TA.fmt = (n, d = 2) => {
    if (!isFinite(n)) return '—';
    const s = Number(n).toFixed(d);
    return d > 0 ? s.replace(/\.?0+$/, '') : s;
  };

  // ---------- minimal ZIP (store, no compression) ----------
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  TA.crc32 = (bytes) => {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  // files: [{ name, data: Uint8Array }]
  TA.zip = (files) => {
    const enc = new TextEncoder();
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const crc = TA.crc32(f.data);
      const size = f.data.length;
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);
      lh.setUint16(4, 20, true);
      lh.setUint16(6, 0x0800, true); // utf-8 names
      lh.setUint16(8, 0, true);
      lh.setUint32(14, crc, true);
      lh.setUint32(18, size, true);
      lh.setUint32(22, size, true);
      lh.setUint16(26, name.length, true);
      chunks.push(new Uint8Array(lh.buffer), name, f.data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);
      ch.setUint16(4, 20, true);
      ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, size, true);
      ch.setUint32(24, size, true);
      ch.setUint16(28, name.length, true);
      ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + size;
    }
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);
    return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
  };

  TA.canvasToBytes = async (canvas) =>
    new Uint8Array(await (await TA.canvasToBlob(canvas)).arrayBuffer());

  // ---------- PNG encoder (RGBA, 8 or 16 bit, straight alpha — canvas can't do either) ----------
  TA.encodePNG = async (w, h, data, bits = 8) => {
    const bpp = bits === 16 ? 8 : 4;
    const stride = w * bpp + 1;
    const raw = new Uint8Array(stride * h);
    let o = 0;
    for (let y = 0; y < h; y++) {
      raw[o++] = 0;
      const row = y * w * 4;
      if (bits === 16) for (let i = 0; i < w * 4; i++) { const v = data[row + i]; raw[o++] = v >> 8; raw[o++] = v & 255; }
      else for (let i = 0; i < w * 4; i++) raw[o++] = data[row + i];
    }
    const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    const chunk = (type, body) => {
      const out = new Uint8Array(12 + body.length);
      const dv = new DataView(out.buffer);
      dv.setUint32(0, body.length);
      for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
      out.set(body, 8);
      dv.setUint32(8 + body.length, TA.crc32(out.subarray(4, 8 + body.length)));
      return out;
    };
    const ihdr = new Uint8Array(13);
    const dv = new DataView(ihdr.buffer);
    dv.setUint32(0, w); dv.setUint32(4, h);
    ihdr[8] = bits; ihdr[9] = 6;
    const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    return new Blob([sig, chunk('IHDR', ihdr), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))], { type: 'image/png' });
  };

  // decode an image file to straight RGBA pixels without colour management
  TA.readPixels = async (file) => {
    let src;
    try { src = await createImageBitmap(file, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
    catch { src = await TA.loadImage(file); }
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(src, 0, 0);
    return { w: c.width, h: c.height, data: x.getImageData(0, 0, c.width, c.height).data, name: file.name.replace(/\.[^.]+$/, ''), canvas: c };
  };

  // ---------- handoff between tools (IndexedDB, survives page navigation, same origin) ----------
  const idb = () => new Promise((res, rej) => {
    const r = indexedDB.open('ta-handoff', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('h');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  // put an image blob + metadata, then navigate: location.href = '../normal-map/#from=handoff'
  TA.handoffPut = async (blob, meta = {}) => {
    const db = await idb();
    await new Promise((res, rej) => {
      const tx = db.transaction('h', 'readwrite');
      tx.objectStore('h').put({ blob, meta, t: Date.now() }, 'item');
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  };
  // take (and delete) the pending item if this page was opened with #from=handoff
  TA.handoffTake = async () => {
    if (!location.hash.includes('from=handoff')) return null;
    history.replaceState(null, '', location.pathname + location.search);
    const db = await idb();
    return new Promise((res) => {
      const tx = db.transaction('h', 'readwrite');
      const st = tx.objectStore('h');
      const g = st.get('item');
      g.onsuccess = () => { st.delete('item'); const v = g.result; res(v && Date.now() - v.t < 10 * 60 * 1000 ? v : null); };
      g.onerror = () => res(null);
    });
  };

  // feed a File into a TA.dropZone element as if it had been dropped
  TA.feedFile = (el, file) => {
    const dt = new DataTransfer();
    dt.items.add(file);
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  };
  // receive a handoff: calls fn(file, meta) if this page was opened from another tool
  TA.onHandoff = async (fn) => {
    try {
      const v = await TA.handoffTake();
      if (!v) return;
      const file = new File([v.blob], v.meta.name || 'handoff.png', { type: v.blob.type || 'image/png' });
      await fn(file, v.meta || {});
      TA.toast('AI 텍스처 생성기에서 넘어온 이미지를 불러왔어요');
    } catch (e) { console.warn('handoff failed', e); }
  };

  window.TA = TA;
})();
