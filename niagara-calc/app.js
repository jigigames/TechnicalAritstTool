(() => {
  const { $, fmt } = TA;
  const STORE = 'ta-niagara-calc-v1';
  const saved = JSON.parse(localStorage.getItem(STORE) || '{}');

  const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const linToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  const f6 = (n) => Number(n).toFixed(6);
  const hex2 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0').toUpperCase();

  // ---------------------------------------------------------------- calculators
  const CALCS = [
    {
      id: 'count',
      title: '파티클 수 / 메모리 추정',
      desc: 'Spawn Rate + Burst로 동시에 살아있는 파티클 수를 추정. GPU 고정 할당량 잡을 때.',
      fields: [
        ['rate', 'Spawn Rate', 200, '/s'],
        ['fps', '게임 FPS', 60, 'fps'],
        ['lifeMin', 'Lifetime Min', 1.5, 's'],
        ['lifeMax', 'Lifetime Max', 2.5, 's'],
        ['burst', 'Burst Count', 50, '개'],
        ['interval', 'Burst 간격 (0=1회)', 0, 's'],
        ['emitters', '같은 이미터 인스턴스 수', 1, '개'],
        ['bytes', '파티클당 바이트(대략)', 128, 'B'],
      ],
      compute(v) {
        const avgLife = (v.lifeMin + v.lifeMax) / 2;
        const steady = v.rate * avgLife;
        const contPeak = v.rate * v.lifeMax;
        const burstAlive = v.interval > 0 ? v.burst * Math.ceil(v.lifeMax / v.interval) : v.burst;
        const peak = Math.ceil(contPeak + burstAlive);
        const perFrame = v.rate / v.fps;
        const total = peak * v.emitters;
        return {
          rows: [
            ['평균 동시 파티클 (연속)', fmt(steady, 1)],
            ['최대 동시 파티클 (연속)', fmt(contPeak, 1)],
            ['Burst로 겹치는 수', fmt(burstAlive, 0)],
            ['피크 (이미터 1개)', fmt(peak, 0)],
            ['피크 × 인스턴스', fmt(total, 0), total > 50000 ? 'warn' : ''],
            '-',
            ['프레임당 스폰 수', fmt(perFrame, 3), perFrame < 1 ? 'warn' : ''],
            ['정상상태 도달 시간', fmt(v.lifeMax, 2) + ' s'],
            ['권장 GPU 고정 할당 (+10%)', fmt(Math.ceil(peak * 1.1), 0)],
            ['파티클 메모리 (대략)', fmt(total * v.bytes / 1024, 1) + ' KB'],
          ],
          note: perFrame < 1 ? `프레임당 스폰이 1 미만 → 매 프레임 스폰되지 않고 ${fmt(1 / perFrame, 1)}프레임마다 1개씩 나옵니다.` : '',
        };
      },
    },
    {
      id: 'traj',
      title: '궤적 · 중력 · 드래그 → Fixed Bounds',
      desc: 'Add Velocity in Cone(축 +Z) + Gravity Force + Drag 기준. 바운드는 원뿔 방향·속도 범위를 샘플링해서 계산.',
      fields: [
        ['speedMin', '속도 Min', 300, 'cm/s'],
        ['speedMax', '속도 Max', 600, 'cm/s'],
        ['cone', '콘 각도 (반각)', 30, '°'],
        ['gravity', '중력 Z', -980, 'cm/s²'],
        ['drag', 'Drag', 1, '1/s'],
        ['life', 'Lifetime Max', 2, 's'],
        ['spawnR', '스폰 구 반지름', 10, 'cm'],
        ['sprite', '스프라이트 크기 Max', 40, 'cm'],
      ],
      compute(v, card) {
        const g = v.gravity, k = Math.max(0, v.drag), T = Math.max(0.01, v.life);
        const pos = (v0, a, t) => (k < 1e-6 ? v0 * t + 0.5 * a * t * t : (a / k) * t + (v0 - a / k) * (1 - Math.exp(-k * t)) / k);
        const vel = (v0, a, t) => (k < 1e-6 ? v0 + a * t : a / k + (v0 - a / k) * Math.exp(-k * t));
        const cone = (v.cone * Math.PI) / 180;
        const mn = [0, 0, 0], mx = [0, 0, 0];
        const paths = [];
        const STEPS = 64;
        const thetas = [0, cone * 0.5, cone];
        for (const sp of [v.speedMin, v.speedMax]) {
          for (const th of thetas) {
            const phis = th === 0 ? [0] : Array.from({ length: 16 }, (_, i) => (i / 16) * Math.PI * 2);
            for (const ph of phis) {
              const vx = sp * Math.sin(th) * Math.cos(ph), vy = sp * Math.sin(th) * Math.sin(ph), vz = sp * Math.cos(th);
              const path = [];
              for (let i = 0; i <= STEPS; i++) {
                const t = (i / STEPS) * T;
                const p = [pos(vx, 0, t), pos(vy, 0, t), pos(vz, g, t)];
                for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], p[a]); mx[a] = Math.max(mx[a], p[a]); }
                if (Math.abs(ph) < 1e-6 || Math.abs(ph - Math.PI) < 1e-6) path.push(p);
              }
              if (path.length) paths.push({ path, fast: sp === v.speedMax });
            }
          }
        }
        const m = v.spawnR + v.sprite / 2;
        const bmin = mn.map((x) => x - m), bmax = mx.map((x) => x + m);
        // apex of the straight-up shot
        let apexT = 0, apexZ = 0;
        if (g < 0) {
          // find t where vz = 0 by bisection
          if (vel(v.speedMax, g, 0) > 0) {
            let lo = 0, hi = 1000;
            for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; (vel(v.speedMax, g, mid) > 0 ? (lo = mid) : (hi = mid)); }
            apexT = lo; apexZ = pos(v.speedMax, g, lo);
          }
        }
        const term = k > 1e-6 ? Math.abs(g / k) : Infinity;
        card._paths = { paths, bmin, bmax };
        const fv = (a) => `(X=${a[0].toFixed(1)},Y=${a[1].toFixed(1)},Z=${a[2].toFixed(1)})`;
        return {
          rows: [
            ['최고점 (속도 Max, 수직)', fmt(apexZ, 1) + ' cm'],
            ['최고점 도달 시간', apexT > 0 ? fmt(apexT, 3) + ' s' : '—'],
            ['Lifetime 끝 높이 (수직)', fmt(pos(v.speedMax, g, T), 1) + ' cm'],
            ['최대 수평 퍼짐 반경', fmt(Math.max(Math.abs(mn[0]), mx[0]), 1) + ' cm'],
            ['종단 속도 |g/drag|', isFinite(term) ? fmt(term, 1) + ' cm/s' : '∞ (드래그 0)'],
            '-',
            ['Bounds Min', fv(bmin)],
            ['Bounds Max', fv(bmax)],
            ['Bounds 크기', fv(bmax.map((x, i) => x - bmin[i]))],
          ],
          code: `Fixed Bounds (이미터 로컬, 복사 → Fixed Bounds에 붙여넣기)\n(Min=(X=${f6(bmin[0])},Y=${f6(bmin[1])},Z=${f6(bmin[2])}),Max=(X=${f6(bmax[0])},Y=${f6(bmax[1])},Z=${f6(bmax[2])}),IsValid=True)`,
          canvas: true,
        };
      },
      draw(cv, card) {
        const d = card._paths; if (!d) return;
        const ctx = cv.getContext('2d');
        const W = cv.width = cv.clientWidth * devicePixelRatio, H = cv.height = cv.clientHeight * devicePixelRatio;
        ctx.clearRect(0, 0, W, H);
        const { bmin, bmax } = d;
        const pad = 16 * devicePixelRatio;
        const sx = (W - pad * 2) / Math.max(1, bmax[0] - bmin[0]);
        const sz = (H - pad * 2) / Math.max(1, bmax[2] - bmin[2]);
        const s = Math.min(sx, sz);
        const ox = W / 2 - ((bmin[0] + bmax[0]) / 2) * s, oz = H / 2 + ((bmin[2] + bmax[2]) / 2) * s;
        const P = (x, z) => [ox + x * s, oz - z * s];
        // ground
        ctx.strokeStyle = '#2a2f3a'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, P(0, 0)[1]); ctx.lineTo(W, P(0, 0)[1]); ctx.stroke();
        // bounds
        const [x0, z1] = P(bmin[0], bmax[2]), [x1, z0] = P(bmax[0], bmin[2]);
        ctx.strokeStyle = '#f6ad55'; ctx.setLineDash([6, 4]); ctx.strokeRect(x0, z1, x1 - x0, z0 - z1); ctx.setLineDash([]);
        for (const p of d.paths) {
          ctx.strokeStyle = p.fast ? 'rgba(47,168,240,.95)' : 'rgba(47,168,240,.4)';
          ctx.beginPath();
          p.path.forEach((q, i) => { const [x, y] = P(q[0], q[2]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
          ctx.stroke();
        }
        ctx.fillStyle = '#9097a5'; ctx.font = `${11 * devicePixelRatio}px monospace`;
        ctx.fillText('측면(XZ) — 점선: Fixed Bounds', 8 * devicePixelRatio, 14 * devicePixelRatio);
      },
    },
    {
      id: 'subuv',
      title: 'SubUV 플립북 재생 속도',
      desc: 'Sub UV Animation 모듈의 Linear / Infinite Loops 모드 값.',
      fields: [
        ['frames', '총 프레임 수', 64, '장'],
        ['fps', '원하는 재생 FPS', 30, 'fps'],
        ['life', '파티클 Lifetime', 1.5, 's'],
        ['cols', '열 (Sub Image X)', 8, ''],
      ],
      compute(v) {
        const rows = Math.ceil(v.frames / Math.max(1, v.cols));
        const linFps = v.frames / v.life;
        return {
          rows: [
            ['Sub Image Size', `${v.cols} × ${rows}`],
            ['Linear 모드 실제 재생 FPS', fmt(linFps, 2), Math.abs(linFps - v.fps) / v.fps > 0.25 ? 'warn' : ''],
            ['원하는 FPS 맞추려면 Lifetime', fmt(v.frames / v.fps, 3) + ' s'],
            '-',
            ['Infinite Loops: 초당 루프', fmt(v.fps / v.frames, 4)],
            ['수명 동안 루프 횟수', fmt((v.fps * v.life) / v.frames, 3)],
            ['수명 동안 보이는 프레임', fmt(Math.min(v.frames, v.fps * v.life), 1)],
            ['프레임당 시간', fmt(1000 / v.fps, 2) + ' ms'],
          ],
          note: linFps > v.fps * 1.25 ? 'Linear 모드면 원하는 FPS보다 빨리 재생됩니다 — Lifetime을 늘리거나 Infinite Loops 모드를 쓰세요.' :
            linFps < v.fps * 0.75 ? 'Linear 모드면 원하는 FPS보다 느리게(늘어져) 재생됩니다.' : '',
        };
      },
    },
    {
      id: 'color',
      title: '색상: HEX(sRGB) → Linear Color',
      desc: 'Niagara/머티리얼 파라미터는 Linear. 컬러피커 HEX를 그대로 넣으면 색이 떠 보입니다.',
      fields: [
        ['hex', 'HEX', '#FF7A1A', '', 'color'],
        ['intensity', 'HDR 강도 (배수)', 10, '×'],
        ['alpha', 'Alpha', 1, ''],
      ],
      compute(v) {
        const h = String(v.hex).replace('#', '');
        const s = [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16) / 255 || 0);
        const lin = s.map(srgbToLin);
        const hdr = lin.map((c) => c * v.intensity);
        const lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
        const ue = (c) => `(R=${f6(c[0])},G=${f6(c[1])},B=${f6(c[2])},A=${f6(v.alpha)})`;
        return {
          rows: [
            ['sRGB 0~1', s.map((c) => c.toFixed(4)).join(', ')],
            ['Linear 0~1', lin.map((c) => c.toFixed(4)).join(', ')],
            ['Linear × 강도', hdr.map((c) => c.toFixed(3)).join(', ')],
            ['강도 EV (log2)', fmt(Math.log2(Math.max(1e-6, v.intensity)), 2)],
            ['Linear 휘도', fmt(lum, 4)],
            ['HDR 휘도', fmt(lum * v.intensity, 3)],
          ],
          code: `Linear Color (UE 복사/붙여넣기)\n${ue(hdr)}\n\n강도 미적용\n${ue(lin)}`,
          swatch: '#' + h,
        };
      },
    },
    {
      id: 'linhex',
      title: '역변환: Linear Color → HEX',
      desc: 'HDR 값이면 최대 채널로 나눠서 색과 강도를 분리합니다.',
      fields: [
        ['r', 'R (Linear)', 8, ''],
        ['g', 'G (Linear)', 2.4, ''],
        ['b', 'B (Linear)', 0.3, ''],
      ],
      compute(v) {
        const c = [v.r, v.g, v.b].map((x) => Math.max(0, x));
        const m = Math.max(1, ...c);
        const norm = c.map((x) => x / m);
        const hex = '#' + norm.map((x) => hex2(linToSrgb(x))).join('');
        return {
          rows: [
            ['HEX (sRGB)', hex],
            ['분리된 강도', fmt(m, 4) + '×'],
            ['EV', fmt(Math.log2(m), 2)],
            ['sRGB 0~1', norm.map((x) => linToSrgb(x).toFixed(4)).join(', ')],
          ],
          swatch: hex,
        };
      },
    },
    {
      id: 'overdraw',
      title: '스프라이트 화면 크기 / 오버드로우',
      desc: '카메라 거리에서 스프라이트가 몇 px인지, 화면 전체 평균 오버드로우가 얼마인지 대략 계산.',
      fields: [
        ['size', '스프라이트 크기', 100, 'cm'],
        ['dist', '카메라 거리', 800, 'cm'],
        ['fov', '수평 FOV', 90, '°'],
        ['resX', '해상도 X', 1920, 'px'],
        ['resY', '해상도 Y', 1080, 'px'],
        ['count', '화면에 보이는 수', 300, '개'],
        ['fill', '불투명 면적 비율', 60, '%'],
        ['cluster', '몰려있는 화면 비율', 25, '%'],
      ],
      compute(v) {
        const w = 2 * v.dist * Math.tan((v.fov * Math.PI) / 360);
        const px = (v.size / w) * v.resX;
        const area = px * px * (v.fill / 100);
        const total = area * v.count;
        const screen = v.resX * v.resY;
        const avg = total / screen;
        const local = total / (screen * Math.max(0.01, v.cluster / 100));
        return {
          rows: [
            ['화면 가로 폭 (그 거리에서)', fmt(w, 1) + ' cm'],
            ['스프라이트 화면 크기', fmt(px, 1) + ' px'],
            ['화면 대비 크기', fmt((px / v.resX) * 100, 1) + ' %'],
            ['총 셰이딩 픽셀', fmt(total / 1e6, 2) + ' M'],
            ['화면 평균 오버드로우', fmt(avg, 2) + '×', avg > 2 ? 'warn' : ''],
            ['몰린 영역 오버드로우', fmt(local, 2) + '×', local > 6 ? 'warn' : ''],
            ['권장 텍스처 크기 (1:1 텍셀)', TA.nextPow2(Math.max(1, px)) + ' px'],
          ],
          note: local > 6 ? '몰린 영역 오버드로우가 높습니다 — 수를 줄이고 크기를 키우거나, 컷아웃(Sub UV Cutout) / 낮은 해상도 반투명을 고려.' : '',
        };
      },
    },
    {
      id: 'trail',
      title: '리본/트레일: Spawn Per Unit',
      desc: '이동 속도와 Spawn Per Unit으로 초당 스폰·동시 파티클·간격 계산.',
      fields: [
        ['speed', '이동 속도', 1500, 'cm/s'],
        ['spu', 'Spawn Per Unit', 0.1, '/cm'],
        ['life', 'Lifetime', 0.5, 's'],
        ['fps', '게임 FPS', 60, 'fps'],
      ],
      compute(v) {
        const rate = v.speed * v.spu;
        const perFrameDist = v.speed / v.fps;
        return {
          rows: [
            ['초당 스폰', fmt(rate, 1) + ' /s'],
            ['동시 파티클', fmt(rate * v.life, 0)],
            ['파티클 간격', fmt(1 / Math.max(1e-6, v.spu), 2) + ' cm'],
            ['프레임당 이동 거리', fmt(perFrameDist, 2) + ' cm'],
            ['프레임당 스폰', fmt(perFrameDist * v.spu, 2)],
            ['트레일 길이', fmt(v.speed * v.life, 1) + ' cm'],
          ],
        };
      },
    },
    {
      id: 'units',
      title: '단위 변환',
      desc: '속도·각속도·시간 변환 (UE: 1 uu = 1 cm, 회전 속도는 도/초).',
      fields: [
        ['kmh', '속도', 36, 'km/h'],
        ['degs', '각속도', 360, '°/s'],
        ['frames', '프레임 수', 48, 'f'],
        ['fps', 'FPS', 24, 'fps'],
      ],
      compute(v) {
        const ms = v.kmh / 3.6;
        return {
          rows: [
            ['m/s', fmt(ms, 3)],
            ['cm/s (UE 속도)', fmt(ms * 100, 2)],
            ['cm/frame @60', fmt((ms * 100) / 60, 3)],
            '-',
            ['rev/s (초당 회전)', fmt(v.degs / 360, 4)],
            ['rad/s', fmt((v.degs * Math.PI) / 180, 4)],
            ['RPM', fmt((v.degs / 360) * 60, 2)],
            '-',
            ['프레임 → 초', fmt(v.frames / v.fps, 4) + ' s'],
            ['1프레임', fmt(1000 / v.fps, 3) + ' ms'],
          ],
        };
      },
    },
  ];

  // ---------------------------------------------------------------- render
  const grid = $('#grid');
  const state = {};

  function build() {
    grid.innerHTML = '';
    for (const c of CALCS) {
      state[c.id] = state[c.id] || {};
      const el = document.createElement('section');
      el.className = 'card calc';
      el.innerHTML = `<h2>${c.title}</h2><p class="desc">${c.desc}</p><div class="inputs"></div><div class="results"></div>`;
      const inputs = el.querySelector('.inputs');
      for (const [key, label, def, unit, type] of c.fields) {
        const val = saved[c.id]?.[key] ?? def;
        state[c.id][key] = val;
        const f = document.createElement('div');
        f.className = 'field' + (type === 'color' ? ' full' : '');
        if (type === 'color') {
          f.innerHTML = `<label>${label}</label><div class="row" style="flex-wrap:nowrap"><input type="color" value="${val}" style="width:44px"><input type="text" value="${val}"></div>`;
          f.style.gridTemplateColumns = '1fr 180px';
          const [cp, tx] = f.querySelectorAll('input');
          cp.addEventListener('input', () => { tx.value = cp.value.toUpperCase(); set(c, key, tx.value); });
          tx.addEventListener('input', () => {
            let s = tx.value.trim(); if (!s.startsWith('#')) s = '#' + s;
            if (/^#[0-9a-f]{6}$/i.test(s)) { cp.value = s; set(c, key, s.toUpperCase()); }
          });
        } else {
          f.innerHTML = `<label>${label} <span class="u">${unit}</span></label><input type="number" step="any" value="${val}">`;
          const inp = f.querySelector('input');
          inp.addEventListener('input', () => { if (inp.value !== '' && isFinite(+inp.value)) set(c, key, +inp.value); });
        }
        inputs.appendChild(f);
      }
      c._el = el;
      grid.appendChild(el);
      update(c);
    }
  }

  function set(c, key, val) {
    state[c.id][key] = val;
    saved[c.id] = { ...(saved[c.id] || {}), [key]: val };
    localStorage.setItem(STORE, JSON.stringify(saved));
    update(c);
  }

  function update(c) {
    const el = c._el;
    let r;
    try { r = c.compute(state[c.id], c); } catch (e) { console.error(e); return; }
    const res = el.querySelector('.results');
    res.innerHTML = r.rows.map((row) => row === '-' ? '<div class="sep"></div>' :
      `<div class="k">${row[0]}</div><div class="v ${row[2] || ''}">${row[1]}</div>`).join('');
    // optional bits — create once, then update
    const ensure = (sel, html) => { let n = el.querySelector(sel); if (!n) { el.insertAdjacentHTML('beforeend', html); n = el.querySelector(sel); } return n; };
    if (r.note) ensure('.note', '<p class="hint note" style="color:var(--accent-2);margin:8px 0 0"></p>').textContent = '⚠ ' + r.note;
    else el.querySelector('.note')?.remove();
    if (r.swatch) ensure('.swatch', '<div class="swatch"></div>').style.background = r.swatch;
    if (r.code) {
      const pre = ensure('pre.code', '<pre class="code"></pre>');
      pre.textContent = r.code;
      const btn = ensure('.copybtn', '<button class="copybtn">값 복사</button>');
      btn.onclick = () => {
        const lines = r.code.split('\n').filter((l) => l.startsWith('('));
        TA.copy(lines[0] || r.code);
      };
    }
    if (r.canvas && c.draw) c.draw(ensure('canvas', '<canvas></canvas>'), c);
  }

  window.addEventListener('resize', () => CALCS.forEach((c) => c.draw && update(c)));
  $('#resetBtn').addEventListener('click', () => {
    localStorage.removeItem(STORE);
    for (const k of Object.keys(saved)) delete saved[k];
    for (const k of Object.keys(state)) delete state[k];
    build();
    TA.toast('기본값으로 초기화');
  });

  build();
})();
