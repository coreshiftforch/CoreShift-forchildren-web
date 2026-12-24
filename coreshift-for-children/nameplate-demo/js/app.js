/* ══════════════════════════════════════════════════════════════
   なまえプレート ― アプリ本体

   ながれ：①どだい ②なまえ ③フォント ④おおきさ ⑤うごかす ⑥たかさ ⑦いろ ⑧あな → できあがり
   ・1 unit = 1 mm（ただし「前スケール」。最後に MODEL_SCALE をかけて実寸にする）
   ・画面の状態は ぜんぶ state に入っている
   ・土台の形は shapes.js、3MF の書き出しは export3mf.js、
     URL・色・最大サイズは config.js
   ══════════════════════════════════════════════════════════════ */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SHAPES, HOLE_ROUT, HOLE_RIN, makeBaseShapes, donutShape, bboxOf, solidTesterOf, shapeIconSVG } from './shapes.js';
import { build3MF, bytesToBase64 } from './export3mf.js';

const CFG = window.NAMEPLATE_CONFIG;
const IS_EVENT = !!window.IS_EVENT_MODE;
const FILAMENTS = CFG.FILAMENTS;
const $ = id => document.getElementById(id);

// ── 定数 ─────────────────────────────────────────────────────────
const MAX_CHARS = 12;
const CHAR_MIN = 10;        // 文字の大きさの最小（前スケール mm）
const CHAR_MAX = 56;
const CHAR_DEFAULT = 26;
const BASE_D = 3;           // 土台の厚さ
const CURVE_SEGS = 16;
// 平面(X/Y)と 厚み(Z)で 倍率がちがう
const MODEL_SCALE_XY = 0.325;
const MODEL_SCALE_Z  = 0.5;
// 土台のふちの面取り（角を丸めて 危なくないように）
const BASE_BEVEL_T = 0.7;
const BASE_BEVEL_S = 0.9;

// ── 印刷で消えない線の太さ ──────────────────────────────────────
// 0.4mmノズルは これより細い線を出さない＝文字の一部（とくに明朝の横線）が消える。
// 対策：①足りないぶん輪郭を太らせる ②書体ごとに 大きさの下限を上げる
const MIN_STROKE_MM    = 0.45;   // 実寸mm: 残したい いちばん細い線
const MAX_DILATE_RATIO = 0.03;   // em比: 自動で太らせる上限（片側）。これ以上は字が つぶれる
const MAX_BOLD_RATIO   = 0.022;  // em比: 本人が太くするときの上限（片側）。
                                 // ★大きくしすぎないこと。0.075 だと「あ」の穴が ぜんぶ埋まった

const DEPTH_LEVELS = [
  { depth: 1, name: 'ひくい' },
  { depth: 3, name: 'ふつう' },
  { depth: 5, name: 'たかい' },
];

// stroke = その書体の「いちばん細い線」の太さ（em比・実測値）
const FONTS = [
  { id: 'gothic', name: 'ゴシック',   file: './fonts/gothic.ttf', css: 'f-gothic', stroke: 0.053 },
  { id: 'mincho', name: 'みんちょう', file: './fonts/mincho.ttf', css: 'f-mincho', stroke: 0.025 },
  { id: 'maru',   name: 'まる',       file: './fonts/maru.ttf',   css: 'f-maru',   stroke: 0.083 },
  { id: 'pop',    name: 'ふとポップ', file: './fonts/pop.ttf',    css: 'f-pop',    stroke: 0.082 },
  { id: 'robo',   name: 'ドット',     file: './fonts/robo.ttf',   css: 'f-robo',   stroke: 0.072 },
];
const fontDef = id => FONTS.find(f => f.id === id) || FONTS[0];

const STEP_CAPS = ['どだい', 'なまえ', 'フォント', 'おおきさ', 'うごかす', 'たかさ', 'いろ', 'あな'];
const STEP_NAME = 1, STEP_MOVE = 4, STEP_DEPTH = 5, STEP_COLOR = 6, STEP_HOLE = 7;
const LAST_STEP = STEP_CAPS.length - 1;
const DONE_PAGE = STEP_CAPS.length;        // できあがりの画面（ステップの丸には出ない）
const isCharStep = () => state.step === STEP_MOVE || state.step === STEP_DEPTH;

// ── 状態 ─────────────────────────────────────────────────────────
const state = {
  step: 0,
  shape: 'roundrect',
  baseSX: 1, baseSY: 1,          // 土台の よこ・たて倍率
  hole: 'top',                   // 'none' | 'top' | 'left' | 'right'
  fontId: 'gothic',
  charBold: 0,                   // 線をどれだけ太くするか（0〜1）
  charSize: CHAR_DEFAULT,        // 実際に使う大きさ（土台に収まるよう 自動で抑える）
  charSizeWanted: CHAR_DEFAULT,  // 本人が選んだ大きさ。土台が広がれば ここまで戻す
  sizeTouched: false,            // 本人が つまみで 大きさを選んだか
  chars: [],                     // { char, depth, x, y, rot, moved }
  active: 0,                     // いま さわっている文字の番号
  colorMode: '2',                // '1' | '2'
  baseColor: FILAMENTS[2].hex,
  textColor: FILAMENTS[1].hex,
};
const DEFAULTS = JSON.stringify(state);   // 「つぎの人」で もどす値
let done = false;                // できあがりの画面を出しているか

const fontCache = {};            // id -> opentype の font
let font = null;                 // いまの書体

// ── 画面の部品 ───────────────────────────────────────────────────
const canvas      = $('canvas');
const stepsEl     = $('steps');
const panel       = $('panel');
const btnBack     = $('btnBack');
const btnNext     = $('btnNext');
const shapeGrid   = $('shapeGrid');
const sliderBaseW = $('sliderBaseW');
const sliderBaseH = $('sliderBaseH');
const charsInput  = $('charsInput');
const sliderSize  = $('sliderSize');
const sizeVal     = $('sizeVal');
const sliderBold  = $('sliderBold');
const sliderX     = $('sliderX');
const sliderY     = $('sliderY');
const sliderRot   = $('sliderRot');
const depthOpts   = $('depthOpts');
const holeOpts    = $('holeOpts');
const btnComplete = $('btnComplete');
const floatWarn   = $('floatWarn');
const celEl       = $('celebrate');

// ══════════════════════════════════════════════════════════════════
//  3Dの窓
// ══════════════════════════════════════════════════════════════════
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch (e) {
  $('no3d').hidden = false;
  throw e;   // 3Dなしでは作れないので ここで止める
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x0a0f1e);

const scene  = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 3000);
camera.position.set(0, -55, 65);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.rotateSpeed = 0.4;      // 子どもの指だと 1.0 は敏感すぎる
controls.target.set(0, 0, 3);
controls.update();

scene.add(new THREE.AmbientLight(0xffffff, 0.6));
const sun = new THREE.DirectionalLight(0xffffff, 0.9);
sun.position.set(60, 90, 180);
scene.add(sun);
const fill = new THREE.DirectionalLight(0x88aaff, 0.25);
fill.position.set(-80, -60, 50);
scene.add(fill);
const heroLight = new THREE.PointLight(0xfff2cc, 0, 300);   // 完成のときだけ光らせる
heroLight.position.set(0, -13, 55);
scene.add(heroLight);

const grid = new THREE.GridHelper(400, 40, 0x1e293b, 0x1e293b);
grid.rotation.x = Math.PI / 2;
grid.position.z = -0.5;
scene.add(grid);

const modelGroup = new THREE.Group();
modelGroup.scale.set(MODEL_SCALE_XY, MODEL_SCALE_XY, MODEL_SCALE_Z);
scene.add(modelGroup);

// カメラの向き：ななめ／真上（置きやすい）／横（高さが分かる）／完成の寄り
const VIEW_PERSPECTIVE = { pos: new THREE.Vector3(0, -55, 65), tgt: new THREE.Vector3(0, 0, 3) };
const VIEW_TOP         = { pos: new THREE.Vector3(0, -1, 86),  tgt: new THREE.Vector3(0, 0, 0) };
const VIEW_SIDE        = { pos: new THREE.Vector3(0, -68, 26), tgt: new THREE.Vector3(0, 0, 3) };
let camView = VIEW_PERSPECTIVE;   // いま めざしている向き
let camTween = null;
let completeAnim = null;

function viewForStep(step) {
  if (step <= 2 || step === STEP_COLOR) return VIEW_PERSPECTIVE;
  if (step === STEP_DEPTH) return VIEW_SIDE;
  return VIEW_TOP;
}
// 完成のときの寄り。プレートぜんたい（リングこみ）が 窓に入るところまで寄る。
// ★リングが左右に付くと まんなかが ずれるので、外形のまんなかを見る。
//   窓が細長い（スマホ）ときは、よこ幅が入るぶんだけ 引く。
function heroView() {
  const cx = (baseBox.minX + baseBox.maxX) / 2 * MODEL_SCALE_XY;
  const cy = (baseBox.minY + baseBox.maxY) / 2 * MODEL_SCALE_XY;
  const halfW = baseFootprint.w * MODEL_SCALE_XY / 2, halfH = baseFootprint.h * MODEL_SCALE_XY / 2;
  const tanV = Math.tan(camera.fov * Math.PI / 360);
  const dist = Math.max(halfW * 1.2 / (tanV * camera.aspect), halfH * 1.5 / tanV);
  const tgt = new THREE.Vector3(cx, cy, 3);
  const dir = new THREE.Vector3(0, -31, 36).normalize();
  return { pos: tgt.clone().addScaledVector(dir, dist), tgt };
}
function moveCameraTo(view, dur = 700) {
  camView = view;
  camTween = {
    fromPos: camera.position.clone(), toPos: view.pos.clone(),
    fromTgt: controls.target.clone(), toTgt: view.tgt.clone(),
    start: performance.now(), dur,
  };
  controls.enabled = false;   // 動いているあいだは 指の操作を止める
}
const easeInOut = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

function onResize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h || 1;
  camera.updateProjectionMatrix();
}
new ResizeObserver(onResize).observe(canvas);
onResize();

(function loop() {
  requestAnimationFrame(loop);
  const now = performance.now();
  if (camTween) {
    const t = Math.min(1, (now - camTween.start) / camTween.dur);
    const e = easeInOut(t);
    camera.position.lerpVectors(camTween.fromPos, camTween.toPos, e);
    controls.target.lerpVectors(camTween.fromTgt, camTween.toTgt, e);
    if (t >= 1) { camTween = null; controls.enabled = true; }
  }
  if (completeAnim) {
    // 完成：1回転しながら ぷるんと大きくなって 光る
    const t = Math.min(1, (now - completeAnim.start) / completeAnim.dur);
    const s = 1 + Math.sin(t * Math.PI) * 0.16;
    modelGroup.rotation.z = easeInOut(t) * Math.PI * 2;
    modelGroup.scale.set(MODEL_SCALE_XY * s, MODEL_SCALE_XY * s, MODEL_SCALE_Z * s);
    heroLight.intensity = Math.sin(t * Math.PI) * 3.2 + t * 0.9;
    if (t >= 1) {
      modelGroup.rotation.z = 0;
      modelGroup.scale.set(MODEL_SCALE_XY, MODEL_SCALE_XY, MODEL_SCALE_Z);
      heroLight.intensity = 1.3;
      const cb = completeAnim.onDone;
      completeAnim = null;
      cb();
    }
  }
  controls.update();
  renderer.render(scene, camera);
})();

// ══════════════════════════════════════════════════════════════════
//  土台
// ══════════════════════════════════════════════════════════════════
let baseMesh = null;
let baseTopZ = BASE_D;                // 土台の上面（文字を乗せる高さ）
let baseFit = 1;                      // 最大サイズに収めるための自動縮小の倍率
let baseFootprint = { w: 0, h: 0 };   // できあがりの大きさ（リングこみ・前スケール）
let baseBox = { minX: -40, maxX: 40, minY: -20, maxY: 20 };   // 文字を動かせる範囲
let baseSolid = () => true;           // (x,y) に土台があるか
let safeHalf = { x: 40, y: 20 };      // 文字を横一列に並べられる範囲

// リングを付ける向き（星だけは 左右を へこみの方向にする）
function holeDir() {
  if (state.shape === 'star' && state.hole !== 'top') {
    const a = (state.hole === 'right' ? 342 : 198) * Math.PI / 180;
    return [Math.cos(a), Math.sin(a)];
  }
  return state.hole === 'top' ? [0, 1] : state.hole === 'right' ? [1, 0] : [-1, 0];
}

// 中心から dir の向きへ進んで、いちばん外の「土台がある」ところ＝ふちを探す
function edgeAlong(shapes, dir) {
  const isSolid = solidTesterOf(shapes);
  let edge = 0;
  for (let r = 0; r <= 400; r += 0.5) if (isSolid(dir[0] * r, dir[1] * r)) edge = r;
  return edge;
}

// できあがりが最大サイズに収まる いちばん大きい倍率（リングは チェーンが通るよう 縮めない）
function fitScale(box, edge, dir) {
  const LW = CFG.PLATE_MAX_W_MM / MODEL_SCALE_XY, LH = CFG.PLATE_MAX_H_MM / MODEL_SCALE_XY;
  const fits = k => {
    let x0 = box.minX * k, x1 = box.maxX * k, y0 = box.minY * k, y1 = box.maxY * k;
    if (state.hole !== 'none') {
      const c = edge * k + HOLE_RIN + 1;
      x0 = Math.min(x0, c * dir[0] - HOLE_ROUT); x1 = Math.max(x1, c * dir[0] + HOLE_ROUT);
      y0 = Math.min(y0, c * dir[1] - HOLE_ROUT); y1 = Math.max(y1, c * dir[1] + HOLE_ROUT);
    }
    // 面取りは 輪郭より外へ ふくらむ。倍率では変わらないので いつも足す
    return x1 - x0 + 2 * BASE_BEVEL_S <= LW && y1 - y0 + 2 * BASE_BEVEL_S <= LH;
  };
  if (fits(1)) return 1;
  let lo = 0.05, hi = 1;
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
  return lo;
}

// 文字を横一列に置ける範囲。SHAPES の half を目安に、土台に乗りきるところまで縮める
function measureSafeHalf() {
  const base = SHAPES.find(s => s.id === state.shape).half;
  const bx = base.x * state.baseSX * baseFit, by = base.y * state.baseSY * baseFit;
  const fits = k => {
    const hx = bx * k, hy = by * k;
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 4; j++) {
      if (!baseSolid(-hx + 2 * hx * i / 8, -hy + 2 * hy * j / 4)) return false;
    }
    return true;
  };
  if (fits(1)) return { x: bx, y: by };
  let lo = 0.08, hi = 1;
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
  return { x: bx * lo, y: by * lo };
}

function disposeMesh(m) {
  modelGroup.remove(m);
  m.geometry.dispose();
  m.material.dispose();
}

function rebuildBase() {
  // ① 等倍で測る → ② 最大サイズに収まる倍率を求める → ③ その倍率で作る
  const build = k => makeBaseShapes(state.shape, state.baseSX * k, state.baseSY * k);
  const shapes1 = build(1);
  const dir = holeDir();
  const edge1 = state.hole === 'none' ? 0 : edgeAlong(shapes1, dir);
  baseFit = fitScale(bboxOf(shapes1), edge1, dir);
  const shapes = baseFit === 1 ? shapes1 : build(baseFit);

  // リングを ふちの外側にくっつける（+1 は 土台と重なって 一体になるぶん）
  if (state.hole !== 'none') {
    const c = edge1 * baseFit + HOLE_RIN + 1;
    shapes.push(donutShape(dir[0] * c, dir[1] * c));
  }
  baseBox = bboxOf(shapes);
  baseFootprint = { w: baseBox.w + 2 * BASE_BEVEL_S, h: baseBox.h + 2 * BASE_BEVEL_S };
  baseSolid = solidTesterOf(shapes);

  if (baseMesh) disposeMesh(baseMesh);
  const geo = new THREE.ExtrudeGeometry(shapes, {
    depth: BASE_D, curveSegments: CURVE_SEGS,
    bevelEnabled: true, bevelThickness: BASE_BEVEL_T, bevelSize: BASE_BEVEL_S,
    bevelOffset: 0, bevelSegments: 3,
  });
  baseMesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: state.baseColor }));
  geo.computeBoundingBox();
  baseTopZ = geo.boundingBox.max.z;
  modelGroup.add(baseMesh);
  safeHalf = measureSafeHalf();
}

// ══════════════════════════════════════════════════════════════════
//  文字
// ══════════════════════════════════════════════════════════════════
let charMeshes = [];        // state.chars と同じ順。字形が無い文字は 空き
let floatingChars = [];     // 土台から はみ出している文字の番号

// 輪郭を片側どれだけ太らせるか。「自動（線が消えないための下限）」と
// 「本人が足すぶん」の 大きいほうを使う
function autoDilate(size) {
  const want = MIN_STROKE_MM / MODEL_SCALE_XY;
  const now  = fontDef(state.fontId).stroke * size;
  return Math.min(Math.max(0, (want - now) / 2), size * MAX_DILATE_RATIO);
}
function dilateFor(size) {
  return Math.max(autoDilate(size), state.charBold * size * MAX_BOLD_RATIO);
}
// 「せんの ふとさ」で 実際に何mm 太くなるか（両側ぶん・表示用）
function boldMM(size) {
  return Math.max(0, dilateFor(size) - autoDilate(size)) * 2 * MODEL_SCALE_XY;
}
// この書体で「太らせても線が消えない」最小の大きさ
function minSizeForFont(id) {
  const eff = fontDef(id).stroke + 2 * MAX_DILATE_RATIO;
  return Math.max(CHAR_MIN, Math.ceil(MIN_STROKE_MM / (eff * MODEL_SCALE_XY)));
}

function pathToShapes(opPath) {
  const sp = new THREE.ShapePath();
  for (const cmd of opPath.commands) {
    switch (cmd.type) {
      case 'M': sp.moveTo(cmd.x, -cmd.y); break;
      case 'L': sp.lineTo(cmd.x, -cmd.y); break;
      case 'C': sp.bezierCurveTo(cmd.x1, -cmd.y1, cmd.x2, -cmd.y2, cmd.x, -cmd.y); break;
      case 'Q': sp.quadraticCurveTo(cmd.x1, -cmd.y1, cmd.x, -cmd.y); break;
      case 'Z': if (sp.currentPath) sp.currentPath.autoClose = true; break;
    }
  }
  return sp.toShapes(false);
}

// 太らせると「面積0の三角形」が同じ数だけできる。そのままだと 3MF が倍になり
// スライサーの修復警告も出るので 取りのぞく
function stripDegenerate(geo) {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const p = [], n = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    if (b.sub(a).cross(c.sub(a)).lengthSq() < 1e-12) continue;
    for (let k = 0; k < 3; k++) {
      p.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
      n.push(nor.getX(i + k), nor.getY(i + k), nor.getZ(i + k));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  geo.dispose();
  return g;
}

// 輪郭の点を間引く。四すみの張り出しは残したいので、いちばん外の点は必ず入れる
function thinOutline(pts, keep = 64) {
  if (pts.length <= keep) return pts;
  const ext = ['x', 'y'].flatMap(k => {
    let lo = pts[0], hi = pts[0];
    for (const p of pts) { if (p[k] < lo[k]) lo = p; if (p[k] > hi[k]) hi = p; }
    return [lo, hi];
  });
  const step = pts.length / keep, out = [];
  for (let i = 0; i < keep; i++) out.push(pts[Math.floor(i * step)]);
  return out.concat(ext);
}

// 1文字のメッシュ（opentype の輪郭 → Shape → 押し出し）
function makeCharMesh(ch, depth) {
  if (!font) return null;
  const shapes = pathToShapes(font.getPath(ch, 0, 0, state.charSize));
  if (!shapes.length) return null;
  // 厚み・幅が0の bevel に bevelOffset を付けると「輪郭だけを外へ ふくらませる」。
  // 外は広がり 穴は同じだけ縮むので、細い線を太らせるのに そのまま使える
  const d = dilateFor(state.charSize);
  const opt = { depth, bevelEnabled: false, curveSegments: CURVE_SEGS };
  if (d > 1e-3) Object.assign(opt, {
    bevelEnabled: true, bevelThickness: 0, bevelSize: 0, bevelOffset: d, bevelSegments: 1,
  });
  let geo = new THREE.ExtrudeGeometry(shapes, opt);
  if (d > 1e-3) geo = stripDegenerate(geo);
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox;
  const dx = -(min.x + max.x) / 2, dy = -(min.y + max.y) / 2;
  geo.translate(dx, dy, 0);   // まんなか そろえ
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: state.textColor }));
  // はみ出しを調べるための輪郭の点（まんなか そろえ済み・回す前）
  const pts = [];
  for (const sh of shapes) for (const p of sh.getPoints(6)) pts.push({ x: p.x + dx, y: p.y + dy });
  mesh.userData.outline = thinOutline(pts);
  return mesh;
}

function placeChar(i) {
  const sel = state.chars[i], m = charMeshes[i];
  if (!m) return;
  m.position.set(sel.x, sel.y, baseTopZ);
  m.rotation.z = sel.rot;
}

function rebuildChar(i) {
  if (charMeshes[i]) disposeMesh(charMeshes[i]);
  const sel = state.chars[i];
  const mesh = makeCharMesh(sel.char, sel.depth);
  charMeshes[i] = mesh;
  if (!mesh) return;
  mesh.userData.charIndex = i;
  modelGroup.add(mesh);
  placeChar(i);
}

function rebuildChars() {
  for (const m of charMeshes) if (m) disposeMesh(m);
  charMeshes = [];
  state.chars.forEach((_, i) => rebuildChar(i));
  updateColors();
  updateFloatWarn();
}

function updateColors() {
  baseMesh.material.color.setHex(state.baseColor);
  const tc = state.colorMode === '2' ? state.textColor : state.baseColor;
  charMeshes.forEach((m, i) => {
    if (!m) return;
    m.material.color.setHex(tc);
    // いま さわっている文字を 少し光らせる
    m.material.emissive.setHex(i === state.active && isCharStep() && !done ? 0x2a3a55 : 0x000000);
  });
}

// 1文字の輪郭（大きさ1・まんなか そろえ）。大きさを変えても 形は同じなので 覚えておく
const unitCache = new Map();
function unitGlyph(ch) {
  const key = state.fontId + ch;
  if (unitCache.has(key)) return unitCache.get(key);
  // 大きさ100で作って 1/100 にする（小さく作ると 座標が丸められて ずれるため）
  const all = [];
  for (const sh of pathToShapes(font.getPath(ch, 0, 0, 100))) for (const p of sh.getPoints(6)) all.push({ x: p.x / 100, y: p.y / 100 });
  let g = { w: 0, y0: 0, y1: 0, pts: [] };
  if (all.length) {
    const xs = all.map(p => p.x), ys = all.map(p => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    g = { w: x1 - x0, y0, y1, pts: thinOutline(all.map(p => ({ x: p.x - (x0 + x1) / 2, y: p.y - (y0 + y1) / 2 }))) };
  }
  unitCache.set(key, g);
  return g;
}

// 横一列に並べたときの 文字の よこ位置。ふだんは 同じ間かく。
// それだと となりと重なるときだけ、文字の幅に合わせて つめて並べる（「Haruto」のように幅がちがう名前）
function rowXs(size) {
  const n = state.chars.length;
  const step = Math.min(size * 1.05, (safeHalf.x * 2) / n);
  const even = state.chars.map((_, i) => -step * (n - 1) / 2 + i * step);
  if (!font) return even;
  const w = state.chars.map(c => unitGlyph(c.char).w * size + 2 * dilateFor(size));
  const gap = size * 0.04;
  if (w.every((v, i) => !i || even[i] - even[i - 1] >= (v + w[i - 1]) / 2 + gap)) return even;
  let x = -(w.reduce((p, v) => p + v, 0) + gap * (n - 1)) / 2;
  return w.map(v => { const c = x + v / 2; x += v + gap; return c; });
}
// 横一列に並べたときの 文字の たて位置（文字のまんなか）。書体の決めた高さのまま並べて、
// 名前ぜんたいを 上下のまんなかに置く。「ょ」「っ」「.」「_」が 下のほうに来る
function rowYs(size) {
  if (!font) return state.chars.map(() => 0);
  const gs = state.chars.map(c => unitGlyph(c.char)).filter(g => g.pts.length);
  if (!gs.length) return state.chars.map(() => 0);
  const mid = (Math.min(...gs.map(g => g.y0)) + Math.max(...gs.map(g => g.y1))) / 2;
  return state.chars.map(c => { const g = unitGlyph(c.char); return ((g.y0 + g.y1) / 2 - mid) * size; });
}
// この大きさで横一列に並べて、土台に乗りきるか（手で動かした文字は 見ない）
function rowFits(size) {
  const xs = rowXs(size), ys = rowYs(size);
  return state.chars.every((c, i) => c.moved ||
    unitGlyph(c.char).pts.every(p => baseSolid(xs[i] + p.x * size, ys[i] + p.y * size)));
}
// i 番目の文字の「さいしょの ばしょ」（横一列に並べたとき）
const autoPos = i => ({ x: rowXs(state.charSize)[i], y: rowYs(state.charSize)[i] });
// 手で動かしていない文字を 横一列に並べなおす
function autoLayout() {
  const xs = rowXs(state.charSize), ys = rowYs(state.charSize);
  state.chars.forEach((sel, i) => {
    if (sel.moved) return;
    Object.assign(sel, { x: xs[i], y: ys[i], rot: 0 });
  });
}

// 土台に収まる大きさに そろえる。基準は「本人が選んだ大きさ」なので、
// 土台を広げれば 元の大きさまで戻る。変わったら true
function clampCharSize() {
  const n = state.chars.length;
  if (!n) return false;
  const limit = Math.floor(Math.min((safeHalf.x * 2) / (n * 1.05), safeHalf.y * 1.8));
  // 線が消えない下限まで上げる。ただし 入りきらないときは はみ出させないほうを優先
  const floor = Math.min(minSizeForFont(state.fontId), Math.max(CHAR_MIN, limit));
  let s = Math.max(floor, Math.min(state.charSizeWanted, limit));
  // ★limit は ひかえめな目安。本人が大きさを選んだときは、本当に乗りきるなら その大きさを守る。
  //   これをしないと、土台の形を変えただけで 大きくした文字が 小さく戻ってしまう
  if (state.sizeTouched && font && state.charSizeWanted > s) {
    let k = state.charSizeWanted;
    while (k > s && !rowFits(k)) k--;
    s = k;
  }
  if (s === state.charSize) return false;
  state.charSize = s;
  syncSizeUI();
  return true;
}

// 文字が土台の上に ちゃんと乗っているか（はみ出すと 宙に浮いて印刷できない）
function updateFloatWarn() {
  floatingChars = [];
  charMeshes.forEach((m, i) => {
    if (!m) return;
    const sel = state.chars[i];
    const c = Math.cos(sel.rot), s = Math.sin(sel.rot);
    for (const p of m.userData.outline) {
      if (!baseSolid(sel.x + p.x * c - p.y * s, sel.y + p.x * s + p.y * c)) { floatingChars.push(i); return; }
    }
  });
  // いちばん大事なものを1つだけ出す。soft は「完成はできるけれど 気をつけて」
  let warn = '', soft = false;
  const smallest = state.charSize <= minSizeForFont(state.fontId);
  if (smallest && floatingChars.some(i => !state.chars[i].moved)) {
    const fits = thickFontsThatFit();
    warn = fits
      ? `⚠ はいりきらないよ！ フォントを${fits}に するか、よこに ながい どだいに かえてね`
      : '⚠ なまえが ながすぎるよ！ よこに ながい どだいに かえるか、みじかくしてね';
  } else if (floatingChars.length) {
    const names = floatingChars.map(i => state.chars[i].char).join('');
    warn = `⚠「${names}」が どだいから はみだしてるよ！ 「うごかす」か「おおきさ」で なおしてね`;
  } else if (isTooThin()) {
    warn = `⚠ ほそい せんが きえるかも。${thickFontsThatFit() ? `フォントを${thickFontsThatFit()}に` : 'よこに ながい どだいに'} かえてね`;
    soft = true;
  } else if (state.chars.length && state.colorMode === '2' && state.baseColor === state.textColor) {
    warn = '⚠ もじと どだいが おなじ いろだよ。なまえが みえにくいかも';
    soft = true;
  }
  floatWarn.hidden = !warn;
  floatWarn.textContent = warn;
  floatWarn.classList.toggle('soft', soft);
  updateSizeHint();
  refreshReady();
}

// いちばん小さくしても線が消えない書体のうち、いまの名前が土台に入るもの（「まる」か「ふとポップ」）。
// 入らない書体を すすめないように、じっさいに並べてみて選ぶ
function thickFontsThatFit() {
  const nowId = state.fontId, nowFont = font;
  const ok = FONTS.filter(f => {
    if (f.id === nowId || !fontCache[f.id] || minSizeForFont(f.id) > CHAR_MIN) return false;
    state.fontId = f.id;
    font = fontCache[f.id];
    return rowFits(CHAR_MIN);
  });
  state.fontId = nowId;
  font = nowFont;
  return ok.map(f => `「${f.name}」`).join('か');
}
// 土台に入れるために、線が消えない大きさより 小さくしてあるか
const isTooThin = () => state.chars.length > 0 && state.charSize < minSizeForFont(state.fontId);

// つまみを動かしているあいだは、重い処理を 1フレームに1回だけにする
function perFrame(fn) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; fn(); });
  };
}
const queueFloatCheck = perFrame(updateFloatWarn);

// 文字の大きさ・太さ・書体が変わったとき
function relayoutChars() {
  autoLayout();
  rebuildChars();
}

// 土台が変わったとき。文字の形は変わらないので、できるだけ作り直さない
function applyBaseChange() {
  rebuildBase();
  const resized = clampCharSize();
  for (const s of state.chars) {   // 土台の外まで飛び出さないように（手で動かした場所は残す）
    s.x = Math.max(baseBox.minX, Math.min(baseBox.maxX, s.x));
    s.y = Math.max(baseBox.minY, Math.min(baseBox.maxY, s.y));
  }
  autoLayout();
  if (resized) rebuildChars();
  else { state.chars.forEach((_, i) => placeChar(i)); updateColors(); updateFloatWarn(); }
  updateMoveRanges();
  updateBaseSizeLabel();
}

// ══════════════════════════════════════════════════════════════════
//  ① どだい
// ══════════════════════════════════════════════════════════════════
SHAPES.forEach(sh => {
  const b = document.createElement('button');
  b.className = 'shape-btn';
  b.dataset.shape = sh.id;
  b.innerHTML = shapeIconSVG(sh.id) + `<span class="nm">${sh.name}</span>`;
  b.onclick = () => { state.shape = sh.id; syncShapeUI(); applyBaseChange(); };
  shapeGrid.appendChild(b);
});
function syncShapeUI() {
  [...shapeGrid.children].forEach(c => c.classList.toggle('active', c.dataset.shape === state.shape));
}

function updateBaseSizeLabel() {
  $('baseWVal').textContent = (baseFootprint.w * MODEL_SCALE_XY).toFixed(0) + ' mm';
  $('baseHVal').textContent = (baseFootprint.h * MODEL_SCALE_XY).toFixed(0) + ' mm';
  // 上限にぶつかって自動で縮めたときは そう伝える（つまみが効かない理由になるので）
  const clamped = baseFit < 0.999 && (state.baseSX !== 1 || state.baseSY !== 1);
  const hint = $('baseSizeHint');
  hint.textContent = clamped
    ? `⚠ ${CFG.PLATE_MAX_W_MM}mm × ${CFG.PLATE_MAX_H_MM}mm に おさまるよう、たてと よこを いっしょに ちいさくしたよ`
    : `できあがりは ${CFG.PLATE_MAX_W_MM}mm × ${CFG.PLATE_MAX_H_MM}mm までに おさまるよ`;
  hint.classList.toggle('warn', clamped);
}

const queueBaseChange = perFrame(applyBaseChange);
sliderBaseW.addEventListener('input', () => { state.baseSX = +sliderBaseW.value / 100; queueBaseChange(); });
sliderBaseH.addEventListener('input', () => { state.baseSY = +sliderBaseH.value / 100; queueBaseChange(); });
$('btnBaseReset').onclick = () => {
  state.baseSX = state.baseSY = 1;
  sliderBaseW.value = sliderBaseH.value = 100;
  applyBaseChange();
};

// ══════════════════════════════════════════════════════════════════
//  ② なまえ
// ══════════════════════════════════════════════════════════════════
// 使える文字：ひらがな・カタカナ（ー・ふくむ）・英字・数字・半角の記号
// （スペースは 字の形が無く 3Dの部品が作れないので 入れられない）
const ALLOWED_CHAR = /^[ぁ-ゖァ-ヶ・ー!-~]$/;
// 全角で打った記号・英数字は 半角になおす（書体には 半角の字形しか入っていない）
const WIDE_EXTRA = {
  '「': '[', '」': ']', '『': '[', '』': ']', '【': '[', '】': ']',
  '。': '.', '、': ',', '〜': '~', '　': '',
};
function normalizeChar(ch) {
  if (ch in WIDE_EXTRA) return WIDE_EXTRA[ch];
  const c = ch.codePointAt(0);
  if (c >= 0xFF01 && c <= 0xFF5E) return String.fromCodePoint(c - 0xFEE0);
  return ch;
}

// 入れられなかった文字があったら、だまって消さずに 理由を出す
function showNameHint(dropped, tooLong) {
  const seen = [...new Set(dropped)].filter(ch => !/[\s\u200D\uFE0E\uFE0F]/.test(ch)).slice(0, 5).join('');
  const msgs = [];
  if (/\p{Script=Han}/u.test(seen)) msgs.push(`「${seen}」は つかえないよ。ひらがなか カタカナで いれてね`);
  else if (seen) msgs.push(`「${seen}」は つかえないよ`);
  else if (dropped.length) msgs.push('あいだを あけることは できないよ');
  if (tooLong) msgs.push(`${MAX_CHARS}もじまでだよ`);
  $('nameHint').textContent = msgs.join('。');
}

function onCharsInput(value) {
  // 確定のときに 同じ中身で2回よばれるブラウザがある。2回目で 案内を消さないように
  if (value === state.chars.map(c => c.char).join('')) return;
  // 半角カナは 全角になおす（濁点も くっつける）
  const typed = Array.from(value.normalize('NFC').replace(/[\uFF61-\uFF9F]+/g, m => m.normalize('NFKC')));
  const usable = typed.map(normalizeChar).filter(ch => ALLOWED_CHAR.test(ch));
  const chars = usable.slice(0, MAX_CHARS);
  showNameHint(typed.filter(ch => !ALLOWED_CHAR.test(normalizeChar(ch))), usable.length > MAX_CHARS);
  // 同じ場所の同じ文字は、動かした場所や高さを そのまま残す
  state.chars = chars.map((ch, i) => {
    const prev = state.chars[i];
    return (prev && prev.char === ch) ? prev : { char: ch, depth: 3, x: 0, y: 0, rot: 0, moved: false };
  });
  state.active = Math.min(state.active, Math.max(0, chars.length - 1));
  const filtered = chars.join('');
  if (charsInput.value !== filtered) charsInput.value = filtered;
  clampCharSize();     // 文字が増えたら 収まる大きさまで 自動で小さくする
  relayoutChars();
  refreshChips();
}
// 日本語入力の変換中は 待つ（確定してから反映する）
charsInput.addEventListener('input', e => { if (!e.isComposing) onCharsInput(e.target.value); });
charsInput.addEventListener('compositionend', e => onCharsInput(e.target.value));
// 確定の知らせが来ないこともあるので、つぎの段へ進むときにも 欄を読みなおす（btnNext・goStep）

// ══════════════════════════════════════════════════════════════════
//  ③ フォント
// ══════════════════════════════════════════════════════════════════
function renderFontPanel() {
  const list = $('fontList');
  list.innerHTML = '';
  FONTS.forEach(f => {
    const b = document.createElement('button');
    b.className = 'font-btn' + (state.fontId === f.id ? ' active' : '');
    b.disabled = !fontCache[f.id];
    b.innerHTML = `<span class="sample" style="font-family:'${f.css}'">あいうA</span><span class="nm">${f.name}</span>`;
    b.onclick = () => {
      state.fontId = f.id;
      font = fontCache[f.id];
      renderFontPanel();
      updateSizeRange();   // 書体で「線が消えない下限」が変わる
      clampCharSize();
      relayoutChars();
    };
    list.appendChild(b);
  });
}

async function loadFonts() {
  await Promise.all(FONTS.map(async f => {
    try {
      const res = await fetch(f.file);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      fontCache[f.id] = opentype.parse(await res.arrayBuffer());
    } catch (e) { console.error('フォントを読めません:', f.id, e); }
  }));
  font = fontCache[state.fontId] || Object.values(fontCache)[0] || null;
  // 読めたときは 何も出さない。困ったときだけ知らせる
  $('fontStatus').textContent = font ? '' : '⚠ フォントを よみこめません（サーバーけいゆで ひらいてください）';
  renderFontPanel();
  // ★書体がないと「本当に乗りきる大きさ」を測れない。続きから始めたときのために ここで測りなおす
  clampCharSize();
  relayoutChars();
}

// ══════════════════════════════════════════════════════════════════
//  ④ おおきさ
// ══════════════════════════════════════════════════════════════════
function syncSizeUI() {
  sliderSize.value = state.charSize;
  sizeVal.textContent = (state.charSize * MODEL_SCALE_XY).toFixed(1) + ' mm';
  const mm = boldMM(state.charSize);
  $('boldVal').textContent = mm < 0.01 ? 'そのまま' : '＋' + mm.toFixed(2) + ' mm';
}
// 細い書体ほど 下限を上げる（下げても 線が消えて印刷できないため）
function updateSizeRange() {
  const lo = minSizeForFont(state.fontId);
  sliderSize.min = lo;
  sliderSize.max = CHAR_MAX;
  if (state.charSizeWanted < lo) state.charSizeWanted = lo;
  updateSizeHint();
}
function updateSizeHint() {
  const lo = minSizeForFont(state.fontId);
  $('sizeHint').textContent = lo > CHAR_MIN && !isTooThin()
    ? `「${fontDef(state.fontId).name}」は せんが ほそいので ${(lo * MODEL_SCALE_XY).toFixed(1)}mm より おおきくするよ`
    : '';
}
const queueRelayout = perFrame(relayoutChars);
sliderSize.addEventListener('input', () => {
  state.charSize = state.charSizeWanted = parseInt(sliderSize.value);
  state.sizeTouched = true;
  syncSizeUI();
  queueRelayout();
});
// ★細くする向きは無い。自動の下限が いつも効いていて、ここは そこから太くするだけ
sliderBold.addEventListener('input', () => {
  state.charBold = parseInt(sliderBold.value) / 100;
  syncSizeUI();
  queueRelayout();   // 線が太ると 字の幅も変わるので 並べなおす
});

// ══════════════════════════════════════════════════════════════════
//  ⑤ うごかす ／ ⑥ たかさ（文字を1つずつ えらんで さわる）
// ══════════════════════════════════════════════════════════════════
function selectChar(i) {
  state.active = i;
  refreshChips();
  syncCharUI();
  updateColors();
}

function refreshChips() {
  document.querySelectorAll('.char-chips').forEach(box => {
    box.innerHTML = '';
    if (!state.chars.length) {
      box.innerHTML = '<span class="chips-empty">さきに ②で なまえを いれてね</span>';
      return;
    }
    state.chars.forEach((sel, i) => {
      const c = document.createElement('button');
      c.className = 'char-chip' + (i === state.active ? ' active' : '');
      c.textContent = sel.char;
      c.onclick = () => selectChar(i);
      box.appendChild(c);
    });
  });
}

// えらんでいる文字の値を つまみに映す
function syncCharUI() {
  const sel = state.chars[state.active];
  [...depthOpts.children].forEach(c => c.classList.toggle('active', !!sel && +c.dataset.depth === sel.depth));
  if (!sel) return;
  const deg = Math.round(sel.rot * 180 / Math.PI);
  sliderX.value = sel.x;
  sliderY.value = sel.y;
  sliderRot.value = deg;
  $('rotVal').textContent = deg + '°';
}

// 土台の上なら どこへでも動かせる（はみ出したら 警告が出るので、範囲では しばらない）
function updateMoveRanges() {
  sliderX.min = Math.floor(baseBox.minX); sliderX.max = Math.ceil(baseBox.maxX);
  sliderY.min = Math.floor(baseBox.minY); sliderY.max = Math.ceil(baseBox.maxY);
  syncCharUI();
}

function moveActive(change) {
  const sel = state.chars[state.active];
  if (!sel) return;
  change(sel);
  sel.moved = true;
  placeChar(state.active);
  queueFloatCheck();
}
sliderX.addEventListener('input', () => moveActive(sel => { sel.x = parseFloat(sliderX.value); }));
sliderY.addEventListener('input', () => moveActive(sel => { sel.y = parseFloat(sliderY.value); }));
sliderRot.addEventListener('input', () => moveActive(sel => {
  sel.rot = parseFloat(sliderRot.value) * Math.PI / 180;
  $('rotVal').textContent = sliderRot.value + '°';
}));
$('btnMoveReset').onclick = () => {
  const i = state.active, sel = state.chars[i];
  if (!sel) return;
  Object.assign(sel, autoPos(i), { rot: 0, moved: false });
  placeChar(i);
  syncCharUI();
  updateFloatWarn();
};

DEPTH_LEVELS.forEach(lv => {
  const b = document.createElement('button');
  b.className = 'opt-btn';
  b.dataset.depth = lv.depth;
  b.innerHTML = `${lv.name}<small>${(lv.depth * MODEL_SCALE_Z).toFixed(1)}mm</small>`;
  b.onclick = () => {
    const sel = state.chars[state.active];
    if (!sel) return;
    sel.depth = lv.depth;
    rebuildChar(state.active);
    updateColors();
    syncCharUI();
  };
  depthOpts.appendChild(b);
});

// 3Dの窓の文字を タップして えらぶ（指を動かしたときは 回す操作なので 無視）
const raycaster = new THREE.Raycaster();
let downPos = null;
canvas.addEventListener('pointerdown', e => { downPos = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointerup', e => {
  const st = downPos;
  downPos = null;
  if (!st || Math.hypot(e.clientX - st.x, e.clientY - st.y) > 6 || !isCharStep() || done) return;
  const rect = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(charMeshes.filter(Boolean), false)[0];
  if (hit) selectChar(hit.object.userData.charIndex);
});

// ══════════════════════════════════════════════════════════════════
//  ⑦ いろ
// ══════════════════════════════════════════════════════════════════
const hexStr = hex => '#' + hex.toString(16).padStart(6, '0');
const filamentOf = hex => FILAMENTS.find(f => f.hex === hex) || FILAMENTS[0];

function syncColorUI() {
  const two = state.colorMode === '2';
  document.querySelectorAll('#colorModeSeg button').forEach(b => b.classList.toggle('active', b.dataset.mode === state.colorMode));
  $('textColorBlock').hidden = !two;
  $('baseColorTitle').textContent = two ? 'どだいの いろ' : 'ぜんたいの いろ';
  for (const which of ['base', 'text']) {
    const hex = state[which + 'Color'];
    $(which + 'Swatch').style.background = hexStr(hex);
    $(which + 'ColorName').textContent = filamentOf(hex).name;
    document.querySelectorAll(`[data-colors="${which}"] .color-btn`).forEach(b => b.classList.toggle('active', +b.dataset.hex === hex));
  }
}
for (const which of ['base', 'text']) {
  const box = document.querySelector(`[data-colors="${which}"]`);
  FILAMENTS.forEach(f => {
    const b = document.createElement('button');
    b.className = 'color-btn';
    b.dataset.hex = f.hex;
    b.style.background = hexStr(f.hex);
    b.title = f.name;
    b.onclick = () => { state[which + 'Color'] = f.hex; syncColorUI(); updateColors(); updateFloatWarn(); };
    box.appendChild(b);
  });
}
document.querySelectorAll('#colorModeSeg button').forEach(btn => {
  btn.onclick = () => { state.colorMode = btn.dataset.mode; syncColorUI(); updateColors(); updateFloatWarn(); };
});

// ══════════════════════════════════════════════════════════════════
//  ⑧ あな → かんせい
// ══════════════════════════════════════════════════════════════════
function syncHoleUI() {
  [...holeOpts.children].forEach(c => c.classList.toggle('active', c.dataset.hole === state.hole));
}
holeOpts.querySelectorAll('button').forEach(btn => {
  btn.onclick = () => {
    if (completeAnim) goStep(state.step);
    const oldFit = baseFit;
    state.hole = btn.dataset.hole;
    syncHoleUI();
    rebuildBase();   // リングを付けなおす（最大サイズに収めるため 土台が縮むことがある）
    // ★土台の縮みぐあいが変わったら、文字の場所と大きさも 同じ割合で合わせる。
    //   これをしないと 土台だけ小さくなって 文字が はみ出す
    const k = baseFit / oldFit;
    if (Math.abs(k - 1) > 1e-4) {
      for (const s of state.chars) { s.x *= k; s.y *= k; }
      state.charSize = Math.max(minSizeForFont(state.fontId), state.charSize * k);
      syncSizeUI();
    }
    applyBaseChange();
    rebuildChars();
  };
});

// かんせいを押せるか。押せないときは 理由を出す
function refreshReady() {
  let why = '';
  if (!font) why = 'フォントを よみこみ中…';
  else if (!state.chars.length) why = '②で なまえを いれてね';
  else if (floatingChars.length) why = 'もじが どだいから はみだしてるよ';
  btnComplete.disabled = !!why;
  $('completeHint').textContent = why;
}

// 完成の演出（放射の光・キラキラ・紙ふぶき・できた！）
function spawnCelebration() {
  const add = (cls, text) => {
    const el = document.createElement('div');
    el.className = cls;
    if (text) el.textContent = text;
    celEl.appendChild(el);
    return el;
  };
  celEl.innerHTML = '';
  celEl.className = 'on';
  add('cel-rays'); add('cel-flash'); add('cel-text', '✨ できた！ ✨');
  const marks = ['✨', '⭐', '🌟', '💫'];
  for (let i = 0; i < 18; i++) {
    const s = add('cel-spark', marks[i % marks.length]);
    const ang = Math.random() * Math.PI * 2, dist = 110 + Math.random() * 200;
    s.style.setProperty('--dx', Math.round(Math.cos(ang) * dist) + 'px');
    s.style.setProperty('--dy', Math.round(Math.sin(ang) * dist) + 'px');
    s.style.animationDelay = Math.round(Math.random() * 180) + 'ms';
  }
  const cols = ['#ffd166', '#ff8fab', '#06d6a0', '#4cc9f0', '#f7b267', '#b5179e'];
  for (let i = 0; i < 30; i++) {
    const c = add('cel-confetti');
    c.style.left = (Math.random() * 100) + '%';
    c.style.background = cols[i % cols.length];
    c.style.setProperty('--fall', (60 + Math.random() * 40) + 'vh');
    c.style.setProperty('--spin', Math.round(Math.random() * 720 - 360) + 'deg');
    c.style.animationDelay = Math.round(Math.random() * 260) + 'ms';
  }
  clearTimeout(celEl._t1); clearTimeout(celEl._t2);
  celEl._t1 = setTimeout(() => celEl.classList.add('fade'), 1750);
  celEl._t2 = setTimeout(clearCelebration, 2150);
}
function clearCelebration() {
  clearTimeout(celEl._t1); clearTimeout(celEl._t2);
  celEl.className = '';
  celEl.innerHTML = '';
}

btnComplete.onclick = () => {
  if (completeAnim) return;
  btnComplete.disabled = true;
  spawnCelebration();
  completeAnim = { start: performance.now(), dur: 1900, onDone: showDone };
  moveCameraTo(heroView(), 1900);
};

// ══════════════════════════════════════════════════════════════════
//  できあがりの画面
// ══════════════════════════════════════════════════════════════════
// ファイル名に使えない記号（Windows / Googleドライブ）は 全角の似た字に置きかえる
const FILE_SAFE = { '\\': '￥', '/': '／', ':': '：', '*': '＊', '?': '？', '"': '”', '<': '＜', '>': '＞', '|': '｜' };
const printTextColor = () => state.colorMode === '2' ? state.textColor : state.baseColor;
// ファイル名：<なまえ>_名<文字の色>_土<土台の色>（受けとった Apps Script が 日時を足す）
function plateFileBase() {
  const name = state.chars.map(s => FILE_SAFE[s.char] ?? s.char).join('') || 'nameplate';
  return `${name}_名${filamentOf(printTextColor()).short}_土${filamentOf(state.baseColor).short}`;
}

function showDone() {
  done = true;
  updateColors();   // えらんでいる文字の光を消す
  const mm = v => (v * MODEL_SCALE_XY).toFixed(1);
  const rows = [
    ['なまえ', state.chars.map(c => c.char).join('')],
    ['おおきさ', `${mm(baseFootprint.w)} × ${mm(baseFootprint.h)} mm`],
    ['もじの おおきさ', `${mm(state.charSize)} mm`],
    ['いろ', state.colorMode === '2' ? '2しょく（どだいと もじを わけて つくる）' : '1しょく'],
  ];
  const info = $('doneInfo');
  info.innerHTML = '';
  for (const [k, v] of rows) {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = k; dd.textContent = v;
    info.append(dt, dd);
  }
  $('doneEvent').hidden = !IS_EVENT;
  $('doneDemo').hidden = IS_EVENT;
  if (!sending) setSubmitMsg(isSent() ? '✓ この さくひんは もう おくってあるよ' : '', isSent() ? 'ok' : '');
  refreshSubmitUI();
  showPage(DONE_PAGE);
  waitForQuiet();
}

function leaveDone() {
  done = false;
  completeAnim = null;
  modelGroup.rotation.z = 0;
  modelGroup.scale.set(MODEL_SCALE_XY, MODEL_SCALE_XY, MODEL_SCALE_Z);
  heroLight.intensity = 0;
  clearCelebration();
}

function setSubmitMsg(text, kind) {
  const el = $('submitMsg');
  el.textContent = text;
  el.className = 'status-msg ' + kind;
  panel.scrollTop = 0;   // 結果の文は いちばん上にある
}

let sending = false;
let lastSubmit = null;   // { sig, id, ok } さいごに送った作品。同じ作品を 2回保存しないため

// 作品の中身を表す文字列。同じなら 同じ作品
function designSig() {
  const { step, active, charSizeWanted, sizeTouched, ...design } = state;
  return JSON.stringify(design);
}
const isSent = () => !!lastSubmit && lastSubmit.ok && lastSubmit.sig === designSig();

function refreshSubmitUI() {
  $('btnSubmit').disabled = sending;
  // 送りおわったら「おくる」を しまって、すぐ下に「つぎの人」が見えるようにする
  $('btnSubmit').hidden = $('submitHint').hidden = isSent();
  $('btnNextPerson').disabled = sending;
  $('btnNextPerson').classList.toggle('primary', IS_EVENT && isSent());
}

/* 3mf を Apps Script へ送る（保存先のフォルダは あちらが決める）。
   ★Content-Type は text/plain のままにすること。application/json にすると
     ブラウザが先に確認の通信（preflight）を送り、Apps Script は それに答えられない。
   返事は { ok:true } か { ok:false, reason }。保存できたと 返ってきたときだけ「おくりました」と出す。 */
async function postPlate(payload) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), CFG.SUBMIT_TIMEOUT_SEC * 1000);
  try {
    const res = await fetch(CFG.SUBMIT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      signal: ctl.signal,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

$('btnSubmit').onclick = async () => {
  if (sending) return;
  sending = true;
  refreshSubmitUI();
  setSubmitMsg('おくっています… そのまま まってね', '');
  const sig = designSig();
  // 送りなおしは 同じ番号で送る（1回目が じつは届いていても、2つ目を作らせない）
  if (!lastSubmit || lastSubmit.sig !== sig) {
    lastSubmit = { sig, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 10), ok: false };
  }
  const job = lastSubmit;
  let msg = '⚠ おくれたか たしかめられませんでした。でんぱを たしかめて もういちど おしてね', kind = 'err';
  try {
    modelGroup.updateMatrixWorld(true);
    const bytes = build3MF({ baseMesh, charMeshes, baseColor: state.baseColor, textColor: printTextColor() });
    const res = await postPlate({
      name: plateFileBase(), stl: bytesToBase64(bytes), id: job.id, pass: window.NAMEPLATE_GATE.pass(),
    });
    if (res && res.ok === true) {
      job.ok = true;
      msg = '✓ おくりました！ スタッフに こえを かけてね 🎉'; kind = 'ok';
    } else if (res && res.reason === 'mismatch') {
      msg = '⚠ あいことばを いれなおしてから、もういちど おしてね';
      window.NAMEPLATE_GATE.reopen();
    } else {
      console.error('保存できませんでした:', res);
      msg = '⚠ ほぞん できませんでした。もういちど おしてね。だめなら スタッフを よんでね';
    }
  } catch (e) {
    console.error(e);
  }
  sending = false;
  setSubmitMsg(msg, kind);
  refreshSubmitUI();
  if (job.ok) waitForQuiet();   // 「おくる」が消えて「つぎの人」が 上がってくるため
  saveDraft();
};

// ══════════════════════════════════════════════════════════════════
//  つくりかけの保存 ／ つぎの人
// ══════════════════════════════════════════════════════════════════
// 再読みこみしても 続きから作れるように、同じタブの中にだけ残す。
// ★名前が入っているので localStorage には置かない（共用の端末に 残ってしまう）
const DRAFT_KEY = 'nameplate_draft_v1';
let lastDraft = '';
function saveDraft() {
  const s = JSON.stringify({ state, lastSubmit });
  if (s === lastDraft) return;
  lastDraft = s;
  try { sessionStorage.setItem(DRAFT_KEY, s); } catch (e) {}
}
function loadDraft() {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY));
    if (!d || !SHAPES.some(s => s.id === d.state.shape) || !Array.isArray(d.state.chars)) return;
    Object.assign(state, d.state);
    lastSubmit = d.lastSubmit || null;
  } catch (e) {}
}

// state の中身を 画面ぜんぶに映す（はじめ・続きから・つぎの人 で使う）
function applyState() {
  sliderBaseW.value = Math.round(state.baseSX * 100);
  sliderBaseH.value = Math.round(state.baseSY * 100);
  sliderBold.value = Math.round(state.charBold * 100);
  charsInput.value = state.chars.map(c => c.char).join('');
  font = fontCache[state.fontId] || font;
  syncShapeUI();
  updateSizeRange();
  syncSizeUI();
  syncColorUI();
  syncHoleUI();
  refreshChips();
  $('nameHint').textContent = '';
  renderFontPanel();
  for (const m of charMeshes) if (m) disposeMesh(m);   // 前の作品の文字が 残らないように
  charMeshes = [];
  applyBaseChange();
  rebuildChars();
  goStep(state.step);
}

function restart() {
  if (done) leaveDone();
  Object.assign(state, JSON.parse(DEFAULTS));
  lastSubmit = null;
  applyState();
  saveDraft();
}

// ── 連打よけ ──
// 画面が切りかわると、さっきまで押していた場所に 別のボタンが来ることがある。
// ★画面の大きさごとに ボタンの場所を直しても きりがないので、どのボタンにも効く決まりにしている。
//   ① 切りかわった直後は、指が QUIET_MS 止まるまで どのボタンも効かせない
//   ② さいごに押した場所に来たボタンは、押し続けているあいだ 効かせない（ゆっくりした連打よけ）
const QUIET_MS = 700;
const HOLD_MIN_MS = 1500;    // ②を 切りかわってから 少なくとも続ける時間
const HOLD_TAP_MS = 2500;    // ②のボタンを たたいたら、そこから さらに続ける時間
let quietTimer = 0, holdTimer = 0;
let lastTap = { x: -1, y: -1 };

function rest() {
  clearTimeout(quietTimer);
  document.body.classList.add('resting');
  quietTimer = setTimeout(() => { quietTimer = 0; document.body.classList.remove('resting'); }, QUIET_MS);
}
const heldButtons = () => document.querySelectorAll('.held');
function holdFor(ms) {
  clearTimeout(holdTimer);
  holdTimer = setTimeout(() => heldButtons().forEach(b => b.classList.remove('held')), ms);
}
const isUnder = (el, p, pad = 16) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && p.x > r.left - pad && p.x < r.right + pad && p.y > r.top - pad && p.y < r.bottom + pad;
};
// 画面が切りかわったら よぶ
function waitForQuiet() {
  rest();
  heldButtons().forEach(b => b.classList.remove('held'));
  document.querySelectorAll('#panel button, #askRestart button').forEach(b => b.classList.toggle('held', isUnder(b, lastTap)));
  holdFor(HOLD_MIN_MS);
}
document.addEventListener('pointerdown', e => {
  lastTap = { x: e.clientX, y: e.clientY };
  if (quietTimer) rest();
  if (e.target.closest('.held')) holdFor(HOLD_TAP_MS);
}, true);
document.addEventListener('click', e => {
  if (!e.target.closest('.held') && !(quietTimer && e.target.closest('#panel, #askRestart'))) return;
  e.preventDefault();
  e.stopPropagation();
}, true);

// 送っていない作品があるときは、消していいか 聞いてから消す
function askRestart() {
  if (!state.chars.length || isSent()) { restart(); waitForQuiet(); return; }
  $('askRestart').hidden = false;
  // ★いま押した場所に「けして」が来ないようにする。来るときは「けさないで」と入れかえる
  const box = $('askRestart').querySelector('.ask-box');
  box.classList.remove('swap');
  if (isUnder($('btnAskYes'), lastTap)) box.classList.add('swap');
  waitForQuiet();
}
$('btnAskNo').onclick = () => { $('askRestart').hidden = true; };
$('btnAskYes').onclick = () => { $('askRestart').hidden = true; restart(); };
$('btnNextPerson').textContent = IS_EVENT ? '👤 つぎの人が つくる' : '🔄 さいしょから つくる';
$('btnRestart').textContent = IS_EVENT ? '👤 つぎの人が つくる（さいしょから）' : '🔄 さいしょから つくりなおす';
$('btnNextPerson').onclick = $('btnRestart').onclick = askRestart;
if (!IS_EVENT) $('doneDemo').after($('btnNextPerson'));   // お試し版では じゃまにならない いちばん下に

// ══════════════════════════════════════════════════════════════════
//  ステップの切りかえ
// ══════════════════════════════════════════════════════════════════
STEP_CAPS.forEach((cap, i) => {
  const b = document.createElement('button');
  b.className = 'step-dot';
  b.innerHTML = `<span class="num">${i + 1}</span><span class="cap">${cap}</span>`;
  b.onclick = () => goStep(i);
  stepsEl.appendChild(b);
});

function showPage(page) {
  document.querySelectorAll('.step-page').forEach(p => p.classList.toggle('active', +p.dataset.page === page));
  [...stepsEl.children].forEach((dot, i) => {
    dot.classList.toggle('active', i === page);
    dot.classList.toggle('done', i < page && !(i === STEP_NAME && !state.chars.length));
  });
  const isDone = page === DONE_PAGE;
  btnBack.disabled = page === 0;
  btnBack.textContent = isDone ? '◀ もどって なおす' : '◀ もどる';
  btnNext.hidden = page >= LAST_STEP;
  panel.scrollTop = 0;   // 前の段で 下まで転がしていても、見出しから始まるように
}

function goStep(i) {
  if (state.step === STEP_NAME) onCharsInput(charsInput.value);
  // できあがりの画面からも、「かんせい」の演出の途中からも 戻れるようにする
  const wasDone = done || !!completeAnim;
  if (wasDone) leaveDone();
  state.step = Math.max(0, Math.min(LAST_STEP, i));
  showPage(state.step);
  if (isCharStep()) { refreshChips(); syncCharUI(); }
  $('btnRestart').hidden = !state.chars.length;
  updateColors();
  refreshReady();
  const want = viewForStep(state.step);
  if (want !== camView || wasDone) moveCameraTo(want);
}

btnBack.onclick = () => goStep(done ? LAST_STEP : state.step - 1);
btnNext.onclick = () => {
  if (state.step === STEP_NAME) {
    const before = charsInput.value;
    onCharsInput(before);
    if (charsInput.value !== before) return;   // 使えない字を いま消した。理由を読んでもらうため 進まない
    if (!state.chars.length) {
      if (!$('nameHint').textContent) $('nameHint').textContent = 'なまえを いれてから すすんでね';
      charsInput.focus();
      return;
    }
  }
  goStep(state.step + 1);
};

// ══════════════════════════════════════════════════════════════════
//  はじめる
// ══════════════════════════════════════════════════════════════════
if (IS_EVENT) {
  $('appTitle').textContent = '🪪 なまえプレート（イベント会場用）';
  document.title = 'なまえプレート（イベント会場用）｜ CoreShift for children';
}
loadDraft();
rebuildBase();
applyState();
loadFonts();
setInterval(saveDraft, 1000);
window.addEventListener('pagehide', saveDraft);
