import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

window.__vatReady = true;
const { $, $$ } = TA;
$('#libStatus').textContent = `three r${THREE.REVISION}`;

// =====================================================================
// Scene
// =====================================================================
const vp = $('#viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
vp.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0d11);
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
camera.position.set(0, 1.5, 5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xdde6ff, 0x30281e, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(3, 5, 4);
scene.add(sun);
const gridHelper = new THREE.GridHelper(20, 40, 0x2a2f3a, 0x1a1e26);
scene.add(gridHelper);

const leftGroup = new THREE.Group();   // original
const rightGroup = new THREE.Group();  // VAT playback
scene.add(leftGroup, rightGroup);

function resize() {
  const w = vp.clientWidth, h = vp.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(vp);
resize();

// =====================================================================
// Sources
// =====================================================================
// A source exposes:
//   name, root(Object3D), clips[{name,duration}], vertexCount, index, uv,
//   setTime(t, clipIndex), sample(outFloat32) → positions relative to leftGroup
let src = null;
let bake = null;

function makeGltfSource(gltf, name) {
  const root = gltf.scene;
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && o.geometry?.attributes?.position) meshes.push(o); });
  if (!meshes.length) throw new Error('메시가 없습니다');
  let vertexCount = 0, hasUv = false;
  for (const m of meshes) { vertexCount += m.geometry.attributes.position.count; if (m.geometry.attributes.uv) hasUv = true; }
  // merged index + uv
  const idx = [];
  const uv = hasUv ? new Float32Array(vertexCount * 2) : null;
  let base = 0;
  for (const m of meshes) {
    const g = m.geometry, n = g.attributes.position.count;
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base);
    else for (let i = 0; i < n; i++) idx.push(i + base);
    if (uv && g.attributes.uv) for (let i = 0; i < n; i++) { uv[(base + i) * 2] = g.attributes.uv.getX(i); uv[(base + i) * 2 + 1] = g.attributes.uv.getY(i); }
    base += n;
  }
  const mixer = gltf.animations.length ? new THREE.AnimationMixer(root) : null;
  let curClip = -1;
  const tmp = new THREE.Vector3();
  const M = new THREE.Matrix4();
  const groupInv = new THREE.Matrix4();
  return {
    name,
    root,
    clips: gltf.animations.length ? gltf.animations.map((c) => ({ name: c.name || 'clip', duration: c.duration })) : [{ name: '(애니메이션 없음)', duration: 1 }],
    vertexCount,
    index: new Uint32Array(idx),
    uv,
    triangles: idx.length / 3,
    setTime(t, clipIndex) {
      if (mixer) {
        if (clipIndex !== curClip) {
          mixer.stopAllAction();
          mixer.clipAction(gltf.animations[clipIndex]).play();
          curClip = clipIndex;
        }
        mixer.setTime(t);
      }
      root.updateMatrixWorld(true);
    },
    sample(out) {
      leftGroup.updateMatrixWorld(true);
      groupInv.copy(leftGroup.matrixWorld).invert();
      let o = 0;
      for (const m of meshes) {
        M.multiplyMatrices(groupInv, m.matrixWorld);
        const n = m.geometry.attributes.position.count;
        for (let i = 0; i < n; i++) {
          m.getVertexPosition(i, tmp).applyMatrix4(M);
          out[o++] = tmp.x; out[o++] = tmp.y; out[o++] = tmp.z;
        }
      }
    },
  };
}

function makeProceduralSource(kind) {
  let geo, fn;
  if (kind === 'flag') {
    geo = new THREE.PlaneGeometry(2, 1.2, 48, 28);
    geo.translate(1, 1.6, 0);
    fn = (x, y, z, t) => {
      const w = Math.PI * 2;
      const k = x / 2; // 0 at pole
      const dz = Math.sin(x * 3.2 - t * w) * 0.18 * k + Math.sin(y * 5 + x * 2 - t * w * 2) * 0.04 * k;
      const dy = -k * k * 0.12 + Math.sin(x * 2.5 - t * w) * 0.03 * k;
      return [x - k * 0.05 * (1 + Math.cos(x * 3.2 - t * w)), y + dy, z + dz];
    };
    // pole
  } else {
    geo = new THREE.CylinderGeometry(0.05, 0.2, 2.2, 20, 60);
    geo.translate(0, 1.1, 0);
    fn = (x, y, z, t) => {
      const w = Math.PI * 2;
      const h = y / 2.2;
      const ph = t * w - y * 1.6;
      const twist = Math.sin(t * w) * 1.2 * h;
      const c = Math.cos(twist), s = Math.sin(twist);
      const rx = x * c - z * s, rz = x * s + z * c;
      return [rx + Math.sin(ph) * 0.55 * h * h, y * (1 - 0.06 * h * Math.sin(ph * 2)), rz + Math.cos(ph * 0.8) * 0.35 * h * h];
    };
  }
  const rest = geo.attributes.position.array.slice();
  const mat = new THREE.MeshStandardMaterial({ color: kind === 'flag' ? 0xe0533a : 0x8f6ad8, roughness: 0.6, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  const root = new THREE.Group();
  root.add(mesh);
  if (kind === 'flag') {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3, 8), new THREE.MeshStandardMaterial({ color: 0x999999 }));
    pole.position.set(0, 1.5, 0);
    root.add(pole);
  }
  let time = 0;
  const n = geo.attributes.position.count;
  const evalInto = (out, t) => {
    for (let i = 0; i < n; i++) {
      const p = fn(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2], t);
      out[i * 3] = p[0]; out[i * 3 + 1] = p[1]; out[i * 3 + 2] = p[2];
    }
  };
  return {
    name: kind === 'flag' ? 'DemoFlag' : 'DemoTentacle',
    root,
    clips: [{ name: 'Loop', duration: 1 }],
    vertexCount: n,
    index: new Uint32Array(geo.index.array),
    uv: geo.attributes.uv.array.slice(),
    triangles: geo.index.count / 3,
    setTime(t) {
      time = t;
      evalInto(geo.attributes.position.array, t);
      geo.attributes.position.needsUpdate = true;
      geo.computeVertexNormals();
    },
    sample(out) { evalInto(out, time); },
  };
}

function setSource(s) {
  // clear previous
  leftGroup.clear(); rightGroup.clear();
  bake = null;
  src = s;
  leftGroup.add(s.root);
  // clip list
  $('#clip').innerHTML = s.clips.map((c, i) => `<option value="${i}">${c.name} (${c.duration.toFixed(2)}s)</option>`).join('');
  applyClipDefaults();
  s.setTime(0, 0);
  frameCamera();
  $('#bakeBtn').disabled = false;
  ['#dlZip', '#dlPos', '#dlNrm', '#dlMesh'].forEach((b) => ($(b).disabled = true));
  updateStats();
  $('#hlsl').textContent = 'VAT를 구우면 값이 채워집니다.';
}

function applyClipDefaults() {
  const c = src.clips[+$('#clip').value || 0];
  $('#tStart').value = 0;
  $('#tEnd').value = +c.duration.toFixed(4);
  recalcFrames();
}
function recalcFrames() {
  const dur = Math.max(0, +$('#tEnd').value - +$('#tStart').value);
  const fps = Math.max(1, +$('#fps').value);
  const n = Math.round(dur * fps) + ($('#loopClip').checked ? 0 : 1);
  $('#frames').value = Math.max(2, n);
}
$('#clip').addEventListener('change', applyClipDefaults);
['#tStart', '#tEnd', '#fps', '#loopClip'].forEach((s) => $(s).addEventListener('input', recalcFrames));

function frameCamera() {
  const N = src.vertexCount;
  const buf = new Float32Array(N * 3);
  src.sample(buf);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < N; i++) box.expandByPoint(v.fromArray(buf, i * 3));
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const gap = Math.max(size.x, size.z, 0.2) * 0.75 + 0.1;
  leftGroup.position.set(-gap - center.x, 0, -center.z);
  rightGroup.position.set(gap - center.x, 0, -center.z);
  const r = Math.max(size.length(), 0.5);
  controls.target.set(0, center.y, 0);
  camera.position.set(0, center.y + r * 0.35, r * 1.9 + gap);
  camera.near = r / 100; camera.far = r * 100;
  camera.updateProjectionMatrix();
  gridHelper.scale.setScalar(Math.max(0.25, r / 4));
}

// =====================================================================
// Loading
// =====================================================================
const loader = new GLTFLoader();
TA.dropZone($('#drop'), async (files) => {
  const f = files[0]; if (!f) return;
  $('#loadErr').textContent = '';
  $('#drop span').textContent = `불러오는 중… ${f.name}`;
  try {
    const buf = await f.arrayBuffer();
    const gltf = await new Promise((res, rej) => loader.parse(buf, '', res, rej));
    const s = makeGltfSource(gltf, f.name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_'));
    setSource(s);
    $('#drop span').textContent = `${f.name} — 정점 ${s.vertexCount.toLocaleString()}개, 클립 ${gltf.animations.length}개`;
    if (!gltf.animations.length) $('#loadErr').textContent = '애니메이션 클립이 없습니다. 정지 포즈만 구워집니다.';
  } catch (e) {
    console.error(e);
    $('#drop span').textContent = '애니메이션 GLB를 놓거나 클릭';
    $('#loadErr').textContent = '불러오기 실패: ' + (e.message || e) + ' (외부 .bin/텍스처를 참조하는 .gltf는 GLB로 변환하세요)';
  }
});
$('#demoFlag').addEventListener('click', () => { setSource(makeProceduralSource('flag')); $('#drop span').textContent = '데모: 깃발'; });
$('#demoTentacle').addEventListener('click', () => { setSource(makeProceduralSource('tentacle')); $('#drop span').textContent = '데모: 촉수'; });

// =====================================================================
// Axis remap
// =====================================================================
const AXES = [['+X', 0, 1], ['-X', 0, -1], ['+Y', 1, 1], ['-Y', 1, -1], ['+Z', 2, 1], ['-Z', 2, -1]];
$$('.ax').forEach((s, i) => {
  s.innerHTML = AXES.map((a, j) => `<option value="${j}">${a[0]}</option>`).join('');
  s.value = [5, 0, 2][i]; // default = Unreal guess
});
$('#axisPreset').addEventListener('change', () => { $('#customAxis').style.display = $('#axisPreset').value === 'custom' ? '' : 'none'; });
function getRemap() {
  const p = $('#axisPreset').value;
  if (p === 'unreal') return { map: [[2, -1], [0, 1], [1, 1]], scale: 100, unit: 'cm' };
  if (p === 'unity') return { map: [[0, -1], [1, 1], [2, 1]], scale: 1, unit: 'm' };
  if (p === 'none') return { map: [[0, 1], [1, 1], [2, 1]], scale: 1, unit: 'm' };
  const map = $$('.ax').map((s) => [AXES[+s.value][1], AXES[+s.value][2]]);
  const used = new Set(map.map((m) => m[0]));
  if (used.size !== 3) throw new Error('사용자 지정 축이 겹칩니다 (X/Y/Z를 한 번씩 써야 함)');
  return { map, scale: +$('#axScale').value || 1, unit: '' };
}

// =====================================================================
// Bake
// =====================================================================
$('#bakeBtn').addEventListener('click', async () => {
  if (!src) return;
  $('#bakeBtn').disabled = true;
  try { await doBake(); } catch (e) { console.error(e); TA.toast('굽기 실패: ' + e.message); }
  $('#bakeBtn').disabled = false;
});

async function doBake() {
  const t0 = performance.now();
  const V = src.vertexCount;
  const N = Math.max(2, +$('#frames').value | 0);
  const tStart = +$('#tStart').value, tEnd = +$('#tEnd').value;
  const loop = $('#loopClip').checked;
  const clipIdx = +$('#clip').value || 0;
  const mode = $('#mode').value;
  const bits = +$('#bits').value;
  const maxQ = bits === 16 ? 65535 : 255;
  const maxW = +$('#maxW').value;
  const bakeN = $('#bakeNormals').checked;
  const remap = getRemap();

  const W = Math.min(maxW, V);
  const rowsPerFrame = Math.ceil(V / W);
  const H = N * rowsPerFrame;
  if (H > 16384) throw new Error(`텍스처 높이 ${H}px가 너무 큽니다 — 프레임 수를 줄이거나 최대 가로를 늘리세요`);

  const times = Array.from({ length: N }, (_, i) => tStart + (tEnd - tStart) * (loop ? i / N : i / (N - 1)));
  const P = new Float32Array(N * V * 3);
  const NR = bakeN ? new Float32Array(N * V * 3) : null;
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(new Float32Array(V * 3), 3);
  geo.setAttribute('position', posAttr);
  geo.setIndex(new THREE.BufferAttribute(src.index, 1));

  const prog = $('#prog');
  const frameBuf = new Float32Array(V * 3);
  const restNormals = new Float32Array(V * 3);
  for (let f = 0; f < N; f++) {
    src.setTime(times[f], clipIdx);
    src.sample(frameBuf);
    P.set(frameBuf, f * V * 3);
    posAttr.array.set(frameBuf);
    posAttr.needsUpdate = true;
    geo.computeVertexNormals();
    const nrm = geo.attributes.normal.array;
    if (NR) NR.set(nrm, f * V * 3);
    if (f === 0) restNormals.set(nrm);
    prog.style.width = ((f + 1) / N) * 80 + '%';
    if (f % 4 === 3) await new Promise((r) => setTimeout(r));
  }
  const rest = P.slice(0, V * 3);

  // --- remap + value range ---
  const { map, scale } = remap;
  const vals = new Float32Array(N * V * 3);
  for (let f = 0; f < N; f++) {
    for (let i = 0; i < V; i++) {
      const o = (f * V + i) * 3;
      const r = i * 3;
      const p = mode === 'offset'
        ? [P[o] - rest[r], P[o + 1] - rest[r + 1], P[o + 2] - rest[r + 2]]
        : [P[o], P[o + 1], P[o + 2]];
      for (let a = 0; a < 3; a++) vals[o + a] = p[map[a][0]] * map[a][1] * scale;
    }
  }
  const bmin = [Infinity, Infinity, Infinity], bmax = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vals.length; i += 3) for (let a = 0; a < 3; a++) {
    if (vals[i + a] < bmin[a]) bmin[a] = vals[i + a];
    if (vals[i + a] > bmax[a]) bmax[a] = vals[i + a];
  }
  if ($('#boundsMode').value === 'uniform') {
    const lo = Math.min(...bmin), hi = Math.max(...bmax);
    bmin.fill(lo); bmax.fill(hi);
  }
  const range = bmax.map((x, a) => Math.max(1e-8, x - bmin[a]));

  // --- quantize into textures ---
  const posQ = bits === 16 ? new Uint16Array(W * H * 4) : new Uint8Array(W * H * 4);
  const nrmQ = NR ? (bits === 16 ? new Uint16Array(W * H * 4) : new Uint8Array(W * H * 4)) : null;
  const posF = new Float32Array(W * H * 4); // dequantized, back in glTF space (for preview)
  const nrmF = NR ? new Float32Array(W * H * 4) : null;
  let maxErr = 0;
  const inv = (out, a, val, s) => { out[map[a][0]] = (val * map[a][1]) / s; };
  const tmpG = [0, 0, 0];
  for (let f = 0; f < N; f++) {
    for (let i = 0; i < V; i++) {
      const px = ((f * rowsPerFrame + Math.floor(i / W)) * W + (i % W)) * 4;
      const o = (f * V + i) * 3;
      for (let a = 0; a < 3; a++) {
        const q = Math.round(((vals[o + a] - bmin[a]) / range[a]) * maxQ);
        posQ[px + a] = q;
        const dq = bmin[a] + (q / maxQ) * range[a];
        maxErr = Math.max(maxErr, Math.abs(dq - vals[o + a]));
        inv(tmpG, a, dq, scale);
      }
      posQ[px + 3] = maxQ;
      posF[px] = tmpG[0]; posF[px + 1] = tmpG[1]; posF[px + 2] = tmpG[2]; posF[px + 3] = 1;
      if (NR) {
        const n = [NR[o], NR[o + 1], NR[o + 2]];
        for (let a = 0; a < 3; a++) {
          const v = n[map[a][0]] * map[a][1];
          const q = Math.round((v * 0.5 + 0.5) * maxQ);
          nrmQ[px + a] = q;
          inv(tmpG, a, (q / maxQ) * 2 - 1, 1);
        }
        nrmQ[px + 3] = maxQ;
        nrmF[px] = tmpG[0]; nrmF[px + 1] = tmpG[1]; nrmF[px + 2] = tmpG[2]; nrmF[px + 3] = 1;
      }
    }
  }
  prog.style.width = '90%';
  await new Promise((r) => setTimeout(r));

  // --- encode PNGs ---
  const posPng = await TA.encodePNG(W, H, posQ, bits);
  const nrmPng = nrmQ ? await TA.encodePNG(W, H, nrmQ, bits) : null;
  prog.style.width = '100%';

  bake = { V, N, W, H, rowsPerFrame, bits, mode, bmin, bmax, maxErr, remap, fps: +$('#fps').value, times, tStart, tEnd, loop, clipIdx,
    rest, restNormals, posPng, nrmPng, posF, nrmF, ms: performance.now() - t0, name: src.name };

  buildVatPreview();
  drawTexPreview('#posPrev', posQ, W, H, maxQ);
  if (nrmQ) drawTexPreview('#nrmPrev', nrmQ, W, H, maxQ); else { const c = $('#nrmPrev'); c.width = c.height = 2; }
  ['#dlZip', '#dlPos', '#dlMesh'].forEach((b) => ($(b).disabled = false));
  $('#dlNrm').disabled = !nrmPng;
  updateStats();
  writeHlsl();
  TA.toast(`VAT 완료 (${(bake.ms / 1000).toFixed(2)} s)`);
}

function drawTexPreview(sel, q, w, h, maxQ) {
  const c = $(sel);
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h * 4; i++) img.data[i] = (i & 3) === 3 ? 255 : (q[i] / maxQ) * 255;
  ctx.putImageData(img, 0, 0);
  c.style.width = Math.min(600, Math.max(w, 200)) + 'px';
  c.style.height = Math.min(160, Math.max(h, 60)) + 'px';
}

// =====================================================================
// VAT preview (decodes the quantized texture in a vertex shader)
// =====================================================================
let vatMat = null;
function buildVatPreview() {
  rightGroup.clear();
  const b = bake;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(b.rest, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(b.restNormals, 3));
  const idx = new Float32Array(b.V);
  for (let i = 0; i < b.V; i++) idx[i] = i;
  g.setAttribute('vatIndex', new THREE.BufferAttribute(idx, 1));
  g.setIndex(new THREE.BufferAttribute(src.index, 1));
  const tex = (d) => {
    const t = new THREE.DataTexture(d, b.W, b.H, THREE.RGBAFormat, THREE.FloatType);
    t.minFilter = t.magFilter = THREE.NearestFilter;
    t.needsUpdate = true;
    return t;
  };
  vatMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      posTex: { value: tex(b.posF) },
      nrmTex: { value: b.nrmF ? tex(b.nrmF) : null },
      hasNrm: { value: b.nrmF ? 1 : 0 },
      texW: { value: b.W },
      rowsPerFrame: { value: b.rowsPerFrame },
      frameCount: { value: b.N },
      frame: { value: 0 },
      interp: { value: 1 },
      isOffset: { value: b.mode === 'offset' ? 1 : 0 },
      lightDir: { value: new THREE.Vector3(0.5, 0.8, 0.6).normalize() },
    },
    vertexShader: /* glsl */`
      uniform sampler2D posTex;
      uniform sampler2D nrmTex;
      uniform float hasNrm, texW, rowsPerFrame, frameCount, frame, interp, isOffset;
      attribute float vatIndex;
      varying vec3 vN;
      ivec2 texel(float f) {
        int i = int(vatIndex + 0.5);
        int w = int(texW);
        return ivec2(i % w, int(f) * int(rowsPerFrame) + i / w);
      }
      void main() {
        float f0 = floor(frame);
        float f1 = mod(f0 + 1.0, frameCount);
        float a = (frame - f0) * interp;
        vec3 p = mix(texelFetch(posTex, texel(f0), 0).xyz, texelFetch(posTex, texel(f1), 0).xyz, a);
        vec3 pos = isOffset > 0.5 ? position + p : p;
        vec3 n = normal;
        if (hasNrm > 0.5) n = normalize(mix(texelFetch(nrmTex, texel(f0), 0).xyz, texelFetch(nrmTex, texel(f1), 0).xyz, a));
        vN = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 lightDir;
      varying vec3 vN;
      void main() {
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        float d = max(dot(n, lightDir), 0.0);
        vec3 c = vec3(0.18, 0.62, 0.94) * (0.25 + 0.75 * d) + vec3(0.04);
        gl_FragColor = vec4(pow(c, vec3(1.0/2.2)), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(g, vatMat);
  mesh.frustumCulled = false;
  rightGroup.add(mesh);
}

// =====================================================================
// Playback loop
// =====================================================================
let playing = true, playT = 0, lastNow = performance.now();
$('#playBtn').addEventListener('click', () => { playing = !playing; $('#playBtn').textContent = playing ? '⏸ 정지' : '▶ 재생'; });
$('#scrub').addEventListener('input', () => { playing = false; $('#playBtn').textContent = '▶ 재생'; playT = +$('#scrub').value; });

function animate(now) {
  const dt = Math.min(0.1, (now - lastNow) / 1000); lastNow = now;
  if (src) {
    const tStart = bake ? bake.tStart : +$('#tStart').value;
    const tEnd = bake ? bake.tEnd : +$('#tEnd').value;
    const dur = Math.max(1e-3, tEnd - tStart);
    if (playing) { playT = (playT + dt / dur) % 1; $('#scrub').value = playT; }
    const t = tStart + playT * dur;
    src.setTime(t, bake ? bake.clipIdx : +$('#clip').value || 0);
    $('#timeLabel').textContent = `${t.toFixed(2)} s`;
    if (bake && vatMat) {
      const fr = bake.loop ? playT * bake.N : playT * (bake.N - 1);
      vatMat.uniforms.frame.value = Math.min(fr, bake.N - 1 + (bake.loop ? 0.999 : 0));
      vatMat.uniforms.interp.value = $('#interp').checked ? 1 : 0;
    }
  }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

// =====================================================================
// Info + HLSL
// =====================================================================
function updateStats() {
  const st = (k, v, c = '') => `<div class="stat"><div class="k">${k}</div><div class="v ${c}">${v}</div></div>`;
  if (!src) { $('#stats').innerHTML = st('입력', '없음'); return; }
  let h = st('정점', src.vertexCount.toLocaleString(), src.vertexCount > 8192 ? 'warn' : '');
  h += st('삼각형', Math.round(src.triangles).toLocaleString());
  if (bake) {
    const b = bake;
    const unit = b.remap.unit || 'u';
    h += st('프레임', b.N);
    h += st('텍스처', `${b.W} × ${b.H}`, TA.isPow2(b.W) && TA.isPow2(b.H) ? '' : 'warn');
    h += st('프레임당 행', b.rowsPerFrame);
    h += st('Bounds Min', b.bmin.map((x) => x.toFixed(2)).join(', '));
    h += st('Bounds Max', b.bmax.map((x) => x.toFixed(2)).join(', '));
    h += st(`최대 양자화 오차 (${unit})`, b.maxErr.toPrecision(3), b.bits === 8 ? 'warn' : '');
    h += st('PNG 크기', `${(b.posPng.size / 1024).toFixed(0)} KB` + (b.nrmPng ? ` + ${(b.nrmPng.size / 1024).toFixed(0)} KB` : ''));
    h += st('굽기 시간', `${(b.ms / 1000).toFixed(2)} s`);
  }
  $('#stats').innerHTML = h;
}

function writeHlsl() {
  const b = bake;
  const f3 = (a) => `float3(${a.map((x) => x.toFixed(6)).join(', ')})`;
  const isOff = b.mode === 'offset';
  const txt = `// ===== ${b.name} VAT — Unreal 머티리얼 Custom 노드 =====
// Output Type: CMOT Float 3
// Inputs : PosTex (Texture Object), UV (TexCoord[1]), Time (Time 노드 또는 파라미터)
${b.nrmPng ? '// 노멀용 Custom 노드는 PosTex 자리에 NrmTex를 넣고 마지막 줄을 아래 NORMAL 버전으로.' : ''}
const float Frames       = ${b.N};
const float FPS          = ${b.fps};
const float RowsPerFrame = ${b.rowsPerFrame};
const float TexHeight    = ${b.H};
const float3 BoundsMin   = ${f3(b.bmin)};
const float3 BoundsMax   = ${f3(b.bmax)};

float frame = floor(fmod(Time * FPS, Frames));
float2 uv   = UV + float2(0, frame * RowsPerFrame / TexHeight);
float3 p    = Texture2DSampleLevel(PosTex, PosTexSampler, uv, 0).rgb;
return lerp(BoundsMin, BoundsMax, p);
// NORMAL 버전:  return normalize(Texture2DSampleLevel(NrmTex, NrmTexSampler, uv, 0).rgb * 2 - 1);

// ----- 연결 -----
${isOff
    ? '// 결과(오프셋, 로컬) → TransformVector(Local→World) → World Position Offset'
    : '// 결과(절대 로컬 위치) − PreSkinnedLocalPosition → TransformVector(Local→World) → World Position Offset'}
// 노멀 → Normal 핀에 쓰려면 머티리얼 Tangent Space Normal 끄고 TransformVector(Local→World)
//        (또는 Vertex Interpolator로 넘겨 픽셀 셰이더에서 사용)

// ----- 텍스처 임포트 설정 -----
// sRGB: 끔 / Filter: Nearest / Mip Gen: NoMipmaps / Never Stream
// Compression: ${b.bits === 16 ? 'HDR (RGBA16F) 또는 16bit 유지 설정' : 'VectorDisplacementmap (RGBA8)'}
// ----- 메시 임포트 설정 -----
// Generate Lightmap UVs: 끔 (UV1을 덮어씀!)  /  Use Full Precision UVs: 켬
// 정점 수 ${b.V}개, UV1 = ((i % ${b.W}) + 0.5) / ${b.W},  (floor(i / ${b.W}) + 0.5) / ${b.H}`;
  $('#hlsl').textContent = txt;
}
$('#copyHlsl').addEventListener('click', () => TA.copy($('#hlsl').textContent));

// =====================================================================
// Export
// =====================================================================
function exportMeshGLB() {
  const b = bake;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(b.rest, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(b.restNormals, 3));
  const vatUV = new Float32Array(b.V * 2);
  for (let i = 0; i < b.V; i++) {
    vatUV[i * 2] = ((i % b.W) + 0.5) / b.W;
    vatUV[i * 2 + 1] = (Math.floor(i / b.W) + 0.5) / b.H;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(src.uv ? src.uv.slice() : vatUV.slice(), 2));
  g.setAttribute('uv1', new THREE.BufferAttribute(vatUV, 2));
  g.setIndex(new THREE.BufferAttribute(src.index, 1));
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: 'M_VAT', color: 0xcccccc }));
  mesh.name = `SM_${b.name}_VAT`;
  return new Promise((res, rej) => new GLTFExporter().parse(mesh, (r) => res(new Blob([r], { type: 'model/gltf-binary' })), rej, { binary: true }));
}

function infoJson() {
  const b = bake;
  return JSON.stringify({
    name: b.name, vertexCount: b.V, frames: b.N, fps: b.fps, loop: b.loop,
    texture: { width: b.W, height: b.H, rowsPerFrame: b.rowsPerFrame, bits: b.bits },
    mode: b.mode, boundsMin: b.bmin, boundsMax: b.bmax, maxQuantizationError: b.maxErr,
    axisRemap: b.remap, uv1: 'u = (i % width + 0.5) / width, v = (floor(i / width) + frame * rowsPerFrame + 0.5) / height',
  }, null, 2);
}

$('#dlPos').addEventListener('click', () => TA.download(bake.posPng, `T_${bake.name}_VAT_Pos.png`));
$('#dlNrm').addEventListener('click', () => bake.nrmPng && TA.download(bake.nrmPng, `T_${bake.name}_VAT_Nrm.png`));
$('#dlMesh').addEventListener('click', async () => TA.download(await exportMeshGLB(), `SM_${bake.name}_VAT.glb`));
$('#dlZip').addEventListener('click', async () => {
  const b = bake;
  const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer());
  const enc = new TextEncoder();
  const files = [
    { name: `T_${b.name}_VAT_Pos.png`, data: await bytes(b.posPng) },
    { name: `SM_${b.name}_VAT.glb`, data: await bytes(await exportMeshGLB()) },
    { name: `${b.name}_VAT.json`, data: enc.encode(infoJson()) },
    { name: `${b.name}_VAT_Unreal.txt`, data: enc.encode($('#hlsl').textContent) },
  ];
  if (b.nrmPng) files.splice(1, 0, { name: `T_${b.name}_VAT_Nrm.png`, data: await bytes(b.nrmPng) });
  TA.download(TA.zip(files), `${b.name}_VAT.zip`);
});

updateStats();
// start with a demo so the page isn't empty
setSource(makeProceduralSource('flag'));
$('#drop span').textContent = '데모: 깃발 (GLB를 놓으면 교체)';

