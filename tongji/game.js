import * as THREE from './vendor/three.module.js';

/* =========================================================
 *  风之同济 · 2.5D
 *  每个地点是一幅宫崎骏风格的手绘背景 + AI 估计的深度图：
 *   - 深度驱动视差、树叶摇曳、云朵漂移、水面波光
 *   - 角色按深度被前景遮挡，按透视缩放
 *   - 走到画面左右边缘，沿真实校园路线去往相邻地点；M 打开手绘地图
 * ========================================================= */

const $ = id => document.getElementById(id);
const SCENES = await fetch('scenes/scenes.json?' + Date.now()).then(r => r.json());
const byId = Object.fromEntries(SCENES.map(s => [s.id, s]));
const MAJOR = new Set(['正门', '国立柱', '毛主席像', '教学南楼', '教学北楼', '图书馆', '衷和楼', '文远楼', 'C楼', '三好坞', '大礼堂', '西南一楼', '樱花大道', '一二九礼堂', '中法中心', '129运动场', '隐秀桥']);
const visited = new Set(JSON.parse(localStorage.getItem('tj25_visited') || '[]'));

// ---------- 渲染器 ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.domElement.style.touchAction = 'none';
$('app').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const cam = new THREE.OrthographicCamera(0, 1, 0, 1, -10, 10);   // 屏幕坐标：x 右, y 下, [0,1]
const texLoader = new THREE.TextureLoader();
const loadTex = (url, srgb = true) => new Promise((res, rej) => texLoader.load(url, t => {
  t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; res(t);
}, undefined, rej));
const loadImg = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });

const U = {
  uArt: { value: null }, uDepth: { value: null }, uView: { value: new THREE.Vector4(0.5, 0.5, 1, 1) },
  uPar: { value: new THREE.Vector2() }, uTime: { value: 0 }, uHorizon: { value: 0.5 }, uRes: { value: new THREE.Vector2(innerWidth, innerHeight) },
  uWater: { value: 0 }, uHasDepth: { value: 1 },
};

// ---------- 背景 ----------
const bgMat = new THREE.ShaderMaterial({
  uniforms: U, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  vertexShader: `void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D uArt, uDepth; uniform vec4 uView; uniform vec2 uPar, uRes; uniform float uTime, uHorizon, uWater, uHasDepth;
    float D(vec2 p){ return uHasDepth > 0.5 ? texture2D(uDepth, p).r : mix(0.0, 1.0, smoothstep(uHorizon - 0.1, 1.0, p.y)); }
    void main(){
      vec2 s = gl_FragCoord.xy / uRes; s.y = 1.0 - s.y;
      vec2 uv = uView.xy + (s - 0.5) * uView.zw;
      float d = D(uv);
      vec2 suv = uv + (d - 0.35) * uPar;
      vec3 c0 = texture2D(uArt, suv).rgb;
      // 树叶随风
      float green = smoothstep(0.015, 0.1, c0.g - max(c0.r, c0.b) * 0.96);
      float sway = green * smoothstep(0.08, 0.3, d) * (1.0 - smoothstep(0.8, 0.98, d)) * (1.0 - smoothstep(uHorizon - 0.06, uHorizon, uv.y));
      float gust = 0.6 + 0.4 * sin(uTime * 0.6 + uv.x * 3.0);
      suv.x += sway * gust * sin(uTime * 1.8 + uv.y * 70.0 + uv.x * 17.0) * 0.0012;
      suv.y += sway * gust * cos(uTime * 1.4 + uv.x * 53.0) * 0.0007;
      // 云朵缓慢漂移
      float sky = (1.0 - smoothstep(0.03, 0.09, d)) * step(uv.y, uHorizon);
      if (sky > 0.5) {
        vec2 cuv = suv + vec2(sin(uTime * 0.025) * 0.018 + sin(uTime * 0.011 + uv.y * 4.0) * 0.004, 0.0);
        if (D(cuv) < 0.07 && D(suv + (cuv - suv) * 0.5) < 0.07) suv = cuv;
      }
      vec3 col = texture2D(uArt, suv).rgb;
      // 水面波光
      if (uWater > 0.5 && uv.y > uHorizon) {
        float w = smoothstep(0.04, 0.16, col.b - col.r) * smoothstep(0.03, 0.12, col.b - col.g * 0.85);
        vec2 wuv = suv + vec2(sin(uTime * 1.3 + uv.y * 260.0) * 0.0018, 0.0);
        col = mix(col, texture2D(uArt, wuv).rgb, w);
        col += w * 0.12 * pow(max(0.0, sin(uTime * 2.2 + uv.x * 110.0 + uv.y * 330.0)), 24.0);
      }
      // 掠过地面的云影
      float cs = sin(uv.x * 2.6 + uTime * 0.045) * sin(uv.y * 1.8 - uTime * 0.03 + 1.0);
      col *= 1.0 - 0.07 * smoothstep(0.35, 0.95, cs) * smoothstep(uHorizon - 0.05, uHorizon + 0.1, uv.y);
      // 暖光 + 暗角
      col = mix(col, col * vec3(1.05, 1.0, 0.93), 0.45);
      float vig = smoothstep(1.05, 0.3, length((s - 0.5) * vec2(1.0, 0.85)));
      col *= mix(0.8, 1.0, vig);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`
});
const bg = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), bgMat);
bg.position.set(0.5, 0.5, 0); bg.renderOrder = 0; scene.add(bg);

// ---------- 精灵图集（绿幕抠像 + 自动切帧）----------
const CELL_W = 256, CELL_H = 384;
async function buildAtlas() {
  const sheets = [['side', 'scenes/sprites/walk_side.png'], ['front', 'scenes/sprites/walk_front.png'], ['back', 'scenes/sprites/walk_back.png'], ['idle', 'scenes/sprites/idle.png'], ['cat', 'scenes/sprites/cat.png']];
  const atlas = document.createElement('canvas'); atlas.width = CELL_W * 4; atlas.height = CELL_H * sheets.length;
  const ax = atlas.getContext('2d');
  const info = {};
  const imgs = await Promise.all(sheets.map(([, url]) => loadImg(url)));
  for (let r = 0; r < sheets.length; r++) {
    const [name] = sheets[r], img = imgs[r];
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    const id = x.getImageData(0, 0, c.width, c.height), p = id.data, W = c.width, H = c.height;
    const colHas = new Uint32Array(W);
    for (let i = 0; i < W * H; i++) {
      const R = p[i * 4], G = p[i * 4 + 1], B = p[i * 4 + 2];
      const gd = G - Math.max(R, B);
      if (gd > 60) { p[i * 4 + 3] = 0; continue; }
      if (gd > 12) { p[i * 4 + 3] = Math.max(0, 255 - (gd - 12) * 5.3); p[i * 4 + 1] = Math.max(R, B) + 6; }   // 去绿边
      colHas[i % W]++;
    }
    x.putImageData(id, 0, 0);
    // 按列切分出 4 帧
    let segs = [], inS = false, s0 = 0;
    for (let i = 0; i < W; i++) {
      const on = colHas[i] > 3;
      if (on && !inS) { inS = true; s0 = i; } else if (!on && inS) { inS = false; segs.push([s0, i]); }
    }
    if (inS) segs.push([s0, W]);
    segs = segs.filter(sg => sg[1] - sg[0] > W * 0.02);
    while (segs.length > 4) {      // 合并间隔最小的相邻段
      let bi = 0, bg = Infinity;
      for (let i = 0; i < segs.length - 1; i++) { const gap = segs[i + 1][0] - segs[i][1]; if (gap < bg) { bg = gap; bi = i; } }
      segs.splice(bi, 2, [segs[bi][0], segs[bi + 1][1]]);
    }
    const boxes = segs.map(([a, b]) => {
      let y0 = H, y1 = 0;
      for (let yy = 0; yy < H; yy++) for (let xx = a; xx < b; xx += 2) if (p[(yy * W + xx) * 4 + 3] > 40) { if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
      return { x0: a, x1: b, y0, y1 };
    });
    const maxH = Math.max(...boxes.map(b => b.y1 - b.y0)), maxW = Math.max(...boxes.map(b => b.x1 - b.x0));
    const sc = Math.min((CELL_H - 8) / maxH, (CELL_W - 8) / maxW);
    boxes.forEach((b, i) => {
      const w = (b.x1 - b.x0) * sc, h = (b.y1 - b.y0) * sc;
      ax.drawImage(c, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, i * CELL_W + (CELL_W - w) / 2, r * CELL_H + CELL_H - 4 - h, w, h);
    });
    info[name] = { row: r, frames: boxes.length, aspect: (maxW * sc) / (maxH * sc), stand: boxes.reduce((bi, b, i, a) => (b.x1 - b.x0) < (a[bi].x1 - a[bi].x0) ? i : bi, 0) };
  }
  const t = new THREE.CanvasTexture(atlas); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return { tex: t, info, rows: sheets.length };
}

function spriteMaterial(atlas) {
  return new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { ...U, uAtlas: { value: atlas.tex }, uFrame: { value: new THREE.Vector4(0, 0, 0.25, 0.2) }, uFlip: { value: 0 }, uMyDepth: { value: 0.5 }, uAlpha: { value: 1 }, uTint: { value: 1 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D uAtlas, uDepth; uniform vec4 uFrame, uView; uniform vec2 uRes; uniform float uFlip, uMyDepth, uAlpha, uHasDepth, uTint; varying vec2 vUv;
      void main(){
        vec2 s = gl_FragCoord.xy / uRes; s.y = 1.0 - s.y;
        vec2 uv = uView.xy + (s - 0.5) * uView.zw;
        if (uHasDepth > 0.5) { float d = texture2D(uDepth, uv).r; if (d > uMyDepth + 0.045) discard; }
        vec2 f = vec2(uFlip > 0.5 ? 1.0 - vUv.x : vUv.x, 1.0 - vUv.y);
        vec4 c = texture2D(uAtlas, uFrame.xy + f * uFrame.zw);
        if (c.a < 0.08) discard;
        c.rgb *= mix(vec3(1.0), vec3(1.03, 1.0, 0.95), 0.6) * uTint;
        gl_FragColor = vec4(c.rgb, c.a * uAlpha);
        #include <colorspace_fragment>
      }`
  });
}
const shadowMat = new THREE.ShaderMaterial({
  transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, uniforms: { uA: { value: 0.28 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform float uA; varying vec2 vUv; void main(){ float r = length((vUv - 0.5) * 2.0); gl_FragColor = vec4(0.18, 0.2, 0.12, uA * smoothstep(1.0, 0.2, r)); }`
});

// ---------- 状态 ----------
let atlas, girl, girlShadow;
let cur = null, art = null, depthData = null, artRGB = null;     // depthData: {w,h,data}
const view = { cx: 0.5, cy: 0.5, zoom: 1.18, tz: 1.18, W: 1, H: 1, A: 16 / 9 };
const P = { u: 0.5, v: 0.9, vx: 0, vy: 0, face: 'front', flip: 0, anim: 0, idleT: 0 };
let cats = [];
let portals = [];
// 镜头：让人物在屏幕上大致保持同样大小（走远了就推进，走近了就拉远）
let userZoom = 1, hasMoved = false, panT = 0;
function desiredZoom(h) {
  if (!hasMoved) return Math.min(1.6, Math.max(1.0, userZoom));
  const autoZ = h < 0.05 ? Math.min(1.35, 0.05 / Math.max(h, 0.015)) : 1.0;
  return Math.min(1.6, Math.max(1.0, autoZ * userZoom));
}
let started = false, transitioning = false, sceneT = 0, nearPortal = null;

function depthAt(u, v) {
  if (!depthData) return Math.max(0, Math.min(1, (v - U.uHorizon.value) / (1 - U.uHorizon.value)));
  const x = Math.max(0, Math.min(depthData.w - 1, Math.round(u * (depthData.w - 1)))), y = Math.max(0, Math.min(depthData.h - 1, Math.round(v * (depthData.h - 1))));
  return depthData.data[(y * depthData.w + x) * 4] / 255;
}
function pip(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function meta() { return cur.meta || { horizon_y: 0.6, walk_polygon: [[0, 1], [0, 0.78], [1, 0.78], [1, 1]], person_h_bottom: 0.25, far_y: 0.78, person_h_far: 0.06, spawn: [0.5, 0.9] }; }
function personH(v) {
  const m = meta();
  const k = Math.min(1.4, Math.max(0.6, m.person_k ?? 1.0));
  return Math.max(0.012, k * (v - m.horizon_y));   // 用画里的路人标定的透视
}
// 可行走 = 严格限定在标注的地面/桥面多边形内（防止人物或小猫走上水面或障碍物）
const walkable = (u, v) => u >= 0.0 && u <= 1.0 && v > 0.0 && v < 0.995 && pip(Math.min(0.999, Math.max(0.001, u)), v, meta().walk_polygon);

// ---------- 视图 ----------
function updateViewSize() {
  const S = innerWidth / innerHeight, A = view.A;
  const bw = S > A ? 1 : S / A, bh = S > A ? A / S : 1;
  view.W = bw / view.zoom; view.H = bh / view.zoom;
}
function clampView() {
  const m = 0.012;
  view.cx = Math.min(1 - view.W / 2 - m, Math.max(view.W / 2 + m, view.cx));
  view.cy = Math.min(1 - view.H / 2 - m, Math.max(view.H / 2 + m, view.cy));
  if (view.W >= 1 - 2 * m) view.cx = 0.5;
  if (view.H >= 1 - 2 * m) view.cy = 0.5;
}
const toScreen = (u, v) => [(u - view.cx) / view.W + 0.5, (v - view.cy) / view.H + 0.5];

// ---------- 加载场景 ----------
async function loadScene(id, from) {
  const s = byId[id];
  const [artTex, dImg] = await Promise.all([
    loadTex(`art/${encodeURIComponent(id)}.jpg`),
    s.depth ? loadImg(`scenes/depth/${encodeURIComponent(id)}.png`).catch(() => null) : Promise.resolve(null),
  ]);
  if (art) art.dispose(); if (U.uDepth.value) U.uDepth.value.dispose();
  art = artTex; U.uArt.value = art;
  view.A = art.image.width / art.image.height;
  if (art.image) {
    const rc = document.createElement('canvas'); rc.width = 256; rc.height = Math.round(256 * art.image.height / art.image.width);
    const rx = rc.getContext('2d', { willReadFrequently: true }); rx.drawImage(art.image, 0, 0, rc.width, rc.height);
    artRGB = { w: rc.width, h: rc.height, data: rx.getImageData(0, 0, rc.width, rc.height).data };
  } else { artRGB = null; }
  if (dImg) {
    const c = document.createElement('canvas'); c.width = 384; c.height = Math.round(384 * dImg.height / dImg.width);
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(dImg, 0, 0, c.width, c.height);
    depthData = { w: c.width, h: c.height, data: x.getImageData(0, 0, c.width, c.height).data };
    const dt = new THREE.Texture(dImg); dt.flipY = false; dt.colorSpace = THREE.NoColorSpace; dt.needsUpdate = true;
    U.uDepth.value = dt; U.uHasDepth.value = 1;
  } else { depthData = null; U.uHasDepth.value = 0; }
  cur = s;
  const m = meta();
  U.uHorizon.value = m.horizon_y; U.uWater.value = m.water ? 1 : 0;
  // 入场位置
  // 传送门：按真实地图方向摆放（画面视为面朝北：东在右、西在左、北在远处、南在近处）
  portals = placePortals(s, m);
  let sp = m.spawn;
  const back = from && portals.find(p => p.id === from);
  if (back) {
    if (Math.abs(back.u - 0.5) < 0.12 && back.v < 0.84) {
      const nv = Math.min(0.95, back.v + 0.048);
      sp = walkable(back.u, nv) ? [back.u, nv] : m.spawn;
      P.face = 'front'; P.flip = 0;
    } else {
      const toC = back.u < 0.5 ? 1 : -1;
      const u = back.u + toC * 0.07;
      sp = walkable(u, back.v) ? [u, back.v] : [back.u, Math.min(0.99, back.v + 0.03)];
      P.face = 'side'; P.flip = toC > 0 ? 0 : 1;
    }
  }
  if (!walkable(sp[0], sp[1])) {   // 兜底：优先使用场景默认出生点，否则搜索多边形内可走点
    if (m.spawn && walkable(m.spawn[0], m.spawn[1])) sp = m.spawn;
    else outer: for (let v = 0.98; v > m.horizon_y; v -= 0.01) for (let k = 0; k < 40; k++) { const u = 0.5 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.012; if (walkable(u, v)) { sp = [u, v]; break outer; } }
  }
  P.u = sp[0]; P.v = sp[1]; P.vx = P.vy = 0; P.idleT = 0;
  hasMoved = false; userZoom = 1; panT = 0;
  view.zoom = 1.0; updateViewSize();
  view.cx = view.W < 0.98 ? P.u : 0.5; view.cy = 0.5; clampView();
  spawnCats();
  setupParticles();
  visited.add(id); localStorage.setItem('tj25_visited', JSON.stringify([...visited]));
  showSceneInfo();
  if (musicOn && wantTrack() !== curTrack) updateMusic();
  preloadLinks(s);
}

function preloadLinks(s) {
  if (!started || !s) return;
  (s.links || []).forEach((l, idx) => {
    if (!l.id) return;
    setTimeout(() => { if (cur === s) { const i = new Image(); i.src = `art/${encodeURIComponent(l.id)}.jpg`; } }, 800 + idx * 600);
  });
}

async function goTo(id, from) {
  if (transitioning || !byId[id]) return;
  transitioning = true;
  $('fade').style.opacity = 1;
  $('sceneTitle').classList.remove('show');
  await new Promise(r => setTimeout(r, 700));
  await loadScene(id, from);
  $('fade').style.opacity = 0;
  transitioning = false;
}

// ---------- 按真实视角与路面摆放传送门 ----------
const ARROWS = [['→', '东'], ['↘', '东南'], ['↓', '南'], ['↙', '西南'], ['←', '西'], ['↖', '西北'], ['↑', '北'], ['↗', '东北']];
const PORTAL_OVERRIDE = {
  '正门': {
    '国立柱': [0.50, 0.805, '↑'],       // 穿过正门门洞、进门后的空旷中轴大道上
    '设计创意学院': [0.25, 0.895, '←'],  // 校门左侧空旷铺装路面上（远离花坛与石柱）
    '经管学院': [0.78, 0.90, '→'],       // 校门右侧空旷铺装路面上（远离花坛与骑车人）
    '行政楼': [0.645, 0.885, '↗'],       // 校门右偏前空旷路面上（避开右侧骑车人与门柱）
  }
};
function roadPenalty(u, v) {
  if (!artRGB) return 0;
  const pts = [
    [u, v], [u - 0.024, v], [u + 0.024, v], [u, v - 0.014], [u, v + 0.014],
    [u - 0.018, v - 0.01], [u + 0.018, v - 0.01], [u - 0.018, v + 0.01], [u + 0.018, v + 0.01]
  ];
  let pen = 0, minLum = 255, maxLum = 0;
  for (const [pu, pv] of pts) {
    const x = Math.max(0, Math.min(artRGB.w - 1, Math.round(pu * (artRGB.w - 1))));
    const y = Math.max(0, Math.min(artRGB.h - 1, Math.round(pv * (artRGB.h - 1))));
    const i = (y * artRGB.w + x) * 4;
    const R = artRGB.data[i], G = artRGB.data[i + 1], B = artRGB.data[i + 2];
    const lum = 0.299 * R + 0.587 * G + 0.114 * B;
    const sat = Math.max(R, G, B) - Math.min(R, G, B);
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
    if (G > R + 6 && G > B + 6) pen += 3.6;   // 避开草坪与绿植灌木
    if (lum < 100) pen += 3.2;                // 避开深色花坛、树丛阴影
    if (sat > 48) pen += 2.2;                 // 避开鲜艳花坛、水面或车辆
  }
  return pen / pts.length + (maxLum - minLum > 75 ? 1.5 : 0);
}
function wallPenalty(u, v) {
  if (!depthData) return 0;
  const d0 = depthAt(u, v), dUp = depthAt(u, Math.max(0.01, v - 0.04)), dUp2 = depthAt(u, Math.max(0.01, v - 0.08));
  const dL = depthAt(u - 0.028, v), dR = depthAt(u + 0.028, v), dDn = depthAt(u, Math.min(0.99, v + 0.02));
  let p = 0;
  if (dUp > d0 - 0.008) p += 3.2;
  if (dUp2 > d0 - 0.012) p += 2.0;
  if (Math.abs(dL - d0) > 0.045 || Math.abs(dR - d0) > 0.045) p += 2.8;
  if (dDn < d0 - 0.02) p += 3.0;
  return p;
}
function npcPenalty(u, v, m) {
  let p = 0;
  for (const np of m.people || []) {
    const nh = Math.max(0.04, np.foot_y - np.head_top_y);
    const dNpc = Math.hypot((u - np.x) * view.A, (v - np.foot_y) * 2.2);
    if (dNpc < Math.max(0.085, nh * 1.15) || (Math.abs(u - np.x) < 0.032 && v >= np.head_top_y - 0.01 && v <= np.foot_y + 0.025)) p += 4.0;
  }
  return p;
}
function placePortals(s, m) {
  const fy = Math.max(m.horizon_y + 0.01, Math.min(0.95, m.far_y));
  const res = [];
  const ovMap = PORTAL_OVERRIDE[s.id];
  const yaw = (m.cam_yaw_deg ?? 0) * Math.PI / 180;
  const fx = Math.sin(yaw), fz = -Math.cos(yaw);
  const rxv = Math.cos(yaw), rzv = Math.sin(yaw);
  const links = [...(s.links || [])].sort((a, b) => Math.abs(b.dx * rxv + b.dz * rzv) - Math.abs(a.dx * rxv + a.dz * rzv));
  const perim = [[-0.032, 0], [0.032, 0], [0, -0.022], [0, 0.014], [-0.022, -0.012], [0.022, -0.012], [-0.022, 0.012], [0.022, 0.012]];
  for (const l of links) {
    const ov = ovMap && ovMap[l.id];
    const kCompass = ((Math.round(Math.atan2(l.dz, l.dx) / (Math.PI / 4)) % 8) + 8) % 8;
    if (ov) {
      res.push({ id: l.id, u: ov[0], v: ov[1], arrow: ov[2], dirName: '向' + ARROWS[kCompass][1], dist: Math.max(10, Math.round(l.dist / 10) * 10) });
      continue;
    }
    const sr = l.dx * rxv + l.dz * rzv;
    const sf = l.dx * fx + l.dz * fz;
    const kScreen = ((Math.round(Math.atan2(-sf, sr) / (Math.PI / 4)) % 8) + 8) % 8;
    const tu = 0.5 + 0.38 * sr;
    const tv = fy + 0.025 + (0.955 - fy - 0.025) * (0.5 - 0.5 * sf);
    let best = null, bd = Infinity;
    for (let u = 0.06; u <= 0.941; u += 0.01) for (let v = fy; v < 0.965; v += 0.008) {
      if (!pip(u, v, m.walk_polygon)) continue;
      let tooClose = false, portalSepPen = 0;
      for (const r of res) {
        const dr = Math.hypot((u - r.u) * view.A, (v - r.v) * 2.2);
        if (dr < 0.20) { tooClose = true; break; }
        if (dr < 0.32) portalSepPen += (0.32 - dr) * 18;
      }
      if (tooClose) continue;
      let marginPen = 0;
      for (const [du, dv] of perim) if (!pip(u + du, v + dv, m.walk_polygon)) marginPen += 0.9;
      let spawnPen = (m.spawn && Math.hypot((u - m.spawn[0]) * view.A, (v - m.spawn[1]) * 2.2) < 0.16) ? 0.6 : 0;
      const dd = Math.hypot((u - tu) * view.A, (v - tv) * 2.2) + roadPenalty(u, v) + wallPenalty(u, v) + npcPenalty(u, v, m) + marginPen + spawnPen + portalSepPen;
      if (dd < bd) { bd = dd; best = [u, v]; }
    }
    if (!best) {
      for (let u = 0.06; u <= 0.941; u += 0.02) for (let v = fy; v < 0.975; v += 0.015) {
        if (!walkable(u, v)) continue;
        let overlapPen = 0;
        for (const r of res) if (Math.hypot((u - r.u) * view.A, (v - r.v) * 2.2) < 0.14) overlapPen += 100;
        const dd = Math.hypot((u - tu) * view.A, (v - tv) * 2.2) + roadPenalty(u, v) * 1.5 + wallPenalty(u, v) + npcPenalty(u, v, m) + overlapPen;
        if (dd < bd) { bd = dd; best = [u, v]; }
      }
    }
    if (!best) best = [tu, 0.95];
    res.push({ id: l.id, u: best[0], v: best[1], arrow: ARROWS[kScreen][0], dirName: '向' + ARROWS[kCompass][1], dist: Math.max(10, Math.round(l.dist / 10) * 10) });
  }
  return res;
}

// ---------- 小地图（手绘地图局部 + 相邻地点）----------
const miniImg = new Image();
miniImg.onload = () => { if (cur) drawMini(); };
miniImg.onerror = () => { if (miniImg.src && !miniImg.src.endsWith('map_base.png')) miniImg.src = 'scenes/map_base.png'; };
function loadMapImg() {
  if (!miniImg.getAttribute('src')) miniImg.src = 'scenes/map_painted.jpg';
  if (!$('mapImg').getAttribute('src')) $('mapImg').src = 'scenes/map_painted.jpg';
}
function drawMini() {
  const c = $('mini'), x = c.getContext('2d'), W = c.width, R = 260;   // 半径 260 米
  x.clearRect(0, 0, W, W);
  x.save(); x.beginPath(); x.arc(W / 2, W / 2, W / 2 - 3, 0, 7); x.clip();
  const toPx = p => [((p[0] + 560) / 1120) * miniImg.width, ((p[1] + 560) / 1120) * miniImg.height];
  const [cx, cy] = toPx(cur.pos), span = R / 1120 * miniImg.width * 2;
  if (miniImg.complete && miniImg.width) x.drawImage(miniImg, cx - span / 2, cy - span / 2, span, span, 0, 0, W, W);
  const sc = W / (2 * R), maxR = W / 2 - 14;
  const P2 = p => {
    let dx = (p[0] - cur.pos[0]) * sc, dy = (p[1] - cur.pos[1]) * sc;
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx *= maxR / d; dy *= maxR / d; }
    return [W / 2 + dx, W / 2 + dy];
  };
  x.lineWidth = 2.5; x.setLineDash([5, 4]); x.strokeStyle = 'rgba(200,120,30,0.9)';
  for (const l of cur.links || []) { const [px, py] = P2(byId[l.id].pos); x.beginPath(); x.moveTo(W / 2, W / 2); x.lineTo(px, py); x.stroke(); }
  x.setLineDash([]);
  x.font = 'bold 12px "STKaiti","Kaiti SC",serif'; x.textAlign = 'center';
  const placed = [[W / 2 - 12, W / 2 - 12, W / 2 + 12, W / 2 + 12]];
  const pts = (cur.links || []).map(l => ({ name: byId[l.id].name, pt: P2(byId[l.id].pos) }));
  for (const { pt: [px, py] } of pts) {
    x.fillStyle = '#fffaf0'; x.strokeStyle = '#c0782a'; x.lineWidth = 2; x.beginPath(); x.arc(px, py, 5, 0, 7); x.fill(); x.stroke();
  }
  const cands = [[0, -10], [0, 17], [18, -10], [-18, -10], [0, -24], [0, 29]];
  for (const { name, pt: [px, py] } of pts) {
    const tw = x.measureText(name).width + 8, th = 15;
    let best = null;
    for (const [ox, oy] of cands) {
      const tx = Math.min(W - tw / 2 - 12, Math.max(tw / 2 + 12, px + ox));
      const ty = Math.min(W - 10, Math.max(28, py + oy));
      const box = [tx - tw / 2, ty - th + 3, tx + tw / 2, ty + 3];
      if (!placed.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) { best = { tx, ty, box }; break; }
    }
    if (!best) {
      const tx = Math.min(W - tw / 2 - 12, Math.max(tw / 2 + 12, px));
      const ty = Math.min(W - 10, Math.max(28, py - 10));
      best = { tx, ty, box: [tx - tw / 2, ty - th + 3, tx + tw / 2, ty + 3] };
    }
    placed.push(best.box);
    x.lineWidth = 3; x.strokeStyle = 'rgba(255,250,236,.95)'; x.strokeText(name, best.tx, best.ty);
    x.fillStyle = '#4b3424'; x.fillText(name, best.tx, best.ty);
  }
  x.fillStyle = '#d9363e'; x.strokeStyle = '#fff'; x.lineWidth = 2.5; x.beginPath(); x.arc(W / 2, W / 2, 7, 0, 7); x.fill(); x.stroke();
  x.restore();
  x.fillStyle = '#c0392b'; x.font = 'bold 13px sans-serif'; x.fillText('N', W / 2, 16);
}
miniImg.onload = () => { if (cur) drawMini(); };

// ---------- 场景信息 ----------
let cardTimer = 0, cardPinned = false;
function showSceneInfo() {
  const s = cur;
  $('sceneTitle').querySelector('.t').textContent = s.name;
  $('sceneTitle').querySelector('.e').textContent = s.en || '同济大学 · 四平路校区';
  $('sceneTitle').classList.add('show'); sceneT = 0;
  const card = $('card');
  card.querySelector('.cn').textContent = s.name;
  card.querySelector('.en').textContent = s.en;
  card.querySelector('p').textContent = s.desc;
  if (innerWidth < 700 && !cardPinned) card.classList.add('hidden');
  else card.classList.remove('hidden');
  cardTimer = 0;
  $('where').textContent = '同济大学 · ' + s.name;
  drawMini();
}
$('infoBtn').onclick = () => { document.activeElement?.blur?.(); cardPinned = !$('card').classList.contains('hidden') ? false : true; $('card').classList.toggle('hidden'); cardTimer = 0; };

// ---------- 猫 ----------
function makeCatMesh() {
  const mat = spriteMaterial(atlas);
  const me = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat); me.renderOrder = 3; scene.add(me);
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat.clone()); sh.renderOrder = 2; scene.add(sh);
  me.visible = sh.visible = false;
  return { me, sh };
}
let catPool = [];
function spawnCats() {
  cats.forEach(c => { c.me.visible = false; c.sh.visible = false; });
  cats = [];
  const m = meta();
  const n = (cur.id.includes('三好坞') || m.water || m.willow) ? 2 : (Math.random() < 0.55 ? 1 : 0);
  for (let i = 0; i < n; i++) {
    if (!catPool[i]) catPool[i] = makeCatMesh();
    const c = catPool[i];
    const poly = m.walk_polygon || [[0, 1], [0, 0.78], [1, 0.78], [1, 1]];
    let minU = 1, maxU = 0, minV = 1, maxV = 0;
    for (const [pu, pv] of poly) { if (pu < minU) minU = pu; if (pu > maxU) maxU = pu; if (pv < minV) minV = pv; if (pv > maxV) maxV = pv; }
    const catSafe = (cu, cv) => walkable(cu, cv) && walkable(cu - 0.012, cv) && walkable(cu + 0.012, cv) && walkable(cu, cv - 0.005) && walkable(cu, cv + 0.005);
    let u, v, tries = 0;
    do { u = minU + Math.random() * Math.max(0.01, maxU - minU); v = minV + Math.random() * Math.max(0.01, maxV - minV); tries++; } while ((!catSafe(u, v) || portals.some(p => Math.hypot((u - p.u) * view.A, (v - p.v) * 2.0) < 0.10)) && tries < 300);
    if (tries >= 300) continue;
    c.me.visible = c.sh.visible = true;
    cats.push(Object.assign(c, { u, v, state: 'sit', t: Math.random() * 4, dir: Math.random() < 0.5 ? -1 : 1, frame: 0, anim: 0, meow: 0 }));
  }
}

// ---------- 粒子（花瓣 / 绒毛 / 落叶 / 飞鸟）----------
const fx = $('fx'), fctx = fx.getContext('2d');
let parts = [], birds = [], ptype = 'fluff';
function setupParticles() {
  const m = meta();
  ptype = m.sakura || cur.id === '樱花大道' ? 'petal' : (Math.random() < 0.5 ? 'leaf' : 'fluff');
  const n = ptype === 'petal' ? 140 : 46;
  parts = Array.from({ length: n }, () => newPart(true));
  birds = [];
}
function newPart(init) {
  return { x: Math.random() * innerWidth, y: init ? Math.random() * innerHeight : -20, s: 0.6 + Math.random() * 0.9, r: Math.random() * 6, vr: (Math.random() - 0.5) * 2, ph: Math.random() * 10, sp: 0.6 + Math.random() * 0.8 };
}
function drawParticles(dt, t) {
  fx.width !== innerWidth && (fx.width = innerWidth); fx.height !== innerHeight && (fx.height = innerHeight);
  fctx.clearRect(0, 0, fx.width, fx.height);
  for (const p of parts) {
    if (ptype === 'petal') { p.x += (28 + Math.sin(t + p.ph) * 22) * p.sp * dt; p.y += (34 + Math.cos(t * 1.3 + p.ph) * 10) * p.sp * dt; }
    else if (ptype === 'leaf') { p.x += (18 + Math.sin(t * 0.7 + p.ph) * 30) * p.sp * dt; p.y += (22 + Math.sin(t * 1.1 + p.ph) * 12) * p.sp * dt; }
    else { p.x += (14 + Math.sin(t * 0.5 + p.ph) * 10) * p.sp * dt; p.y += Math.sin(t * 0.8 + p.ph) * 8 * dt - 3 * dt; }
    p.r += p.vr * dt;
    if (p.x > innerWidth + 30 || p.y > innerHeight + 30 || p.y < -40) Object.assign(p, newPart(false), { x: Math.random() * innerWidth * 0.8 - 40, y: ptype === 'fluff' ? Math.random() * innerHeight : -20 });
    fctx.save(); fctx.translate(p.x, p.y); fctx.rotate(p.r);
    if (ptype === 'petal') { fctx.fillStyle = 'rgba(250,200,215,0.9)'; fctx.beginPath(); fctx.ellipse(0, 0, 5 * p.s, 3 * p.s, 0, 0, 7); fctx.fill(); fctx.fillStyle = 'rgba(255,235,240,0.7)'; fctx.beginPath(); fctx.ellipse(-1, -0.5, 2 * p.s, 1.2 * p.s, 0, 0, 7); fctx.fill(); }
    else if (ptype === 'leaf') { fctx.fillStyle = `rgba(${120 + p.ph * 8 | 0},${170 + p.ph * 3 | 0},80,0.85)`; fctx.beginPath(); fctx.ellipse(0, 0, 6 * p.s, 2.6 * p.s, 0, 0, 7); fctx.fill(); }
    else { const g = fctx.createRadialGradient(0, 0, 0, 0, 0, 4 * p.s); g.addColorStop(0, 'rgba(255,255,248,0.95)'); g.addColorStop(1, 'rgba(255,255,248,0)'); fctx.fillStyle = g; fctx.beginPath(); fctx.arc(0, 0, 4 * p.s, 0, 7); fctx.fill(); }
    fctx.restore();
  }
  // 远处飞过的鸟
  if (Math.random() < dt * 0.06 && birds.length < 3) {
    const hy = toScreen(0.5, meta().horizon_y * 0.5)[1] * innerHeight;
    const k = 3 + Math.floor(Math.random() * 4);
    birds.push({ x: -40, y: Math.max(40, hy * (0.4 + Math.random() * 0.8)), v: 40 + Math.random() * 30, k, ph: Math.random() * 6 });
  }
  fctx.strokeStyle = 'rgba(60,55,60,0.7)'; fctx.lineWidth = 1.5;
  for (const b of birds) {
    b.x += b.v * dt;
    for (let i = 0; i < b.k; i++) {
      const bx = b.x - i * 16 - (i % 2) * 6, by = b.y + i * 7 * (i % 2 ? 1 : -0.6), f = Math.sin(t * 9 + b.ph + i) * 3;
      fctx.beginPath(); fctx.moveTo(bx - 6, by - f); fctx.quadraticCurveTo(bx - 2, by - 2, bx, by); fctx.quadraticCurveTo(bx + 2, by - 2, bx + 6, by - f); fctx.stroke();
    }
  }
  birds = birds.filter(b => b.x < innerWidth + 200);
}

// ---------- 输入 ----------
const keys = {};
addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (!started) return;
  if (e.code === 'KeyM') toggleMap();
  if (e.code === 'KeyI') $('infoBtn').click();
  if (e.code === 'KeyE' || e.code === 'Enter') { if (nearPortal) goTo(nearPortal.id, cur.id); }
  if (e.code === 'KeyG') debugWalk = !debugWalk;
  if (e.code === 'Escape') { $('map').classList.add('hidden'); }
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
addEventListener('wheel', e => { if (!started || !$('map').classList.contains('hidden')) return; userZoom = Math.min(1.6, Math.max(1.0, userZoom * (1 - Math.sign(e.deltaY) * 0.08))); }, { passive: true });
const joy = $('joy'), knob = $('knob'), joyV = { x: 0, y: 0 }; let joyId = null;
function joyMove(e) { const r = joy.getBoundingClientRect(); let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); const l = Math.hypot(dx, dy), mx = Math.max(28, r.width * 0.35); if (l > mx) { dx *= mx / l; dy *= mx / l; } knob.style.transform = `translate(${dx}px,${dy}px)`; joyV.x = dx / mx; joyV.y = dy / mx; }
joy.addEventListener('pointerdown', e => { joyId = e.pointerId; joy.setPointerCapture(e.pointerId); joyMove(e); });
joy.addEventListener('pointermove', e => { if (e.pointerId === joyId) joyMove(e); });
const joyEnd = () => { joyId = null; joyV.x = joyV.y = 0; knob.style.transform = ''; };
joy.addEventListener('pointerup', joyEnd); joy.addEventListener('pointercancel', joyEnd);
let panId = null, panX = 0, panY = 0;
renderer.domElement.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch' || !started || transitioning || !$('map').classList.contains('hidden')) return;
  panId = e.pointerId; panX = e.clientX; panY = e.clientY;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointermove', e => {
  if (e.pointerId !== panId) return;
  const dx = e.clientX - panX, dy = e.clientY - panY; panX = e.clientX; panY = e.clientY;
  if (view.W < 0.98) { view.cx -= dx / innerWidth * view.W; panT = 3.5; }
  if (view.H < 0.98) { view.cy -= dy / innerHeight * view.H; panT = 3.5; }
  clampView();
});
const panEnd = e => { if (e.pointerId === panId) panId = null; };
renderer.domElement.addEventListener('pointerup', panEnd); renderer.domElement.addEventListener('pointercancel', panEnd);

// ---------- 地图 ----------
const MAPB = 560;
function buildMap() {
  const svg = $('mapLinks'), pins = $('mapPins');
  svg.innerHTML = ''; pins.innerHTML = '';
  const linked = new Set((cur?.links || []).map(l => l.id));
  const seen = new Set(), normal = [], active = [];
  for (const s of SCENES) {
    for (const l of s.links || []) {
      const key = s.id < l.id ? `${s.id}|${l.id}` : `${l.id}|${s.id}`;
      if (seen.has(key) || !byId[l.id]) continue;
      seen.add(key);
      const isCur = cur && (s.id === cur.id || l.id === cur.id);
      (isCur ? active : normal).push([s.pos, byId[l.id].pos, isCur]);
    }
  }
  for (const [p1, p2, isCur] of [...normal, ...active]) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', p1[0] + MAPB); line.setAttribute('y1', p1[1] + MAPB);
    line.setAttribute('x2', p2[0] + MAPB); line.setAttribute('y2', p2[1] + MAPB);
    line.setAttribute('stroke', isCur ? 'rgba(217,112,30,0.92)' : 'rgba(120,80,40,0.32)');
    line.setAttribute('stroke-width', isCur ? '5' : '3');
    line.setAttribute('stroke-dasharray', isCur ? '12 7' : '10 8');
    svg.appendChild(line);
  }
  for (const s of SCENES) {
    const d = document.createElement('div');
    d.className = 'pin' + (visited.has(s.id) ? ' visited' : '') + (s === cur ? ' here' : '') + (linked.has(s.id) ? ' linked' : '') + (MAJOR.has(s.id) ? ' major' : '');
    d.style.left = ((s.pos[0] + MAPB) / (2 * MAPB) * 100) + '%';
    d.style.top = ((s.pos[1] + MAPB) / (2 * MAPB) * 100) + '%';
    d.innerHTML = `<i></i><b>${s.name}</b>`;
    d.onclick = () => { $('map').classList.add('hidden'); if (s !== cur) goTo(s.id); };
    pins.appendChild(d);
  }
  $('mapCount').textContent = `已走过 ${SCENES.filter(s => visited.has(s.id)).length} / ${SCENES.length} 处`;
}
function toggleMap() { document.activeElement?.blur?.(); if ($('map').classList.contains('hidden')) { loadMapImg(); buildMap(); $('map').classList.remove('hidden'); } else $('map').classList.add('hidden'); }
$('mapBtn').onclick = toggleMap; $('mapClose').onclick = toggleMap; $('mini').onclick = toggleMap;
$('map').addEventListener('click', e => { if (e.target === $('map')) toggleMap(); });
$('mapImg').onerror = () => { $('mapImg').src = 'scenes/map_base.png'; };

// ---------- 音乐：AI 作曲（Lyria）的治愈系器乐，校园 / 园林两首按场景交叉淡入 ----------
const TRACKS = { theme: new Audio('audio/theme.mp3?v=2'), garden: new Audio('audio/garden.mp3?v=2') };
for (const [k, a] of Object.entries(TRACKS)) {
  a.loop = true; a.volume = 0; a.preload = 'none';
  a.addEventListener('ended', () => {
    if (musicOn && wantTrack() === k) { a.currentTime = 0; a.play().catch(() => {}); }
  });
}
const GARDEN = new Set(['三好坞', '隐秀桥', '枕流', '三好坞餐厅', '水杉林']);
let musicOn = false, curTrack = null;
function wantTrack() { return cur && (GARDEN.has(cur.id) || (cur.meta && cur.meta.water)) ? 'garden' : 'theme'; }
function fadeTo(a, v, ms = 1800, k = null) {
  const v0 = a.volume, t0 = performance.now();
  clearInterval(a._fade);
  a._fade = setInterval(() => {
    const p = Math.min(1, (performance.now() - t0) / ms);
    a.volume = v0 + (v - v0) * p;
    if (p >= 1) {
      clearInterval(a._fade);
      if (v === 0 && (!musicOn || wantTrack() !== k)) a.pause();
    }
  }, 50);
}
function updateMusic() {
  const w = musicOn ? wantTrack() : null;
  for (const [k, a] of Object.entries(TRACKS)) {
    if (k === w) {
      if (a.ended) a.currentTime = 0;
      if (a.paused) a.play().catch(() => {});
      fadeTo(a, 0.55, 1800, k);
    } else if (!a.paused || a.volume > 0) fadeTo(a, 0, 1800, k);
  }
  curTrack = w;
}
function setMusic(on) { musicOn = on; $('musicBtn').classList.toggle('off', !on); updateMusic(); }
$('musicBtn').onclick = () => { document.activeElement?.blur?.(); setMusic(!musicOn); };

// ---------- 主循环 ----------
let debugWalk = false;
const clock = new THREE.Clock();
const dbg = document.createElement('canvas'); dbg.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:3'; document.body.appendChild(dbg);

function placeSprite(mesh, shadow, u, v, h, aspect, myDepth) {
  // 与背景相同的视差偏移（shader 采样 uv + (d - 0.35)*uPar，所以地面 (u,v) 显示在 uv = (u,v) - (d - 0.35)*uPar）
  const pu = u - (myDepth - 0.35) * U.uPar.value.x, pv = v - (myDepth - 0.35) * U.uPar.value.y;
  const [sx, sy] = toScreen(pu, pv);
  const hs = h / view.H, ws = hs * aspect * innerHeight / innerWidth;
  mesh.position.set(sx, sy - hs / 2, 1); mesh.scale.set(ws, -hs, 1);
  if (shadow) { shadow.position.set(sx, sy - hs * 0.01, 0.5); shadow.scale.set(ws * 0.95, hs * 0.09, 1); }
  mesh.material.uniforms.uMyDepth.value = myDepth;
}

function update(dt, t) {
  U.uTime.value = t;
  if (!cur) return;
  const m = meta();
  // ---- 移动 ----
  let ix = 0, iy = 0;
  if (started && !transitioning && $('map').classList.contains('hidden')) {
    if (keys.KeyA || keys.ArrowLeft) ix -= 1;
    if (keys.KeyD || keys.ArrowRight) ix += 1;
    if (keys.KeyW || keys.ArrowUp) iy -= 1;
    if (keys.KeyS || keys.ArrowDown) iy += 1;
    ix += joyV.x; iy += joyV.y;
    if (ix !== 0 || iy !== 0) { hasMoved = true; panT = 0; }
  }
  const il = Math.hypot(ix, iy); if (il > 1) { ix /= il; iy /= il; }
  const h = personH(P.v) * 1.0;
  const run = keys.ShiftLeft || keys.ShiftRight;
  const spd = h * (run ? 2.6 : 1.45);
  const tvx = ix * spd / view.A, tvy = iy * spd * 0.55;
  const k = 1 - Math.exp(-dt * 12);
  P.vx += (tvx - P.vx) * k; P.vy += (tvy - P.vy) * k;
  const nu = P.u + P.vx * dt, nv = P.v + P.vy * dt;
  if (walkable(nu, nv)) { P.u = nu; P.v = nv; }
  else if (walkable(nu, P.v)) { P.u = nu; P.vy = 0; }
  else if (walkable(P.u, nv)) { P.v = nv; P.vx = 0; }
  else { P.vx *= 0.5; P.vy *= 0.5; }
  // ---- 出口 ----
  if (!transitioning && started) { /* 只通过传送门或地图切换 */ }
  // ---- 传送门靠近检测（选最近的一个）----
  nearPortal = null;
  let bestNearD = Infinity;
  for (const p of portals) {
    const ph = personH(p.v);
    const dn = Math.hypot((P.u - p.u) * view.A, (P.v - p.v) * 1.6);
    if (dn < ph * 0.9 && dn < bestNearD) { bestNearD = dn; nearPortal = p; }
  }
  const go = $('goBtn');
  if (nearPortal && started && !transitioning) { go.querySelector('b').textContent = byId[nearPortal.id].name; go.classList.remove('hidden'); }
  else go.classList.add('hidden');
  // ---- 角色动画 ----
  const sp = Math.hypot(P.vx * view.A, P.vy) / Math.max(h, 1e-3);
  if (sp > 0.25) {
    if (Math.abs(P.vx * view.A) > Math.abs(P.vy) * 1.1) { P.face = 'side'; P.flip = P.vx < 0 ? 1 : 0; }
    else { P.face = P.vy < 0 ? 'back' : 'front'; P.flip = 0; }
    P.anim += dt * (run ? 11 : 7.5); P.idleT = 0;
  } else { P.idleT += dt; }
  let row, frame;
  if (sp > 0.25) { row = atlas.info[P.face]; frame = Math.floor(P.anim) % row.frames; }
  else if (P.face === 'front' || P.idleT > 25) {
    // 面朝镜头时才播待机小动作；侧身/背对时保持朝向，站久了才慢慢转过来
    row = atlas.info.idle;
    const cyc = P.idleT % 7;
    frame = cyc > 6.7 ? 3 : (cyc > 3.2 && cyc < 4.6 ? 2 : (Math.floor(P.idleT * 1.2) % 2));
    if (P.idleT > 25) P.flip = 0;
  } else {
    row = atlas.info[P.face]; frame = row.stand;   // 保持移动方向的站姿
  }
  const gm = girl.material.uniforms;
  gm.uFrame.value.set(frame * 0.25, row.row / atlas.rows, 0.25, 1 / atlas.rows);
  gm.uFlip.value = P.flip;
  const bob = sp > 0.25 ? Math.abs(Math.sin(P.anim * Math.PI)) * h * 0.012 : 0;
  const myD = depthAt(P.u, P.v);
  placeSprite(girl, girlShadow, P.u, P.v - bob, h, CELL_W / CELL_H, myD);
  // ---- 相机：全景优先，竖屏支持横向跟随人物与手势滑动，关闭深度视差以免头晕 ----
  const zt = desiredZoom(h);
  view.zoom += (zt - view.zoom) * Math.min(1, dt * 0.9);
  updateViewSize();
  if (panT > 0) panT = Math.max(0, panT - dt);
  if (panT <= 0) {
    const followX = view.W < 0.98, followY = view.H < 0.98;
    const tcx = followX ? P.u : 0.5;
    const tcy = followY ? (P.v - h * 0.55) : 0.5;
    const deadX = followX ? 0.03 : 0.05;
    if (Math.abs(tcx - view.cx) > deadX) view.cx += (tcx - view.cx) * Math.min(1, dt * (followX ? 3.2 : 1.6));
    if (Math.abs(tcy - view.cy) > 0.035) view.cy += (tcy - view.cy) * Math.min(1, dt * 1.6);
  }
  clampView();
  U.uView.value.set(view.cx, view.cy, view.W, view.H);
  U.uPar.value.set(0, 0);
  // ---- 猫 ----
  for (const c of cats) {
    c.t -= dt;
    const dP = Math.hypot((c.u - P.u) * view.A, c.v - P.v);
    if (c.t < 0) {
      c.state = c.state === 'walk' ? (Math.random() < 0.5 ? 'sit' : 'lick') : 'walk';
      c.t = 2 + Math.random() * 5; c.dir = Math.random() < 0.5 ? -1 : 1;
    }
    if (dP < h * 1.3) { c.state = 'sit'; c.meow = Math.min(1, c.meow + dt * 3); c.dir = P.u < c.u ? -1 : 1; } else c.meow = Math.max(0, c.meow - dt * 2);
    const ch = personH(c.v) * 0.27;
    if (c.state === 'walk') {
      const nu2 = c.u + c.dir * ch * 0.9 * dt / view.A;
      if (walkable(nu2, c.v) && walkable(nu2 + c.dir * 0.014, c.v) && nu2 > 0.04 && nu2 < 0.96) c.u = nu2; else { c.dir *= -1; }
      c.anim += dt * 5;
    }
    const fr = c.state === 'walk' ? 2 + (Math.floor(c.anim) % 2) : (c.state === 'lick' ? (Math.floor(t * 1.5) % 2 ? 1 : 0) : 0);
    const cm = c.me.material.uniforms;
    cm.uFrame.value.set(fr * 0.25, atlas.info.cat.row / atlas.rows, 0.25, 1 / atlas.rows);
    cm.uFlip.value = c.dir < 0 ? 1 : 0;
    placeSprite(c.me, c.sh, c.u, c.v, ch * 1.55, CELL_W / CELL_H, depthAt(c.u, c.v));
    c.me.renderOrder = c.v > P.v ? 5 : 3;
  }
  // ---- 信息卡自动收起 ----
  sceneT += dt; cardTimer += dt;
  if (sceneT > 3.5) $('sceneTitle').classList.remove('show');
  if (cardTimer > 12 && !cardPinned) $('card').classList.add('hidden');
  // ---- 调试：可行走区域 ----
  if (debugWalk) {
    dbg.width = innerWidth; dbg.height = innerHeight; const x = dbg.getContext('2d');
    x.strokeStyle = '#ff0'; x.lineWidth = 2; x.beginPath();
    m.walk_polygon.forEach(([u, v], i) => { const [sx, sy] = toScreen(u, v); i ? x.lineTo(sx * innerWidth, sy * innerHeight) : x.moveTo(sx * innerWidth, sy * innerHeight); });
    x.closePath(); x.stroke();
  } else if (dbg.width) { dbg.width = 0; }
}

function frameLoop() {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  update(dt, t);
  renderer.render(scene, cam);
  if (cur) { drawParticles(dt, t); drawPortals(t); }
  drawMeow();
  requestAnimationFrame(frameLoop);
}
// ---------- 传送门：地面光环 + 光柱 + 上升的光点 + 路牌 ----------
const portalEls = [];
function portalEl(i) {
  if (!portalEls[i]) {
    const el = document.createElement('div'); el.className = 'portal hidden';
    el.innerHTML = '<span></span><b></b><em></em>';
    el.onclick = () => { document.activeElement?.blur?.(); const p = portals[i]; if (p && started) goTo(p.id, cur.id); };
    document.body.appendChild(el); portalEls[i] = el;
  }
  return portalEls[i];
}
$('goBtn').onclick = () => { document.activeElement?.blur?.(); if (nearPortal) goTo(nearPortal.id, cur.id); };
function drawPortals(t) {
  const placed = [];
  portals.forEach((p, i) => {
    const d = depthAt(p.u, p.v);
    const [sx, sy] = toScreen(p.u - (d - 0.35) * U.uPar.value.x, p.v - (d - 0.35) * U.uPar.value.y);
    const X = sx * innerWidth, Y = sy * innerHeight, ph = personH(p.v) / view.H * innerHeight;
    const near = nearPortal === p, pulse = 0.75 + 0.25 * Math.sin(t * 2.4 + i);
    fctx.save();
    // 光柱
    const colH = ph * 1.5, colW = ph * 0.55;
    const g1 = fctx.createLinearGradient(0, Y - colH, 0, Y);
    g1.addColorStop(0, 'rgba(255,245,210,0)'); g1.addColorStop(1, `rgba(255,236,180,${0.38 * pulse + (near ? 0.15 : 0)})`);
    fctx.fillStyle = g1; fctx.beginPath(); fctx.ellipse(X, Y - colH / 2, colW / 2, colH / 2, 0, 0, 7); fctx.fill();
    // 地面光环
    fctx.globalCompositeOperation = 'lighter';
    const rx = ph * 0.5, ry = ph * 0.13;
    const g2 = fctx.createRadialGradient(X, Y, 0, X, Y, rx);
    g2.addColorStop(0, `rgba(255,240,190,${0.55 * pulse})`); g2.addColorStop(0.65, `rgba(255,210,120,${0.35 * pulse})`); g2.addColorStop(1, 'rgba(255,200,100,0)');
    fctx.fillStyle = g2; fctx.beginPath(); fctx.ellipse(X, Y, rx, ry, 0, 0, 7); fctx.fill();
    fctx.strokeStyle = `rgba(255,250,225,${0.7 * pulse})`; fctx.lineWidth = Math.max(1, ph * 0.012);
    fctx.beginPath(); fctx.ellipse(X, Y, rx * 0.72, ry * 0.72, 0, 0, 7); fctx.stroke();
    // 上升的光点
    for (let k = 0; k < 14; k++) {
      const ph2 = (t * 0.35 + k / 14) % 1, a = k * 2.399;
      const px = X + Math.cos(a + t * 0.5) * rx * 0.6 * (1 - ph2 * 0.4), py = Y - ph2 * colH * 0.9 + Math.sin(a) * ry * 0.5;
      fctx.fillStyle = `rgba(255,250,220,${(1 - ph2) * 0.9})`; fctx.beginPath(); fctx.arc(px, py, Math.max(1.2, ph * 0.012) * (1.4 - ph2), 0, 7); fctx.fill();
    }
    fctx.restore();
    // 路牌（限位在屏幕内并避开重叠）
    const el = portalEl(i);
    const dirTxt = `${p.dirName} · 约 ${p.dist} 米`, nameTxt = byId[p.id].name;
    if (el._s !== p.arrow) { el._s = p.arrow; el.querySelector('span').textContent = p.arrow; }
    if (el._n !== nameTxt) { el._n = nameTxt; el.querySelector('b').textContent = nameTxt; }
    if (el._e !== dirTxt) { el._e = dirTxt; el.querySelector('em').textContent = dirTxt; }
    const offscreen = X < 0 || X > innerWidth || Y < 0 || Y > innerHeight;
    const narrow = innerWidth < 700, boxW = narrow ? Math.min(145, innerWidth * 0.42) : 220, boxH = narrow ? 34 : 42, botM = narrow ? 132 : 72;
    const hw = Math.max(narrow ? 68 : 96, (el.offsetWidth || boxW) / 2 + 8);
    const lx = Math.min(innerWidth - hw, Math.max(hw, X));
    let ly = Math.min(innerHeight - botM, Math.max(84, Y - colH - 10));
    for (let tries = 0; tries < 6; tries++) {
      if (!placed.some(([px, py]) => Math.abs(lx - px) < boxW && Math.abs(ly - py) < boxH)) break;
      ly = ly > (84 + boxH) ? ly - boxH : ly + boxH;
      ly = Math.min(innerHeight - botM, Math.max(84, ly));
    }
    placed.push([lx, ly]);
    el.style.transform = `translate(${lx}px, ${ly}px) translate(-50%, -100%)`;
    el.classList.toggle('near', near);
    el.classList.toggle('offscreen', offscreen);
    el.classList.toggle('hidden', !started || transitioning);
  });
  for (let i = portals.length; i < portalEls.length; i++) portalEls[i].classList.add('hidden');
}
function drawMeow() {
  for (const c of cats) if (c.meow > 0.05) {
    const ch = personH(c.v) * 0.27 * 1.55;
    const [sx, sy] = toScreen(c.u, c.v - ch * 1.25);
    fctx.globalAlpha = c.meow; fctx.font = 'bold 18px "STKaiti","Kaiti SC",serif'; fctx.fillStyle = 'rgba(255,250,236,0.9)';
    const X = sx * innerWidth, Y = sy * innerHeight;
    fctx.beginPath(); fctx.roundRect(X - 26, Y - 18, 52, 26, 12); fctx.fill();
    fctx.fillStyle = '#5a3e2b'; fctx.textAlign = 'center'; fctx.fillText('喵~', X, Y + 1); fctx.globalAlpha = 1;
  }
}

const onResize = () => { renderer.setSize(innerWidth, innerHeight); U.uRes.value.set(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio()); if (cur) { updateViewSize(); clampView(); } };
addEventListener('resize', onResize);
addEventListener('orientationchange', () => setTimeout(onResize, 120));
U.uRes.value.set(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio());

// ---------- 启动 ----------
$('start').disabled = true;
atlas = await buildAtlas();
girl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), spriteMaterial(atlas)); girl.renderOrder = 4; scene.add(girl);
girlShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat); girlShadow.renderOrder = 2; scene.add(girlShadow);
await loadScene(SCENES[0].id);
$('fade').style.opacity = 0;
$('sceneTitle').classList.remove('show'); $('card').classList.add('hidden');
$('loading').textContent = '';
$('start').disabled = false;
$('start').onclick = () => {
  document.activeElement?.blur?.();
  started = true; $('title').classList.add('hidden');
  ['topbar', 'where', 'mini'].forEach(i => $(i).classList.remove('hidden'));
  loadMapImg(); showSceneInfo(); setMusic(true); preloadLinks(cur);
};
requestAnimationFrame(frameLoop);
window.__g = { P, view, goTo, SCENES, TRACKS, get cur() { return cur; }, get portals() { return portals; }, get nearPortal() { return nearPortal; }, get atlas() { return atlas; }, get cats() { return cats; }, walkable, keys };
