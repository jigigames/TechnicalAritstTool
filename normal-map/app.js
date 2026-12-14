(() => {
  const { $, $$ } = TA;
  const S = {
    mode: 'height',
    inConv: 'gl',
    outConv: 'dx',
    A: null, // { w, h, data: Uint8ClampedArray, name }
    B: null,
    N: null, // Float32Array xyz in OpenGL convention (Y+ = up)
    H: null, // height used (for alpha)
    w: 0, h: 0,
    light: { x: 0.5, y: -0.5 },
  };
  const HINTS = {
    height: '흑백 하이트(범프) 맵에서 탄젠트 노멀맵을 만듭니다.',
    convert: '초록(G) 채널을 뒤집어 DirectX ↔ OpenGL 규약을 바꾸고 재정규화합니다.',
    reconstruct: 'RG만 있는 노멀(BC5 등)에서 B = √(1−R²−G²)로 Z를 복원합니다.',
    blend: 'A(베이스 노멀) 위에 B(디테일 노멀)를 RNM(Reoriented Normal Mapping)으로 합칩니다.',
  };

  TA.bindRanges();

  const inC = $('#inCanvas'), outC = $('#outCanvas'), litC = $('#litCanvas');

  // ---------- UI wiring ----------
  function setMode(m) {
    S.mode = m;
    $$('#modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
    $('#modeHint').textContent = HINTS[m];
    $('#grpHeight').style.display = m === 'height' ? '' : 'none';
    $('#grpIn').style.display = m === 'height' ? 'none' : '';
    $('#grpB').style.display = m === 'blend' ? '' : 'none';
    // sensible default: convert mode flips to the other convention
    if (m === 'convert') setSeg('#outConv', S.inConv === 'gl' ? 'dx' : 'gl');
    process();
  }
  $$('#modes button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  function setSeg(sel, v) {
    $$(sel + ' button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    if (sel === '#inConv') S.inConv = v; else S.outConv = v;
  }
  $$('#inConv button').forEach((b) => b.addEventListener('click', () => {
    setSeg('#inConv', b.dataset.v);
    if (S.mode === 'convert') setSeg('#outConv', b.dataset.v === 'gl' ? 'dx' : 'gl');
    process();
  }));
  $$('#outConv button').forEach((b) => b.addEventListener('click', () => { setSeg('#outConv', b.dataset.v); encodeOut(); renderLit(); }));

  ['#hChannel', '#filter', '#strength', '#blur', '#invertH', '#wrap', '#detailStrength', '#detailTile']
    .forEach((s) => $(s).addEventListener('input', process));
  ['#heightAlpha', '#flipR', '#outBC5'].forEach((s) => $(s).addEventListener('input', () => { encodeOut(); renderLit(); }));
  ['#lightZ', '#spec'].forEach((s) => $(s).addEventListener('input', renderLit));

  async function readImage(file) {
    const img = await TA.loadImage(file);
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    return { w: c.width, h: c.height, data: x.getImageData(0, 0, c.width, c.height).data, name: file.name.replace(/\.[^.]+$/, '') };
  }
  TA.dropZone($('#dropA'), async (files) => {
    const f = files.find((x) => x.type.startsWith('image/')); if (!f) return;
    S.A = await readImage(f);
    $('#dropA span').textContent = `${f.name} (${S.A.w}×${S.A.h})`;
    // guess: a colourful-blue image dropped in height mode is probably already a normal map
    if (S.mode === 'height' && looksLikeNormal(S.A)) {
      TA.toast('노멀맵으로 보입니다 → DX↔GL 변환 모드로 전환');
      setMode('convert');
    } else process();
  });
  TA.dropZone($('#dropB'), async (files) => {
    const f = files.find((x) => x.type.startsWith('image/')); if (!f) return;
    S.B = await readImage(f);
    $('#dropB span').textContent = `${f.name} (${S.B.w}×${S.B.h})`;
    process();
  });
  $('#demoBtn').addEventListener('click', () => { S.A = demoHeight(512); $('#dropA span').textContent = '데모 하이트맵 512×512'; setMode('height'); });

  function looksLikeNormal(img) {
    let sb = 0, n = 0;
    const d = img.data;
    for (let i = 0; i < d.length; i += 4 * 97) { sb += d[i + 2]; n++; }
    const avgB = sb / n;
    let sr = 0, sg = 0;
    for (let i = 0; i < d.length; i += 4 * 97) { sr += d[i]; sg += d[i + 1]; }
    return avgB > 200 && Math.abs(sr / n - 128) < 30 && Math.abs(sg / n - 128) < 30;
  }

  // ---------- processing ----------
  let timer = 0;
  function process() {
    clearTimeout(timer);
    $('#busy').textContent = '처리 중…';
    timer = setTimeout(() => {
      const t0 = performance.now();
      try { run(); } catch (e) { console.error(e); TA.toast('오류: ' + e.message); }
      $('#busy').textContent = S.N ? `${(performance.now() - t0).toFixed(0)} ms` : '';
    }, 30);
  }

  function run() {
    const A = S.A;
    if (!A) { S.N = null; drawInput(); renderStats(); return; }
    S.w = A.w; S.h = A.h;
    drawInput();
    if (S.mode === 'height') heightToNormal();
    else if (S.mode === 'convert') S.N = decodeNormals(A, false);
    else if (S.mode === 'reconstruct') S.N = decodeNormals(A, true);
    else blendDetail();
    encodeOut();
    renderLit();
    renderStats();
  }

  function drawInput() {
    const A = S.A;
    if (!A) { inC.width = inC.height = 2; return; }
    inC.width = A.w; inC.height = A.h;
    inC.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(A.data), A.w, A.h), 0, 0);
  }

  function heightToNormal() {
    const { w, h, data } = S.A;
    const ch = $('#hChannel').value;
    const H = new Float32Array(w * h);
    for (let i = 0, p = 0; i < H.length; i++, p += 4) {
      let v;
      if (ch === 'luma') v = (data[p] * 0.2126 + data[p + 1] * 0.7152 + data[p + 2] * 0.0722) / 255;
      else v = data[p + { r: 0, g: 1, b: 2, a: 3 }[ch]] / 255;
      H[i] = $('#invertH').checked ? 1 - v : v;
    }
    const wrap = $('#wrap').checked;
    const r = +$('#blur').value;
    if (r > 0) { boxBlur(H, w, h, r, wrap); boxBlur(H, w, h, r, wrap); }
    S.H = H;

    const filter = $('#filter').value;
    const k = +$('#strength').value;
    const N = new Float32Array(w * h * 3);
    const ix = (x) => wrap ? (x + w) % w : Math.min(w - 1, Math.max(0, x));
    const iy = (y) => wrap ? (y + h) % h : Math.min(h - 1, Math.max(0, y));
    const [a, b, norm] = filter === 'scharr' ? [3, 10, 32] : [1, 2, 8];
    for (let y = 0; y < h; y++) {
      const y0 = iy(y - 1) * w, y1 = y * w, y2 = iy(y + 1) * w;
      for (let x = 0; x < w; x++) {
        const x0 = ix(x - 1), x2 = ix(x + 1);
        let dx, dy;
        if (filter === 'central') {
          dx = (H[y1 + x2] - H[y1 + x0]) / 2;
          dy = (H[y2 + x] - H[y0 + x]) / 2;
        } else {
          dx = (a * (H[y0 + x2] - H[y0 + x0]) + b * (H[y1 + x2] - H[y1 + x0]) + a * (H[y2 + x2] - H[y2 + x0])) / norm * 2;
          dy = (a * (H[y2 + x0] - H[y0 + x0]) + b * (H[y2 + x] - H[y0 + x]) + a * (H[y2 + x2] - H[y0 + x2])) / norm * 2;
        }
        // image Y points down; OpenGL tangent Y points up → ny = +dh/dy_img
        let nx = -dx * k, ny = dy * k, nz = 1;
        const l = 1 / Math.hypot(nx, ny, nz);
        const o = (y1 + x) * 3;
        N[o] = nx * l; N[o + 1] = ny * l; N[o + 2] = nz * l;
      }
    }
    S.N = N;
  }

  function boxBlur(H, w, h, r, wrap) {
    const tmp = new Float32Array(H.length);
    const n = 2 * r + 1;
    const idx = (v, m) => wrap ? ((v % m) + m) % m : Math.min(m - 1, Math.max(0, v));
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += H[y * w + idx(k, w)];
      for (let x = 0; x < w; x++) {
        tmp[y * w + x] = s / n;
        s += H[y * w + idx(x + r + 1, w)] - H[y * w + idx(x - r, w)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[idx(k, h) * w + x];
      for (let y = 0; y < h; y++) {
        H[y * w + x] = s / n;
        s += tmp[idx(y + r + 1, h) * w + x] - tmp[idx(y - r, h) * w + x];
      }
    }
  }

  // decode an 8-bit normal map into GL-convention float normals
  function decodeNormals(img, reconstruct) {
    const { w, h, data } = img;
    const N = new Float32Array(w * h * 3);
    const flipY = S.inConv === 'dx' ? -1 : 1;
    for (let i = 0, p = 0, o = 0; i < w * h; i++, p += 4, o += 3) {
      let x = data[p] / 127.5 - 1;
      let y = (data[p + 1] / 127.5 - 1) * flipY;
      let z;
      if (reconstruct) z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
      else z = data[p + 2] / 127.5 - 1;
      const l = 1 / (Math.hypot(x, y, z) || 1);
      N[o] = x * l; N[o + 1] = y * l; N[o + 2] = z * l;
    }
    S.H = null;
    return N;
  }

  function blendDetail() {
    const base = decodeNormals(S.A, false);
    if (!S.B) { S.N = base; return; }
    const det = decodeNormals(S.B, false);
    const { w, h } = S.A;
    const bw = S.B.w, bh = S.B.h;
    const k = +$('#detailStrength').value;
    const tile = +$('#detailTile').value;
    const N = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 3;
        const sx = Math.floor(((x / w) * tile * bw)) % bw;
        const sy = Math.floor(((y / h) * tile * bh)) % bh;
        const d = (sy * bw + sx) * 3;
        // detail with strength
        let ux = det[d] * k, uy = det[d + 1] * k, uz = det[d + 2];
        let l = 1 / Math.hypot(ux, uy, uz); ux *= l; uy *= l; uz *= l;
        // RNM: t = n1 + (0,0,1); u = n2 * (-1,-1,1); r = t*dot(t,u)/t.z - u
        const tx = base[o], ty = base[o + 1], tz = base[o + 2] + 1;
        const vx = -ux, vy = -uy, vz = uz;
        const dt = tx * vx + ty * vy + tz * vz;
        let rx = tx * dt / tz - vx, ry = ty * dt / tz - vy, rz = tz * dt / tz - vz;
        l = 1 / (Math.hypot(rx, ry, rz) || 1);
        N[o] = rx * l; N[o + 1] = ry * l; N[o + 2] = rz * l;
      }
    }
    S.N = N;
  }

  // ---------- output ----------
  function encodeOut() {
    if (!S.N) { outC.width = outC.height = 2; return; }
    const { w, h, N } = S;
    outC.width = w; outC.height = h;
    const x = outC.getContext('2d');
    const img = x.createImageData(w, h);
    const d = img.data;
    const fy = S.outConv === 'dx' ? -1 : 1;
    const fx = $('#flipR').checked ? -1 : 1;
    const bc5 = $('#outBC5').checked;
    const ha = $('#heightAlpha').checked && S.H;
    for (let i = 0, o = 0, p = 0; i < w * h; i++, o += 3, p += 4) {
      d[p] = (N[o] * fx * 0.5 + 0.5) * 255 + 0.5;
      d[p + 1] = (N[o + 1] * fy * 0.5 + 0.5) * 255 + 0.5;
      d[p + 2] = bc5 ? 0 : (N[o + 2] * 0.5 + 0.5) * 255 + 0.5;
      d[p + 3] = ha ? S.H[i] * 255 + 0.5 : 255;
    }
    x.putImageData(img, 0, 0);
  }

  // ---------- lighting preview ----------
  let litImg = null;
  function renderLit() {
    if (!S.N) { litC.width = litC.height = 2; return; }
    const { w, h, N } = S;
    const s = Math.min(1, 512 / Math.max(w, h));
    const pw = Math.max(1, Math.round(w * s)), ph = Math.max(1, Math.round(h * s));
    if (litC.width !== pw || litC.height !== ph) { litC.width = pw; litC.height = ph; litImg = null; }
    const x = litC.getContext('2d');
    if (!litImg) litImg = x.createImageData(pw, ph);
    const d = litImg.data;
    // light (GL tangent space: +Y up on screen)
    let lx = S.light.x, ly = S.light.y, lz = +$('#lightZ').value;
    let l = 1 / Math.hypot(lx, ly, lz); lx *= l; ly *= l; lz *= l;
    // half vector with view = (0,0,1)
    let hx = lx, hy = ly, hz = lz + 1; l = 1 / Math.hypot(hx, hy, hz); hx *= l; hy *= l; hz *= l;
    const spec = +$('#spec').value;
    // preview always reads the internal GL normals, but honour R flip so the user sees what they export
    const fx = $('#flipR').checked ? -1 : 1;
    for (let py = 0; py < ph; py++) {
      const sy = Math.min(h - 1, Math.floor(py / s));
      for (let px = 0; px < pw; px++) {
        const sx = Math.min(w - 1, Math.floor(px / s));
        const o = (sy * w + sx) * 3;
        const nx = N[o] * fx, ny = N[o + 1], nz = N[o + 2];
        const nd = Math.max(0, nx * lx + ny * ly + nz * lz);
        const sp = Math.pow(Math.max(0, nx * hx + ny * hy + nz * hz), 48) * spec;
        const c = Math.min(1, 0.08 + nd * 0.78 + sp);
        const p = (py * pw + px) * 4;
        d[p] = c * 235; d[p + 1] = c * 228; d[p + 2] = c * 218; d[p + 3] = 255;
      }
    }
    x.putImageData(litImg, 0, 0);
  }

  litC.addEventListener('mousemove', (e) => {
    const r = litC.getBoundingClientRect();
    S.light.x = ((e.clientX - r.left) / r.width - 0.5) * 2;
    S.light.y = -((e.clientY - r.top) / r.height - 0.5) * 2;
    $('#autoLight').checked = false;
    renderLit();
  });
  let ang = 0, lastT = performance.now();
  function loop(t) {
    const dt = (t - lastT) / 1000; lastT = t;
    if ($('#autoLight').checked && S.N) {
      ang += dt * 1.2;
      S.light.x = Math.cos(ang); S.light.y = Math.sin(ang);
      renderLit();
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  // ---------- stats ----------
  function renderStats() {
    const st = (k, v, c = '') => `<div class="stat"><div class="k">${k}</div><div class="v ${c}">${v}</div></div>`;
    if (!S.A) { $('#stats').innerHTML = st('입력', '없음'); return; }
    let html = st('해상도', `${S.w}×${S.h}`, TA.isPow2(S.w) && TA.isPow2(S.h) ? '' : 'warn');
    html += st('모드', { height: 'Height→Normal', convert: 'DX↔GL', reconstruct: 'Z 복원', blend: 'RNM 블렌드' }[S.mode]);
    if (S.mode !== 'height') html += st('입력 규약', S.inConv === 'gl' ? 'OpenGL' : 'DirectX');
    html += st('출력 규약', S.outConv === 'gl' ? 'OpenGL (Y+)' : 'DirectX (Y−)');
    if (S.N) {
      // average normal (should be ~ (0,0,1) for a tileable, well-formed normal map)
      let ax = 0, ay = 0, az = 0; const n = S.N.length / 3;
      for (let i = 0; i < S.N.length; i += 3) { ax += S.N[i]; ay += S.N[i + 1]; az += S.N[i + 2]; }
      html += st('평균 노멀 XYZ', `${(ax / n).toFixed(2)}, ${(ay / n).toFixed(2)}, ${(az / n).toFixed(2)}`, Math.abs(ax / n) > 0.1 || Math.abs(ay / n) > 0.1 ? 'warn' : '');
    }
    if (S.mode === 'blend' && !S.B) html += st('입력 B', '없음 (베이스만 표시)', 'warn');
    $('#stats').innerHTML = html;
  }

  // ---------- save ----------
  $('#saveBtn').addEventListener('click', async () => {
    if (!S.N) return TA.toast('입력 이미지를 먼저 넣으세요');
    const blob = await TA.canvasToBlob(outC);
    const base = (S.A.name || 'Texture').replace(/^T_/, '').replace(/_(H|Height|N|Normal)$/i, '');
    TA.download(blob, `T_${base}_N_${S.outConv.toUpperCase()}.png`);
  });

  // ---------- demo height: rivets + panel lines + noise ----------
  function demoHeight(n) {
    const c = document.createElement('canvas'); c.width = c.height = n;
    const x = c.getContext('2d');
    x.fillStyle = '#808080'; x.fillRect(0, 0, n, n);
    // panel grooves
    x.strokeStyle = '#202020'; x.lineWidth = 6;
    for (let i = 0; i <= 2; i++) {
      x.beginPath(); x.moveTo(i * n / 2, 0); x.lineTo(i * n / 2, n); x.stroke();
      x.beginPath(); x.moveTo(0, i * n / 2); x.lineTo(n, i * n / 2); x.stroke();
    }
    // raised plate
    x.fillStyle = '#b0b0b0'; x.fillRect(n * 0.58, n * 0.58, n * 0.34, n * 0.34);
    // rivets
    for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 4; xx++) {
      const cx = (xx + 0.5) * n / 4;
      const cy = (yy + 0.5) * n / 4;
      const r = n / 40;
      const rg = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      rg.addColorStop(0, '#ffffff'); rg.addColorStop(1, 'rgba(128,128,128,0)');
      x.fillStyle = rg; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
    }
    // dome
    const dg = x.createRadialGradient(n * 0.25, n * 0.75, 0, n * 0.25, n * 0.75, n * 0.18);
    dg.addColorStop(0, '#ffffff'); dg.addColorStop(1, 'rgba(128,128,128,0)');
    x.fillStyle = dg; x.beginPath(); x.arc(n * 0.25, n * 0.75, n * 0.18, 0, Math.PI * 2); x.fill();
    // text engraving
    x.fillStyle = '#3a3a3a'; x.font = `bold ${n / 7}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('TA', n * 0.75, n * 0.25);
    const data = x.getImageData(0, 0, n, n).data;
    // noise
    let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < data.length; i += 4) {
      const v = Math.max(0, Math.min(255, data[i] + (rnd() - 0.5) * 10));
      data[i] = data[i + 1] = data[i + 2] = v;
    }
    return { w: n, h: n, data, name: 'Demo' };
  }

  setMode('height');

  // opened from the AI texture generator
  TA.onHandoff(async (file, meta) => {
    if (meta.kind === 'height' || meta.kind === 'mask') setMode('height');
    TA.feedFile($('#dropA'), file);
  });
})();
