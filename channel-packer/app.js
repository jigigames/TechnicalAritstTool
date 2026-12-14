(() => {
  const { $, $$ } = TA;
  const CH = ['R', 'G', 'B', 'A'];
  const COLORS = ['#fc8181', '#68d391', '#63b3ed', '#e2e8f0'];
  const PRESETS = {
    orm:   { suffix: 'ORM', alpha: false, ch: [['AO', 1], ['Roughness', 0.5], ['Metallic', 0], ['(미사용)', 1]] },
    mra:   { suffix: 'MRA', alpha: false, ch: [['Metallic', 0], ['Roughness', 0.5], ['AO', 1], ['(미사용)', 1]] },
    unity: { suffix: 'MaskMap', alpha: true, ch: [['Metallic', 0], ['AO', 1], ['Detail Mask', 1], ['Smoothness (= 1 − Roughness → 반전 체크)', 0.5]] },
    urp:   { suffix: 'MetallicSmoothness', alpha: true, ch: [['Metallic', 0], ['(미사용)', 0], ['(미사용)', 0], ['Smoothness (= 1 − Roughness → 반전 체크)', 0.5]] },
    custom:{ suffix: 'Packed', alpha: true, ch: [['채널 R', 0], ['채널 G', 0], ['채널 B', 0], ['채널 A', 1]] },
  };

  const slots = CH.map(() => ({ img: null, src: 'luma', invert: false, value: 0, label: '' }));
  let view = 'rgb';
  let packed = null; // { w, h, data }

  // ---------- build slot UI ----------
  const host = $('#slots');
  CH.forEach((c, i) => {
    const el = document.createElement('section');
    el.className = 'card slot';
    el.innerHTML = `
      <h2><span class="dot" style="background:${COLORS[i]}"></span>${c} 채널</h2>
      <div class="label"></div>
      <label class="drop"><input type="file" accept="image/*"><span>이미지 놓기 / 클릭<br><small>없으면 아래 상수값 사용</small></span></label>
      <div class="field"><label>소스 채널</label>
        <select class="src"><option value="luma">밝기</option><option value="r">R</option><option value="g">G</option><option value="b">B</option><option value="a">A</option></select></div>
      <div class="range-field"><div class="top"><span>상수값</span><output></output></div><input type="range" class="val" min="0" max="1" step="0.01" value="0"></div>
      <div class="row"><label class="hint row"><input type="checkbox" class="inv"> 반전</label><button class="clr" style="margin-left:auto;font-size:12px;padding:4px 8px">이미지 제거</button></div>`;
    host.appendChild(el);
    slots[i].el = el;
    TA.dropZone(el.querySelector('.drop'), async (files) => {
      const f = files.find((x) => x.type.startsWith('image/')); if (!f) return;
      const px = await TA.readPixels(f);
      slots[i].img = px;
      // guess a good source channel: grayscale → luma, otherwise R
      slots[i].src = isGray(px) ? 'luma' : 'r';
      el.querySelector('.src').value = slots[i].src;
      showThumb(i);
      guessName(px.name);
      pack();
    });
    el.querySelector('.src').addEventListener('change', (e) => { slots[i].src = e.target.value; pack(); });
    el.querySelector('.val').addEventListener('input', (e) => { slots[i].value = +e.target.value; pack(); });
    el.querySelector('.inv').addEventListener('change', (e) => { slots[i].invert = e.target.checked; pack(); });
    el.querySelector('.clr').addEventListener('click', (e) => { e.preventDefault(); slots[i].img = null; showThumb(i); pack(); });
  });
  TA.bindRanges();

  function isGray(px) {
    const d = px.data;
    for (let i = 0; i < d.length; i += 4 * 131) if (Math.abs(d[i] - d[i + 1]) > 3 || Math.abs(d[i] - d[i + 2]) > 3) return false;
    return true;
  }
  function showThumb(i) {
    const s = slots[i], drop = s.el.querySelector('.drop');
    drop.querySelectorAll('canvas').forEach((c) => c.remove());
    const span = drop.querySelector('span');
    if (s.img) {
      const c = document.createElement('canvas');
      const k = Math.min(1, 160 / Math.max(s.img.w, s.img.h));
      c.width = Math.max(1, Math.round(s.img.w * k)); c.height = Math.max(1, Math.round(s.img.h * k));
      c.getContext('2d').drawImage(s.img.canvas, 0, 0, c.width, c.height);
      drop.insertBefore(c, span);
      span.innerHTML = `<small>${s.img.name} (${s.img.w}×${s.img.h})</small>`;
    } else span.innerHTML = '이미지 놓기 / 클릭<br><small>없으면 아래 상수값 사용</small>';
    s.el.querySelector('.val').closest('.range-field').style.opacity = s.img ? 0.4 : 1;
  }
  function guessName(n) {
    const out = $('#outName');
    if (out.dataset.touched) return;
    const base = n.replace(/^T_/, '').replace(/_(AO|R|M|Rough(ness)?|Metal(lic)?|Occlusion|Smooth(ness)?|Height|Mask)$/i, '');
    out.value = `T_${base}_${PRESETS[$('#preset').value].suffix}`;
  }
  $('#outName').addEventListener('input', () => ($('#outName').dataset.touched = 1));

  function applyPreset() {
    const p = PRESETS[$('#preset').value];
    p.ch.forEach(([label, val], i) => {
      slots[i].label = label;
      slots[i].value = val;
      slots[i].el.querySelector('.label').textContent = label;
      const r = slots[i].el.querySelector('.val'); r.value = val; r.dispatchEvent(new Event('input'));
      const inv = /반전 체크/.test(label);
      slots[i].invert = inv; slots[i].el.querySelector('.inv').checked = inv;
    });
    $('#useAlpha').checked = p.alpha;
    const out = $('#outName');
    if (!out.dataset.touched) out.value = out.value.replace(/_[^_]+$/, '_' + p.suffix);
    pack();
  }
  $('#preset').addEventListener('change', applyPreset);
  ['#outSize', '#useAlpha'].forEach((s) => $(s).addEventListener('change', pack));

  // ---------- packing ----------
  function sampler(img, w, h) {
    // nearest/bilinear-free resample via canvas when size differs
    if (img.w === w && img.h === h) return img.data;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.drawImage(img.canvas, 0, 0, w, h);
    return x.getImageData(0, 0, w, h).data;
  }

  let timer;
  function pack() { clearTimeout(timer); timer = setTimeout(doPack, 20); }
  function doPack() {
    let w, h;
    const sz = $('#outSize').value;
    const imgs = slots.filter((s) => s.img).map((s) => s.img);
    if (sz === 'auto') {
      w = Math.max(1, ...imgs.map((i) => i.w), imgs.length ? 0 : 256);
      h = Math.max(1, ...imgs.map((i) => i.h), imgs.length ? 0 : 256);
    } else w = h = +sz;
    const out = new Uint8Array(w * h * 4);
    const useA = $('#useAlpha').checked;
    slots.forEach((s, c) => {
      if (c === 3 && !useA) { for (let p = 3; p < out.length; p += 4) out[p] = 255; return; }
      if (!s.img) {
        const v = Math.round((s.invert ? 1 - s.value : s.value) * 255);
        for (let p = c; p < out.length; p += 4) out[p] = v;
        return;
      }
      const d = sampler(s.img, w, h);
      const off = { r: 0, g: 1, b: 2, a: 3 }[s.src];
      for (let p = 0; p < out.length; p += 4) {
        let v = s.src === 'luma' ? d[p] * 0.2126 + d[p + 1] * 0.7152 + d[p + 2] * 0.0722 : d[p + off];
        if (s.invert) v = 255 - v;
        out[p + c] = v;
      }
    });
    packed = { w, h, data: out };
    draw();
    const mism = imgs.some((i) => i.w !== w || i.h !== h);
    $('#outInfo').textContent = `${w}×${h}${mism ? '  ⚠ 크기가 다른 입력은 리샘플됨' : ''}${TA.isPow2(w) && TA.isPow2(h) ? '' : '  ⚠ NPOT'}`;
  }

  function draw() {
    const { w, h, data } = packed;
    const c = $('#outCanvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    const img = x.createImageData(w, h);
    const d = img.data;
    for (let p = 0; p < d.length; p += 4) {
      if (view === 'rgb') { d[p] = data[p]; d[p + 1] = data[p + 1]; d[p + 2] = data[p + 2]; d[p + 3] = 255; }
      else { const v = data[p + +view]; d[p] = d[p + 1] = d[p + 2] = v; d[p + 3] = 255; }
    }
    x.putImageData(img, 0, 0);
  }
  $$('#viewSeg button').forEach((b) => b.addEventListener('click', () => {
    $$('#viewSeg button').forEach((x) => x.classList.toggle('on', x === b));
    view = b.dataset.v; if (packed) draw();
  }));

  $('#saveBtn').addEventListener('click', async () => {
    if (!packed) return;
    const blob = await TA.encodePNG(packed.w, packed.h, packed.data, 8);
    TA.download(blob, ($('#outName').value || 'T_Packed') + '.png');
  });

  // ---------- split mode ----------
  let splitImg = null;
  $$('#modeSeg button').forEach((b) => b.addEventListener('click', () => {
    $$('#modeSeg button').forEach((x) => x.classList.toggle('on', x === b));
    const split = b.dataset.mode === 'split';
    $('#packSide').style.display = split ? 'none' : '';
    $('#packMain').style.display = split ? 'none' : '';
    $('#splitSide').style.display = split ? '' : 'none';
    $('#splitMain').style.display = split ? '' : 'none';
  }));
  TA.dropZone($('#splitDrop'), async (files) => {
    const f = files.find((x) => x.type.startsWith('image/')); if (!f) return;
    splitImg = await TA.readPixels(f);
    $('#splitDrop span').textContent = `${f.name} (${splitImg.w}×${splitImg.h})`;
    const grid = $('#splitGrid'); grid.innerHTML = '';
    splitImg.channels = CH.map((c, i) => {
      const cv = document.createElement('canvas');
      cv.width = splitImg.w; cv.height = splitImg.h;
      const x = cv.getContext('2d');
      const img = x.createImageData(splitImg.w, splitImg.h);
      let mn = 255, mx = 0;
      for (let p = 0; p < img.data.length; p += 4) {
        const v = splitImg.data[p + i];
        img.data[p] = img.data[p + 1] = img.data[p + 2] = v; img.data[p + 3] = 255;
        if (v < mn) mn = v; if (v > mx) mx = v;
      }
      x.putImageData(img, 0, 0);
      const wrap = document.createElement('div');
      wrap.innerHTML = `<div style="font-size:12px;margin-bottom:4px"><span style="color:${COLORS[i]}">●</span> ${c} <span class="muted" style="font-family:var(--mono)">min ${mn} / max ${mx}${mn === mx ? ' (상수)' : ''}</span></div>`;
      wrap.appendChild(cv);
      grid.appendChild(wrap);
      return cv;
    });
  });
  $('#saveSplit').addEventListener('click', async () => {
    if (!splitImg) return TA.toast('이미지를 먼저 넣으세요');
    const files = [];
    for (let i = 0; i < 4; i++) files.push({ name: `${splitImg.name}_${CH[i]}.png`, data: await TA.canvasToBytes(splitImg.channels[i]) });
    TA.download(TA.zip(files), `${splitImg.name}_channels.zip`);
  });

  applyPreset();

  // opened from the AI texture generator:
  // grayscale (mask / height) → first empty slot in pack mode, colour → split mode
  TA.onHandoff(async (file, meta) => {
    const px = await TA.readPixels(file);
    if (isGray(px)) {
      const i = Math.max(0, slots.findIndex((s) => !s.img));
      TA.feedFile(slots[i].el.querySelector('.drop'), file);
      TA.toast(`${CH[i]} 슬롯에 넣었어요`);
    } else {
      $('#modeSeg button[data-mode="split"]').click();
      TA.feedFile($('#splitDrop'), file);
    }
  });
})();
