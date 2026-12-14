// JGAi TA Tool — AI 텍스처 생성기 (BYOK)
// 이 파일이 하는 네트워크 요청은 아래 PROVIDERS[*].request() 두 곳뿐입니다.
// API 키는 브라우저 저장소(sessionStorage / localStorage)에만 있고, 해당 AI 회사 API로만 전송됩니다.
(() => {
  const { $, $$ } = TA;

  // ------------------------------------------------------------------ providers
  const PROVIDERS = {
    openai: {
      host: 'api.openai.com',
      keyUrl: 'https://platform.openai.com/api-keys',
      models: ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare', 'gpt-image-2', 'gpt-image-1.5', 'gpt-image-1-mini'],
      async request({ key, model, prompt, opts, signal }) {
        const body = { model, prompt, n: 1, size: opts.size, quality: opts.quality, output_format: 'png' };
        if (opts.background !== 'auto') body.background = opts.background;
        const r = await fetch('https://api.openai.com/v1/images/generations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
          body: JSON.stringify(body),
          signal,
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw apiError(r.status, j?.error?.message);
        const b64 = j?.data?.[0]?.b64_json;
        if (!b64) throw new Error('응답에 이미지가 없습니다.');
        return { b64, mime: 'image/png' };
      },
    },
    gemini: {
      host: 'generativelanguage.googleapis.com',
      keyUrl: 'https://aistudio.google.com/apikey',
      models: ['gemini-3.1-flash-image', 'gemini-3-pro-image', 'gemini-nano-banana-2.1', 'gemini-2.5-flash-image'],
      async request({ key, model, prompt, opts, signal }) {
        const imageConfig = { aspectRatio: opts.aspect };
        if (opts.imageSize) imageConfig.imageSize = opts.imageSize;
        const r = await fetch(`https://generativelanguage.googleapis.com/v1/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig },
          }),
          signal,
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw apiError(r.status, j?.error?.message);
        const parts = j?.candidates?.[0]?.content?.parts || [];
        const img = parts.map((p) => p.inlineData || p.inline_data).find(Boolean);
        if (!img) {
          const txt = parts.map((p) => p.text).filter(Boolean).join(' ');
          const reason = j?.candidates?.[0]?.finishReason || j?.promptFeedback?.blockReason;
          throw new Error('이미지가 생성되지 않았습니다.' + (reason ? ` (${reason})` : '') + (txt ? `\n모델 응답: ${txt.slice(0, 300)}` : ''));
        }
        return { b64: img.data, mime: img.mimeType || img.mime_type || 'image/png' };
      },
    },
  };

  function apiError(status, msg) {
    const hint = {
      400: '요청이 거절됐어요. 프롬프트가 정책에 걸렸거나, 이 모델이 지원하지 않는 옵션(크기·배경 등)일 수 있어요.',
      401: '키가 올바르지 않아요. 다시 붙여넣어 보세요.',
      403: '이 키로는 해당 모델을 쓸 권한이 없어요 (조직 인증·결제 설정 확인).',
      404: '모델 이름을 찾을 수 없어요. 모델을 바꿔보세요.',
      429: '요청 한도 또는 잔액이 부족해요. 잠시 후 다시 시도하거나 결제 상태를 확인하세요.',
    }[status] || '';
    return new Error(`[${status}] ${hint}${msg ? `\n${msg}` : ''}`);
  }

  // ------------------------------------------------------------------ presets
  const PRESETS = [
    { id: 'tile', name: '🧱 타일링 텍스처', meta: { kind: 'albedo' },
      tpl: (s) => `Seamless tileable texture of ${s}. Top-down orthographic view, flat even lighting, no shadows, no perspective, no vignette, nothing cut off at the edges, fills the entire frame edge to edge. Game-ready base color (albedo) texture.` },
    { id: 'height', name: '⛰ 하이트맵', meta: { kind: 'height' },
      tpl: (s) => `Grayscale height map of ${s}. White means high, black means low. Top-down orthographic, seamless and tileable, no lighting or shading baked in, no color, smooth gradients, fills the entire frame.` },
    { id: 'flipbook', name: '🎞 플립북 시트', meta: { kind: 'flipbook' },
      tpl: (s, g) => `A ${g}x${g} grid sprite sheet of ${g * g} sequential animation frames of ${s}, for a game VFX flipbook texture. Each frame sits in an equal square cell, same centered position and scale in every cell, plain pure black background, no gaps, no borders, no grid lines, no text or numbers. Frames read left to right, top to bottom, with a smooth progression from the first frame to the last.` },
    { id: 'sprite', name: '🔥 이펙트 스프라이트', meta: { kind: 'sprite' },
      tpl: (s) => `A single game VFX sprite of ${s}, centered, on a pure black background, soft edges that stay fully inside the frame, no text, no border. Suitable for additive blending.` },
    { id: 'decal', name: '🩹 데칼 (투명)', meta: { kind: 'decal' }, transparent: true,
      tpl: (s) => `A game decal of ${s}, centered and isolated on a transparent background, viewed straight on, flat lighting, no drop shadow, no text.` },
    { id: 'mask', name: '◐ 마스크 · 노이즈', meta: { kind: 'mask' },
      tpl: (s) => `A grayscale mask texture: ${s}. Black and white only, high contrast, seamless and tileable, no color, fills the entire frame.` },
    { id: 'free', name: '✏ 자유 프롬프트', meta: { kind: 'free' }, tpl: (s) => s },
  ];

  // ------------------------------------------------------------------ state
  const S = {
    prov: localStorage.getItem('ta-ai-prov') || 'openai',
    preset: 'tile',
    current: null,   // { canvas, meta }
    undo: [],
    history: [],
    abort: null,
  };

  // ------------------------------------------------------------------ key storage
  const keyName = (p) => `ta-ai-key-${p}`;
  function loadKey() {
    const p = S.prov;
    const k = sessionStorage.getItem(keyName(p)) || localStorage.getItem(keyName(p)) || '';
    $('#apiKey').value = k;
    $('#rememberKey').checked = !!localStorage.getItem(keyName(p));
    showKeyState();
  }
  function saveKey() {
    const p = S.prov, k = $('#apiKey').value.trim();
    sessionStorage.removeItem(keyName(p)); localStorage.removeItem(keyName(p));
    if (k) ($('#rememberKey').checked ? localStorage : sessionStorage).setItem(keyName(p), k);
    showKeyState();
  }
  function showKeyState() {
    const k = $('#apiKey').value.trim();
    const st = $('#keyState');
    if (!k) { st.textContent = '키 없음'; st.className = 'keystate none'; return; }
    st.textContent = `키 저장됨 (${$('#rememberKey').checked ? '이 브라우저에 기억' : '탭 닫으면 삭제'}) · …${k.slice(-4)}`;
    st.className = 'keystate ok';
  }
  $('#apiKey').addEventListener('input', saveKey);
  $('#rememberKey').addEventListener('change', saveKey);
  $('#clearKey').addEventListener('click', () => { $('#apiKey').value = ''; $('#rememberKey').checked = false; saveKey(); TA.toast('키를 지웠어요'); });
  $('#toggleKey').addEventListener('click', () => { const i = $('#apiKey'); i.type = i.type === 'password' ? 'text' : 'password'; });

  // ------------------------------------------------------------------ provider UI
  function setProv(p) {
    S.prov = p;
    localStorage.setItem('ta-ai-prov', p);
    $$('#provSeg button').forEach((b) => b.classList.toggle('on', b.dataset.p === p));
    const P = PROVIDERS[p];
    $('#provHost').textContent = P.host;
    $('#getKeyLink').href = P.keyUrl;
    const saved = localStorage.getItem(`ta-ai-model-${p}`);
    $('#model').innerHTML = P.models.map((m) => `<option>${m}</option>`).join('') + '<option value="__custom">직접 입력…</option>';
    if (saved && P.models.includes(saved)) $('#model').value = saved;
    else if (saved) { $('#model').value = '__custom'; $('#customModel').value = saved; }
    $('#customModelField').style.display = $('#model').value === '__custom' ? '' : 'none';
    $('#optOpenai').style.display = p === 'openai' ? '' : 'none';
    $('#optGemini').style.display = p === 'gemini' ? '' : 'none';
    loadKey();
    applyPreset();
  }
  $$('#provSeg button').forEach((b) => b.addEventListener('click', () => setProv(b.dataset.p)));
  $('#model').addEventListener('change', () => {
    $('#customModelField').style.display = $('#model').value === '__custom' ? '' : 'none';
    if ($('#model').value !== '__custom') localStorage.setItem(`ta-ai-model-${S.prov}`, $('#model').value);
  });
  $('#customModel').addEventListener('input', () => localStorage.setItem(`ta-ai-model-${S.prov}`, $('#customModel').value.trim()));
  const modelName = () => ($('#model').value === '__custom' ? $('#customModel').value.trim() : $('#model').value);

  // ------------------------------------------------------------------ presets UI
  $('#presets').innerHTML = PRESETS.map((p) => `<button data-id="${p.id}">${p.name}</button>`).join('');
  $$('#presets button').forEach((b) => b.addEventListener('click', () => { S.preset = b.dataset.id; applyPreset(); }));
  function applyPreset() {
    const p = PRESETS.find((x) => x.id === S.preset);
    $$('#presets button').forEach((b) => b.classList.toggle('on', b.dataset.id === p.id));
    $('#gridField').style.display = p.id === 'flipbook' ? '' : 'none';
    if (p.id === 'flipbook') { $('#oaSize').value = '1024x1024'; $('#gmAspect').value = '1:1'; }
    if (S.prov === 'openai') $('#oaBg').value = p.transparent ? 'transparent' : 'auto';
    if (p.transparent && S.prov === 'gemini') TA.toast('Gemini는 투명 배경을 직접 지원하지 않아요 — 검은 배경으로 만든 뒤 후처리하세요');
    buildPrompt();
  }
  function buildPrompt() {
    if ($('#lockPrompt').checked) return;
    const p = PRESETS.find((x) => x.id === S.preset);
    const subj = $('#subject').value.trim() || '…';
    $('#finalPrompt').value = p.tpl(subj, +$('#grid').value);
  }
  $('#subject').addEventListener('input', buildPrompt);
  $('#grid').addEventListener('change', buildPrompt);
  $('#finalPrompt').addEventListener('input', () => ($('#lockPrompt').checked = true));

  // ------------------------------------------------------------------ generate
  $('#genBtn').addEventListener('click', async () => {
    if (S.abort) { S.abort.abort(); return; }
    const key = $('#apiKey').value.trim();
    $('#err').textContent = '';
    if (!key) { $('#err').textContent = '먼저 API 키를 넣어주세요. (키 발급 링크는 위에 있어요)'; $('#apiKey').focus(); return; }
    if (!$('#subject').value.trim() && !$('#lockPrompt').checked) { $('#err').textContent = '무엇을 만들지 설명을 적어주세요.'; $('#subject').focus(); return; }
    const model = modelName();
    if (!model) { $('#err').textContent = '모델 이름을 입력하세요.'; return; }
    buildPrompt();
    const prompt = $('#finalPrompt').value.trim();
    const opts = S.prov === 'openai'
      ? { size: $('#oaSize').value, quality: $('#oaQuality').value, background: $('#oaBg').value }
      : { aspect: $('#gmAspect').value, imageSize: $('#gmSize').value };

    S.abort = new AbortController();
    $('#stage').classList.add('loading');
    $('#genBtn').textContent = '취소';
    const t0 = performance.now();
    const tick = setInterval(() => { $('#busyText').textContent = `생성 중… ${((performance.now() - t0) / 1000).toFixed(0)}s  (보통 10~60초)`; }, 250);
    try {
      const res = await PROVIDERS[S.prov].request({ key, model, prompt, opts, signal: S.abort.signal });
      const blob = b64ToBlob(res.b64, res.mime);
      const preset = PRESETS.find((x) => x.id === S.preset);
      const meta = { ...preset.meta, grid: S.preset === 'flipbook' ? +$('#grid').value : 0, prompt, subject: $('#subject').value.trim(), model, provider: S.prov };
      await setImage(blob, meta, true);
      TA.toast(`완료 (${((performance.now() - t0) / 1000).toFixed(1)}s)`);
    } catch (e) {
      if (e.name === 'AbortError') $('#err').textContent = '취소했어요.';
      else if (e instanceof TypeError) $('#err').textContent = `네트워크 오류: ${e.message}\n인터넷 연결이나 광고 차단 확장 프로그램을 확인하세요.`;
      else $('#err').textContent = e.message;
    } finally {
      clearInterval(tick);
      S.abort = null;
      $('#stage').classList.remove('loading');
      $('#genBtn').textContent = '✨ 생성';
    }
  });

  function b64ToBlob(b64, mime) {
    const bin = atob(b64);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: mime });
  }

  // ------------------------------------------------------------------ image + history
  async function setImage(blob, meta, addHistory) {
    const img = await TA.loadImage(blob);
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d').drawImage(img, 0, 0);
    S.current = { canvas: c, meta };
    S.undo = [];
    if (addHistory) {
      S.history.unshift({ url: img.src, blob, meta });
      renderHistory(0);
    }
    render();
  }
  function renderHistory(sel) {
    const h = $('#history');
    h.innerHTML = '';
    S.history.forEach((it, i) => {
      const im = document.createElement('img');
      im.src = it.url; im.title = it.meta.subject || it.meta.prompt;
      if (i === sel) im.classList.add('on');
      im.addEventListener('click', () => { setImage(it.blob, it.meta, false); renderHistory(i); });
      h.appendChild(im);
    });
  }

  function render() {
    const v = $('#view');
    const cur = S.current;
    if (!cur) return;
    $('#empty').style.display = 'none';
    v.style.display = '';
    const src = cur.canvas;
    const tile = $('#tilePreview').checked;
    const k = tile ? 3 : 1;
    v.width = src.width * k; v.height = src.height * k;
    const x = v.getContext('2d');
    x.clearRect(0, 0, v.width, v.height);
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) x.drawImage(src, i * src.width, j * src.height);
    v.parentElement.classList.toggle('checker', cur.meta.kind === 'decal');
    const m = cur.meta;
    $('#metaInfo').textContent = `${src.width}×${src.height}` + (m.grid ? ` · 플립북 ${m.grid}×${m.grid}` : '') + (m.model ? ` · ${m.model}` : '') + (TA.isPow2(src.width) && TA.isPow2(src.height) ? '' : ' · ⚠ 2의 거듭제곱 아님 — 크기 조정 권장');
  }
  $('#tilePreview').addEventListener('change', render);

  // drop an existing image to just use the post-process / send-to features
  const stage = $('#stage');
  stage.addEventListener('dragover', (e) => { e.preventDefault(); });
  stage.addEventListener('drop', async (e) => {
    e.preventDefault();
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
    if (f) await setImage(f, { kind: 'free', subject: f.name.replace(/\.[^.]+$/, ''), grid: 0 }, true);
  });

  // ------------------------------------------------------------------ post-process
  function edit(fn) {
    if (!S.current) return TA.toast('먼저 이미지를 만들거나 끌어다 놓으세요');
    const src = S.current.canvas;
    const back = document.createElement('canvas');
    back.width = src.width; back.height = src.height;
    back.getContext('2d').drawImage(src, 0, 0);
    S.undo.push(back);
    S.current.canvas = fn(src) || src;
    render();
  }
  $('#fxUndo').addEventListener('click', () => {
    if (!S.undo.length) return;
    S.current.canvas = S.undo.pop();
    render();
  });
  $('#fxGray').addEventListener('click', () => edit((c) => pix(c, (d, i) => { const v = d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722; d[i] = d[i + 1] = d[i + 2] = v; })));
  $('#fxInvert').addEventListener('click', () => edit((c) => pix(c, (d, i) => { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; })));
  $('#fxSize').addEventListener('change', () => {
    const n = +$('#fxSize').value; $('#fxSize').value = '';
    if (!n) return;
    edit((c) => {
      const o = document.createElement('canvas');
      const s = n / Math.max(c.width, c.height);
      o.width = Math.round(c.width * s); o.height = Math.round(c.height * s);
      const x = o.getContext('2d'); x.imageSmoothingQuality = 'high';
      x.drawImage(c, 0, 0, o.width, o.height);
      return o;
    });
  });
  // seamless: blend the image with a half-offset copy. The offset copy wraps perfectly at the borders,
  // so it is used near the edges; the original is kept in the middle (where the offset copy has its seam).
  $('#fxSeamless').addEventListener('click', () => edit((c) => {
    const w = c.width, h = c.height;
    const x = c.getContext('2d', { willReadFrequently: true });
    const a = x.getImageData(0, 0, w, h).data;
    const out = new ImageData(w, h);
    const o = out.data;
    const band = 0.25;
    for (let yy = 0; yy < h; yy++) {
      const sy = (yy + (h >> 1)) % h;
      const ey = Math.min(yy, h - 1 - yy) / (h * band);
      for (let xx = 0; xx < w; xx++) {
        const sx = (xx + (w >> 1)) % w;
        const ex = Math.min(xx, w - 1 - xx) / (w * band);
        const m = 1 - Math.min(1, Math.min(ex, ey)); // 1 at border → use offset copy
        const t = m * m * (3 - 2 * m);
        const p = (yy * w + xx) * 4, q = (sy * w + sx) * 4;
        for (let k = 0; k < 4; k++) o[p + k] = a[p + k] * (1 - t) + a[q + k] * t;
      }
    }
    const n = document.createElement('canvas'); n.width = w; n.height = h;
    n.getContext('2d').putImageData(out, 0, 0);
    if (!$('#tilePreview').checked) { $('#tilePreview').checked = true; }
    return n;
  }));
  function pix(c, f) {
    const x = c.getContext('2d', { willReadFrequently: true });
    const im = x.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < im.data.length; i += 4) f(im.data, i);
    x.putImageData(im, 0, 0);
  }

  // ------------------------------------------------------------------ save / send
  const fileBase = () => {
    const m = S.current?.meta || {};
    const s = (m.subject || 'AI').replace(/[^\w가-힣-]+/g, '_').slice(0, 32) || 'AI';
    const suffix = { albedo: 'D', height: 'H', flipbook: `Flipbook_${m.grid}x${m.grid}`, sprite: 'FX', decal: 'Decal', mask: 'M', free: 'AI' }[m.kind] || 'AI';
    return `T_${s}_${suffix}`;
  };
  $('#saveBtn').addEventListener('click', async () => {
    if (!S.current) return TA.toast('저장할 이미지가 없어요');
    TA.download(await TA.canvasToBlob(S.current.canvas), fileBase() + '.png');
  });
  async function send(path, extra = {}) {
    if (!S.current) return TA.toast('먼저 이미지를 만들거나 끌어다 놓으세요');
    const blob = await TA.canvasToBlob(S.current.canvas);
    await TA.handoffPut(blob, { ...S.current.meta, name: fileBase() + '.png', ...extra });
    location.href = `../${path}/#from=handoff`;
  }
  $('#toNormal').addEventListener('click', () => send('normal-map'));
  $('#toFlipbook').addEventListener('click', () => {
    const g = S.current?.meta?.grid || 0;
    send('flipbook-packer', { grid: g || 4 });
  });
  $('#toPacker').addEventListener('click', () => send('channel-packer'));

  setProv(S.prov);
})();
