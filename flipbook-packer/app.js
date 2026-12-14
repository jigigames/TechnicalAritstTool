(() => {
  const { $, $$ } = TA;
  const state = {
    mode: 'pack',
    frames: [],          // { name, img }
    atlasImg: null,      // unpack source
    grid: { cols: 1, rows: 1, count: 0, cw: 1, ch: 1 },
    playing: true,
    t: 0,
  };

  const atlas = $('#atlasCanvas');
  const actx = atlas.getContext('2d');
  const pv = $('#pvCanvas');
  const pctx = pv.getContext('2d');

  TA.bindRanges();

  // ---------- mode ----------
  $$('#modeSeg button').forEach((b) => b.addEventListener('click', () => {
    $$('#modeSeg button').forEach((x) => x.classList.toggle('on', x === b));
    state.mode = b.dataset.mode;
    $('#packPanel').style.display = state.mode === 'pack' ? '' : 'none';
    $('#unpackPanel').style.display = state.mode === 'unpack' ? '' : 'none';
    rebuild();
  }));

  // ---------- inputs ----------
  TA.dropZone($('#packDrop'), async (files) => {
    files = files.filter((f) => f.type.startsWith('image/')).sort((a, b) => TA.naturalCompare(a.name, b.name));
    const loaded = [];
    for (const f of files) {
      try { loaded.push({ name: f.name, img: await TA.loadImage(f) }); } catch { /* skip */ }
    }
    state.frames = state.frames.concat(loaded).sort((a, b) => TA.naturalCompare(a.name, b.name));
    rebuild();
  });
  TA.dropZone($('#unpackDrop'), async (files) => {
    const f = files.find((x) => x.type.startsWith('image/'));
    if (!f) return;
    state.atlasImg = await TA.loadImage(f);
    state.atlasName = f.name.replace(/\.[^.]+$/, '');
    guessGrid(state.atlasImg, f.name);
    rebuild();
  });
  $('#clearBtn').addEventListener('click', () => { state.frames = []; rebuild(); });
  $('#demoBtn').addEventListener('click', () => { state.frames = makeDemoFrames(32); rebuild(); });

  $('#bgMode').addEventListener('change', () => {
    $('#bgColorField').style.display = $('#bgMode').value === 'custom' ? '' : 'none';
  });
  $$('.sidebar input, .sidebar select').forEach((el) => {
    if (el.type === 'file') return;
    el.addEventListener('input', rebuild);
    el.addEventListener('change', rebuild);
  });
  $('#pvChecker').addEventListener('change', () => $('#pvWrap').classList.toggle('checker', $('#pvChecker').checked));

  // guess a square grid for a dropped atlas: try the largest square grid that keeps square-ish cells
  function guessGrid(img, name = '') {
    const m = name.match(/(\d{1,2})\s*[xX×]\s*(\d{1,2})(?!\d)/);
    if (m) { $('#uCols').value = +m[1]; $('#uRows').value = +m[2]; return; }
    const ratio = img.width / img.height;
    let best = 8;
    for (const n of [8, 4, 16, 6, 5, 10, 12, 3, 2]) {
      if (img.width % n === 0 && img.height % n === 0) { best = n; break; }
    }
    $('#uCols').value = best;
    $('#uRows').value = Math.max(1, Math.round(best / ratio));
  }

  // ---------- pack ----------
  function selectedFrames() {
    const start = Math.max(0, +$('#startFrame').value | 0);
    const step = Math.max(1, +$('#stepFrame').value | 0);
    const max = Math.max(0, +$('#maxFrames').value | 0);
    const out = [];
    for (let i = start; i < state.frames.length; i += step) {
      out.push(state.frames[i]);
      if (max && out.length >= max) break;
    }
    return out;
  }

  function computeGrid(n) {
    let cols = +$('#cols').value | 0;
    let rows = +$('#rows').value | 0;
    if (cols > 0 && rows > 0) return { cols, rows };
    if (cols > 0) return { cols, rows: Math.max(1, Math.ceil(n / cols)) };
    if (rows > 0) return { cols: Math.max(1, Math.ceil(n / rows)), rows };
    const p2 = $('#pow2Grid').checked ? TA.nextPow2 : (x) => x;
    const s = p2(Math.max(1, Math.ceil(Math.sqrt(n))));
    if ($('#squareGrid').checked) return { cols: s, rows: s };
    return { cols: s, rows: p2(Math.max(1, Math.ceil(n / s))) };
  }

  function bgFill(ctx, w, h) {
    const m = $('#bgMode').value;
    ctx.clearRect(0, 0, w, h);
    if (m === 'black') { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); }
    if (m === 'custom') { ctx.fillStyle = $('#bgColor').value; ctx.fillRect(0, 0, w, h); }
  }

  function buildPack() {
    const frames = selectedFrames();
    const n = frames.length;
    if (!n) {
      atlas.width = atlas.height = 2;
      actx.clearRect(0, 0, 2, 2);
      state.grid = { cols: 1, rows: 1, count: 0, cw: 1, ch: 1 };
      return { frames };
    }
    const { cols, rows } = computeGrid(n);
    const src = frames[0].img;
    const scale = +$('#cellScale').value || 1;
    const aw = $('#atlasW').value;
    const ah = $('#atlasH').value;

    let W, H;
    if (aw === 'auto') {
      W = Math.round(src.width * scale) * cols;
      if ($('#potRound').checked) W = TA.nextPow2(W);
    } else W = +aw;
    if (ah === 'same' || ah === 'auto') H = null;
    else H = +ah;
    if (H === null) {
      // keep source cell aspect
      const cw = W / cols;
      H = Math.round(cw * (src.height / src.width)) * rows;
      if ($('#potRound').checked) H = TA.nextPow2(H);
    }
    W = Math.min(W, 16384); H = Math.min(H, 16384);

    atlas.width = W; atlas.height = H;
    bgFill(actx, W, H);
    const cw = W / cols, ch = H / rows;
    const pad = Math.max(0, +$('#padding').value || 0);
    const fit = $('#fit').value;
    actx.imageSmoothingQuality = 'high';

    frames.slice(0, cols * rows).forEach((f, i) => {
      const cx = (i % cols) * cw, cy = Math.floor(i / cols) * ch;
      const bw = Math.max(1, cw - pad * 2), bh = Math.max(1, ch - pad * 2);
      const iw = f.img.width, ih = f.img.height;
      let dw = bw, dh = bh;
      if (fit !== 'stretch') {
        const s = fit === 'contain' ? Math.min(bw / iw, bh / ih) : Math.max(bw / iw, bh / ih);
        dw = iw * s; dh = ih * s;
      }
      actx.save();
      actx.beginPath(); actx.rect(cx + pad, cy + pad, bw, bh); actx.clip();
      actx.drawImage(f.img, cx + pad + (bw - dw) / 2, cy + pad + (bh - dh) / 2, dw, dh);
      actx.restore();
    });
    state.grid = { cols, rows, count: Math.min(n, cols * rows), cw, ch };
    return { frames, dropped: Math.max(0, n - cols * rows) };
  }

  function buildUnpack() {
    const img = state.atlasImg;
    if (!img) {
      atlas.width = atlas.height = 2;
      state.grid = { cols: 1, rows: 1, count: 0, cw: 1, ch: 1 };
      return;
    }
    atlas.width = img.width; atlas.height = img.height;
    actx.clearRect(0, 0, img.width, img.height);
    actx.drawImage(img, 0, 0);
    const cols = Math.max(1, +$('#uCols').value | 0);
    const rows = Math.max(1, +$('#uRows').value | 0);
    const c = +$('#uCount').value | 0;
    const count = c > 0 ? Math.min(c, cols * rows) : cols * rows;
    state.grid = { cols, rows, count, cw: img.width / cols, ch: img.height / rows };
  }

  // ---------- info ----------
  function stat(k, v, cls = '') { return `<div class="stat"><div class="k">${k}</div><div class="v ${cls}">${v}</div></div>`; }

  function renderInfo(extra = {}) {
    const g = state.grid;
    const W = atlas.width, H = atlas.height;
    const pot = TA.isPow2(W) && TA.isPow2(H);
    const intCell = Number.isInteger(g.cw) && Number.isInteger(g.ch);
    const fps = +$('#fps').value;
    const mb = (b) => (b / 1048576).toFixed(2) + ' MB';
    let html = '';
    if (state.mode === 'pack') html += stat('입력 프레임', `${state.frames.length}`);
    html += stat('사용 프레임', `${g.count}`);
    html += stat('그리드 (열×행)', `${g.cols} × ${g.rows}`);
    html += stat('아틀라스', `${W} × ${H}`, pot ? '' : 'warn');
    html += stat('셀 크기', `${TA.fmt(g.cw, 2)} × ${TA.fmt(g.ch, 2)}`, intCell ? '' : 'warn');
    html += stat('빈 셀', `${g.cols * g.rows - g.count}`, g.cols * g.rows - g.count ? 'warn' : '');
    if (extra.dropped) html += stat('잘린 프레임', `${extra.dropped}`, 'bad');
    html += stat('재생 길이', `${TA.fmt(g.count / fps, 3)} s @${fps}fps`);
    html += stat('RGBA8 (밉 포함)', mb(W * H * 4 * 4 / 3));
    html += stat('BC7/DXT5 (밉 포함)', mb(W * H * 1 * 4 / 3));
    html += stat('BC1/DXT1 (밉 포함)', mb(W * H * 0.5 * 4 / 3));
    $('#stats').innerHTML = html;

    const lines = [
      `// Unreal Engine — Niagara "Sub UV Animation" / Sprite Renderer`,
      `Sprite Renderer > Sub Image Size   X = ${g.cols}, Y = ${g.rows}`,
      `Sub UV Animation > End Frame Range Override = ${g.count - 1}   (총 ${g.count}프레임, 0부터)`,
      `${fps}fps 그대로 재생 → Lifetime = ${TA.fmt(g.count / fps, 4)} s  (Linear 모드)`,
      `무한 루프 모드 → Playback Rate(초당 루프) = ${TA.fmt(fps / Math.max(1, g.count), 4)}`,
      ``,
      `// UE Material — FlipBook 노드`,
      `Number of Rows = ${g.rows}, Number of Columns = ${g.cols}`,
      `Phase(0~1) 계산: frac(Time * ${TA.fmt(fps / Math.max(1, g.count), 4)})  → 단, 빈 셀 ${g.cols * g.rows - g.count}개 주의`,
      ``,
      `// Unity — Particle System > Texture Sheet Animation`,
      `Tiles X = ${g.cols}, Tiles Y = ${g.rows}`,
      `Animation = Whole Sheet, Frame over Time 커브 0 → ${TA.fmt(g.count / (g.cols * g.rows), 4)}  (빈 셀 건너뛰기)`,
      `Cycles = Lifetime × ${TA.fmt(fps / Math.max(1, g.count), 4)}`,
    ];
    if (!pot) lines.push('', `⚠ 아틀라스가 2의 거듭제곱이 아님 — 밉맵/압축에 불리할 수 있음`);
    if (!intCell) lines.push(`⚠ 셀 크기가 정수가 아님 — 열/행 수가 아틀라스 크기를 나누어 떨어지게 하면 경계 블리딩이 줄어듦`);
    $('#engineOut').textContent = lines.join('\n');
  }

  // ---------- preview player ----------
  function drawFrame(idx, alpha = 1) {
    const g = state.grid;
    if (!g.count) return;
    idx = ((idx % g.count) + g.count) % g.count;
    const sx = (idx % g.cols) * g.cw, sy = Math.floor(idx / g.cols) * g.ch;
    pctx.globalAlpha = alpha;
    pctx.drawImage(atlas, sx, sy, g.cw, g.ch, 0, 0, pv.width, pv.height);
    pctx.globalAlpha = 1;
  }

  function resizePreview() {
    const g = state.grid;
    const s = +$('#pvScale').value;
    const aspect = g.ch / g.cw || 1;
    const w = aspect <= 1 ? s : Math.round(s / aspect);
    const h = aspect <= 1 ? Math.round(s * aspect) : s;
    if (pv.width !== w || pv.height !== h) { pv.width = w; pv.height = h; }
  }

  let last = performance.now();
  function tick(now) {
    const dt = (now - last) / 1000; last = now;
    const g = state.grid;
    const fps = +$('#fps').value;
    if (state.playing && g.count) state.t = (state.t + dt * fps) % g.count;
    resizePreview();
    pctx.clearRect(0, 0, pv.width, pv.height);
    if (g.count) {
      const f = Math.floor(state.t);
      if ($('#blend').checked) {
        drawFrame(f, 1);
        drawFrame(f + 1, state.t - f);
      } else drawFrame(f);
      if (state.playing) $('#scrub').value = f;
      $('#frameLabel').textContent = `${f} / ${g.count - 1}`;
    } else {
      $('#frameLabel').textContent = '0 / 0';
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  $('#playBtn').addEventListener('click', () => {
    state.playing = !state.playing;
    $('#playBtn').textContent = state.playing ? '⏸ 정지' : '▶ 재생';
  });
  $('#scrub').addEventListener('input', () => {
    state.playing = false; $('#playBtn').textContent = '▶ 재생';
    state.t = +$('#scrub').value;
  });

  // ---------- rebuild ----------
  let pending = false;
  function rebuild() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      let extra = {};
      if (state.mode === 'pack') {
        extra = buildPack();
        const list = state.frames;
        $('#framesList').textContent = list.length
          ? list.map((f, i) => `${String(i).padStart(3, '0')}  ${f.name}  (${f.img.width}×${f.img.height})`).join('\n')
          : '프레임 없음';
        $('#framesList').style.whiteSpace = 'pre';
      } else buildUnpack();
      $('#scrub').max = Math.max(0, state.grid.count - 1);
      if (state.t >= state.grid.count) state.t = 0;
      renderInfo(extra);
    });
  }

  // ---------- export ----------
  $('#savePack').addEventListener('click', async () => {
    if (!state.grid.count) return TA.toast('프레임을 먼저 넣으세요');
    const g = state.grid;
    const blob = await TA.canvasToBlob(atlas);
    TA.download(blob, `T_Flipbook_${g.cols}x${g.rows}_${atlas.width}.png`);
  });

  $('#saveFrames').addEventListener('click', async () => {
    const g = state.grid;
    if (!state.atlasImg || !g.count) return TA.toast('아틀라스를 먼저 넣으세요');
    const c = document.createElement('canvas');
    c.width = Math.round(g.cw); c.height = Math.round(g.ch);
    const cx = c.getContext('2d');
    const files = [];
    for (let i = 0; i < g.count; i++) {
      cx.clearRect(0, 0, c.width, c.height);
      cx.drawImage(atlas, (i % g.cols) * g.cw, Math.floor(i / g.cols) * g.ch, g.cw, g.ch, 0, 0, c.width, c.height);
      files.push({ name: `frame_${String(i).padStart(3, '0')}.png`, data: await TA.canvasToBytes(c) });
    }
    TA.download(TA.zip(files), `${state.atlasName || 'flipbook'}_frames.zip`);
  });

  // ---------- demo frames (procedural smoke puff / explosion) ----------
  function makeDemoFrames(n) {
    const size = 128;
    const frames = [];
    // fixed random blobs
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const blobs = Array.from({ length: 14 }, () => ({ a: rnd() * Math.PI * 2, r: 0.3 + rnd() * 0.7, s: 0.25 + rnd() * 0.35 }));
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const x = c.getContext('2d');
      const grow = 0.15 + Math.pow(t, 0.5) * 0.35;
      const fade = 1 - Math.pow(t, 1.6);
      for (const b of blobs) {
        const px = size / 2 + Math.cos(b.a + t) * b.r * grow * size * 0.9;
        const py = size / 2 + Math.sin(b.a + t) * b.r * grow * size * 0.9 - t * 18;
        const rad = b.s * size * grow * 1.3;
        const g = x.createRadialGradient(px, py, 0, px, py, rad);
        const heat = Math.max(0, 1 - t * 2.2);
        const r = Math.round(255 * (0.35 + heat * 0.65));
        const gg = Math.round(255 * (0.33 + heat * 0.35));
        const bb = Math.round(255 * (0.32 - heat * 0.2));
        g.addColorStop(0, `rgba(${r},${gg},${bb},${0.55 * fade})`);
        g.addColorStop(1, `rgba(${r},${gg},${bb},0)`);
        x.fillStyle = g;
        x.fillRect(0, 0, size, size);
      }
      frames.push({ name: `demo_${String(i).padStart(3, '0')}.png`, img: c });
    }
    return frames;
  }

  rebuild();

  // opened from the AI texture generator: show the sheet in unpack mode (plays it back as a flipbook)
  TA.onHandoff(async (file, meta) => {
    $('#modeSeg button[data-mode="unpack"]').click();
    const g = meta.grid || 4;
    const named = new File([file], file.name.replace(/\.png$/i, '') + (/\d+x\d+/i.test(file.name) ? '' : `_${g}x${g}`) + '.png', { type: file.type });
    TA.feedFile($('#unpackDrop'), named);
  });
})();
