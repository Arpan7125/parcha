import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// The printed sheet, in pixels of its picture.
const W = 960;
const H = 1280;
const SCALE = 3 / W; // the sheet is 3 wide and 4 high in the scene
const ROWS = [
  { ask: '7 × 8', options: ['54', '56', '63', '49'], right: 1, pen: 1 },
  { ask: 'Binary 101 is', options: ['3', '4', '5', '6'], right: 2, pen: 2 },
  { ask: 'Square root of 81', options: ['9', '8', '11', '18'], right: 0, pen: 0 },
  { ask: '15% of 200', options: ['15', '20', '45', '30'], right: 3, pen: 1 }, // the pen gets this one wrong
  { ask: 'H₂O is', options: ['Salt', 'Iron', 'Water', 'Air'], right: 2, pen: 2 },
];
const R = 34;
const rowY = (row) => 372 + row * 184;
const bubbleX = (option) => 150 + option * 202;
const bubbleY = (row) => rowY(row) + 78;

const PRINT = '#c52f5b';
const INK = '#1d2a78';
const RED = '#c4121f';
const LATIN = '"Anek Latin Variable", sans-serif';

const smooth = (t) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
/** How far the paper lifts off the desk at a point of the scene: one corner curls. */
const bend = (x, y) => { const c = Math.max(0, x / 1.5 - y / 2 - 0.85); return 0.02 + c * c * 0.42; };
const place = (px, py) => { const x = (px - W / 2) * SCALE; const y = (H / 2 - py) * SCALE; return new THREE.Vector3(x, y, bend(x, y)); };

function canvasOf(draw) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  draw?.(c);
  return { canvas, c };
}

function printSheet(c) {
  c.fillStyle = '#fffdfb';
  c.fillRect(0, 0, W, H);
  c.fillStyle = PRINT;
  c.font = '600 104px "Anek Devanagari Variable", sans-serif';
  c.fillText('परचा', 72, 158);
  c.font = `500 34px ${LATIN}`;
  c.fillText('Class test', 76, 218);
  c.textAlign = 'right';
  c.fillText('5 questions', W - 250, 128);
  c.fillText('5 marks', W - 250, 172);
  c.textAlign = 'left';
  c.lineWidth = 3;
  c.strokeStyle = PRINT;
  c.strokeRect(W - 218, 62, 146, 166); // the box for the marks
  c.fillRect(72, 262, W - 144, 4);
  ROWS.forEach((row, i) => {
    const y = rowY(i);
    c.fillStyle = '#17161c';
    c.fillRect(26, y + 62, 22, 32); // timing marks, which a scanner uses to find the rows
    c.font = `500 46px ${LATIN}`;
    c.fillText(`${i + 1}.  ${row.ask}`, 84, y);
    row.options.forEach((option, j) => {
      c.beginPath();
      c.arc(bubbleX(j), bubbleY(i), R, 0, 7);
      c.lineWidth = 4;
      c.strokeStyle = PRINT;
      c.stroke();
      c.font = `500 32px ${LATIN}`;
      c.fillStyle = PRINT;
      c.textAlign = 'center';
      c.fillText('ABCD'[j], bubbleX(j), bubbleY(i) + 12);
      c.textAlign = 'left';
      c.fillStyle = '#17161c';
      c.font = `500 40px ${LATIN}`;
      c.fillText(option, bubbleX(j) + R + 16, bubbleY(i) + 14);
    });
  });
}

/** Where the pen is after a part of one bubble. It hatches from top to bottom, as people do. */
function hatch(row, option, t) {
  const r = R - 5;
  const y = -r + 2 * r * t;
  return [bubbleX(option) + Math.sin(t * Math.PI * 15) * Math.sqrt(Math.max(0, r * r - y * y)), bubbleY(row) + y];
}
function scribble(c, row, option, from, to) {
  c.strokeStyle = INK;
  c.lineWidth = 11;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(...hatch(row, option, from));
  for (let t = from; t < to; t += 0.008) c.lineTo(...hatch(row, option, t));
  c.lineTo(...hatch(row, option, to));
  c.stroke();
}

function mark(c, row, good) {
  const x = W - 82;
  const y = rowY(row) - 12;
  c.strokeStyle = RED;
  c.lineWidth = 9;
  c.lineCap = 'round';
  c.beginPath();
  if (good) { c.moveTo(x - 30, y); c.lineTo(x - 8, y + 24); c.lineTo(x + 34, y - 38); }
  else { c.moveTo(x - 24, y - 26); c.lineTo(x + 24, y + 24); c.moveTo(x + 24, y - 26); c.lineTo(x - 24, y + 24); }
  c.stroke();
}
function score(c, points) {
  c.fillStyle = RED;
  c.textAlign = 'center';
  c.font = `600 104px ${LATIN}`;
  c.fillText(String(points), W - 145, 150);
  c.fillRect(W - 190, 162, 90, 5);
  c.font = `600 50px ${LATIN}`;
  c.fillText(String(ROWS.length), W - 145, 212);
  c.textAlign = 'left';
}

const standard = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...more });

/** A ballpoint with its tip at the origin, pointing up. */
function ballpoint() {
  const pen = new THREE.Group();
  const turned = (points, material) => new THREE.Mesh(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 40), material);
  const blue = standard('#22349b', { roughness: 0.28 });
  const metal = standard('#d9dbe2', { metalness: 0.85, roughness: 0.25 });
  pen.add(
    turned([[0, 0], [0.018, 0.02], [0.03, 0.11], [0.07, 0.3]], metal),
    turned([[0.07, 0.3], [0.108, 0.5], [0.115, 1.0], [0.11, 1.04]], blue),
    turned([[0.11, 1.04], [0.112, 1.05], [0.112, 2.9], [0.1, 2.95]], standard('#fbfbfd', { roughness: 0.3 })),
    turned([[0.1, 2.9], [0.1, 3.06], [0.06, 3.14], [0, 3.15]], blue),
  );
  const clip = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.95, 0.035, 3, 0.015), metal);
  clip.position.set(0, 2.45, 0.145);
  pen.add(clip);
  return pen;
}

/** The see-through answer key, with a hole over every right answer. */
function answerKey(shape) {
  const { canvas } = canvasOf((c) => {
    c.fillStyle = 'rgba(29, 42, 120, .34)';
    c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(29, 42, 120, .9)';
    c.lineWidth = 6;
    c.strokeRect(3, 3, W - 6, H - 6);
    c.fillStyle = '#fff';
    c.font = `600 44px ${LATIN}`;
    c.fillText('Answer key', 346, 212);
    ROWS.forEach((row, i) => {
      c.globalCompositeOperation = 'destination-out';
      c.beginPath();
      c.arc(bubbleX(row.right), bubbleY(i), R + 12, 0, 7);
      c.fill();
      c.globalCompositeOperation = 'source-over';
      c.strokeStyle = '#fff';
      c.lineWidth = 5;
      c.stroke();
    });
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const key = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  key.renderOrder = 2;
  return key;
}

/** Runs the whole scene in `container`. The sheet is filled in, marked by the key, and replaced by a fresh one. */
export async function createSheet(container, { still = false, onLost, onStage } = {}) {
  // The printing needs its fonts, or the first sheet would be in another one.
  await Promise.all([document.fonts.load(`500 46px ${LATIN}`, '7'), document.fonts.load('600 104px "Anek Devanagari Variable"', 'परचा')]).catch(() => {});

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
  const desk = new THREE.Group(); // z is up from the desk
  desk.rotation.set(-Math.PI / 2, 0, 0);
  const pile = new THREE.Group();
  pile.rotation.z = 0.2;
  desk.add(pile);
  scene.add(desk);

  scene.add(new THREE.HemisphereLight('#ffffff', '#e9a9bc', 1.45));
  const lamp = new THREE.DirectionalLight('#fff6ee', 2.1);
  lamp.position.set(-4.5, 8, 2.5);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.radius = 5;
  lamp.shadow.bias = -0.0004;
  lamp.shadow.normalBias = 0.02;
  Object.assign(lamp.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 20 });
  scene.add(lamp);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ color: '#4a0820', opacity: 0.34 }));
  ground.position.z = -0.2;
  ground.receiveShadow = true;
  desk.add(ground);

  const solid = (mesh) => { mesh.castShadow = true; mesh.receiveShadow = true; return mesh; };
  [[-0.05, 0.02, -0.06], [0.04, -0.03, 0.045], [-0.02, 0.05, -0.02], [0.03, 0, 0.09]].forEach(([x, y, turn], i) => {
    const page = solid(new THREE.Mesh(new THREE.BoxGeometry(3, 4, 0.03), standard(i % 2 ? '#fff3f5' : '#fffdfb', { roughness: 0.95 })));
    page.position.set(x, y, -0.17 + i * 0.045);
    page.rotation.z = turn;
    pile.add(page);
  });

  const printed = canvasOf(printSheet).canvas;
  const { canvas, c } = canvasOf();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const paper = new THREE.PlaneGeometry(3, 4, 30, 40);
  const spots = paper.attributes.position;
  for (let i = 0; i < spots.count; i++) spots.setZ(i, bend(spots.getX(i), spots.getY(i)));
  paper.computeVertexNormals();
  const sheet = solid(new THREE.Mesh(paper, new THREE.MeshStandardMaterial({ map, roughness: 0.95, side: THREE.DoubleSide, transparent: true })));
  pile.add(sheet);

  // The sheet below the top one. It shows when the marked sheet is taken away.
  const blank = new THREE.CanvasTexture(printed);
  blank.colorSpace = THREE.SRGBColorSpace;
  blank.anisotropy = map.anisotropy;
  const next = new THREE.Mesh(paper, new THREE.MeshStandardMaterial({ map: blank, roughness: 0.95 }));
  next.receiveShadow = true;
  next.position.z = -0.012;
  pile.add(next);

  const pen = ballpoint();
  pen.traverse((item) => { if (item.isMesh) solid(item); });
  const hold = new THREE.Group(); // z up, leaning to the right like a right-handed writer's pen
  pen.rotation.x = Math.PI / 2;
  hold.add(pen);
  hold.rotation.set(0.42, 0.62, 0);
  pile.add(hold);
  const key = answerKey(paper.clone()); // bent like the paper, so that it lies flat on it
  pile.add(key);

  const eraser = new THREE.Group();
  eraser.add(
    solid(new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.46, 0.27, 5, 0.07), standard('#fdfcfa', { roughness: 0.9 }))),
    solid(new THREE.Mesh(new RoundedBoxGeometry(0.58, 0.48, 0.29, 4, 0.03), standard(INK, { roughness: 0.55 }))),
  );
  eraser.children[1].position.x = 0.19;
  eraser.position.set(2.35, 1.25, -0.06);
  eraser.rotation.z = -0.5;
  desk.add(eraser);

  const REST = new THREE.Vector3(1.95, -0.7, 0.35);
  const AWAY = new THREE.Vector3(1.5, 2.7, 3.4);
  let answers;
  let step; // what is going on: in, move, write, think, key, mark, lift, hold, out
  let since; // seconds in this step
  let job; // { row, option, chosen } the pen works on
  const picked = ROWS.map(() => null); // the visitor's answers that wait for the pen
  let marked;
  let chosen = false; // the last answer was the visitor's
  const tip = REST.clone();
  const start = REST.clone();

  const paint = () => {
    c.drawImage(printed, 0, 0);
    answers.forEach((option, row) => { if (option !== null) scribble(c, row, option, 0, 1); });
    map.needsUpdate = true;
  };
  const STAGE = { key: 'marking', mark: 'marking', lift: 'marking', hold: 'marked', out: 'marked' };
  let stage;
  const begin = (name) => {
    step = name;
    since = 0;
    start.copy(tip);
    if (stage !== (STAGE[name] ?? 'writing')) { stage = STAGE[name] ?? 'writing'; onStage?.(stage); }
  };
  function fresh() {
    answers = ROWS.map(() => null);
    job = null;
    chosen = false;
    marked = 0;
    paint();
    begin('in');
  }
  const points = () => ROWS.filter((row, i) => answers[i] === row.right).length;
  const nextRow = () => answers.indexOf(null);
  const work = (row, option, byVisitor) => {
    job = { row, option, chosen: byVisitor };
    if (answers[row] !== null) { answers[row] = null; paint(); }
    begin('move');
  };

  const LENGTH = { in: 0.7, move: 0.42, write: 0.85, think: 0.25, key: 1.5, mark: 0.34, lift: 1.1, hold: 4.2, out: 0.9 };
  /** Move the story on by some seconds. */
  function play(passed) {
    const before = since;
    since += passed;
    const t = since / LENGTH[step];
    if (step === 'move') tip.lerpVectors(start, place(...hatch(job.row, job.option, 0)), smooth(t)).z += Math.sin(Math.min(1, t) * Math.PI) * 0.22;
    if (step === 'write') {
      const to = Math.min(1, t);
      scribble(c, job.row, job.option, Math.min(1, before / LENGTH.write), to);
      map.needsUpdate = true;
      tip.copy(place(...hatch(job.row, job.option, to)));
    }
    if (step === 'key' || step === 'in') tip.lerpVectors(start, REST, smooth(t * 1.6));
    const wait = step === 'think' && chosen ? 4 : LENGTH[step]; // leave visitors time for their own answers
    if (since < wait) return;
    if (step === 'in' || step === 'think') {
      const pick = picked.findIndex((option) => option !== null);
      const row = pick >= 0 ? pick : nextRow();
      if (row >= 0) work(row, picked[row] ?? ROWS[row].pen, pick >= 0);
      else begin('key');
    } else if (step === 'move') begin('write');
    else if (step === 'write') {
      answers[job.row] = job.option;
      if (job.chosen && picked[job.row] === job.option) picked[job.row] = null;
      chosen = job.chosen && picked.every((option) => option === null);
      begin('think');
      if (nextRow() < 0 && !chosen) since = LENGTH.think;
    } else if (step === 'key') begin('mark');
    else if (step === 'mark') {
      mark(c, marked, answers[marked] === ROWS[marked].right);
      marked += 1;
      map.needsUpdate = true;
      begin(marked < ROWS.length ? 'mark' : 'lift');
    } else if (step === 'lift') { score(c, points()); map.needsUpdate = true; begin('hold'); }
    else if (step === 'hold') begin('out');
    else fresh();
  }

  const pointer = new THREE.Vector2();
  const eased = new THREE.Vector2();
  let distance = 12;
  let lower = 0;
  function draw() {
    const t = since / LENGTH[step];
    const down = step === 'key' ? smooth(t) : step === 'mark' ? 1 : step === 'lift' ? 1 - smooth(t) : 0;
    key.visible = down > 0;
    key.position.lerpVectors(AWAY, new THREE.Vector3(0, 0, 0.02), down);
    key.rotation.set(0.55 * (1 - down), 0.3 * (1 - down), -0.5 * (1 - down));
    key.material.opacity = Math.min(1, down * 4);
    const gone = step === 'out' ? smooth(t) : 0; // lifted off the pile and away
    sheet.position.set(gone * 0.5, gone * 2, gone * 3);
    sheet.rotation.set(gone * 0.4, 0, gone * -0.15);
    sheet.material.opacity = 1 - smooth(gone * 1.3);
    sheet.castShadow = gone < 0.4;
    hold.position.copy(tip);

    const turn = -0.1 + eased.x * 0.07;
    const height = 1.02 - eased.y * 0.05;
    camera.position.set(Math.sin(turn) * Math.cos(height) * distance, Math.sin(height) * distance, Math.cos(turn) * Math.cos(height) * distance);
    camera.lookAt(0.15, 0, lower);
    renderer.render(scene, camera);
  }

  let frame = 0;
  let last = 0;
  let paused = false;
  let ended = false;
  let lost = false;
  let onScreen = true;
  function tick(now) {
    frame = requestAnimationFrame(tick);
    const passed = Math.min((now - last) / 1000, 0.05);
    last = now;
    eased.x += (pointer.x - eased.x) * passed * 2.5;
    eased.y += (pointer.y - eased.y) * passed * 2.5;
    play(passed);
    draw();
  }
  const go = () => {
    cancelAnimationFrame(frame);
    if (still || paused || ended || lost || !onScreen || document.hidden) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  function resize() {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // Far enough away for the whole sheet, in a tall or a wide box.
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const wide = window.innerWidth > 960; // the same width as in styles.css: words on the left, sheet on the right
    distance = Math.max(2.72 / half, (wide ? 4.9 : 2.25) / (half * camera.aspect));
    lower = wide ? 0.05 : 0.45;
    if (wide) camera.setViewOffset(w, h, -w * 0.205, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    draw();
  }

  // A visitor can pick the answers.
  const ray = new THREE.Raycaster();
  const spot = new THREE.Vector2();
  function bubbleAt(event) {
    if (!['in', 'move', 'write', 'think', 'hold'].includes(step) || paused || still) return null;
    const box = renderer.domElement.getBoundingClientRect();
    spot.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    ray.setFromCamera(spot, camera);
    const [hit] = ray.intersectObject(sheet);
    if (!hit) return null;
    const x = hit.uv.x * W;
    const y = (1 - hit.uv.y) * H;
    const row = ROWS.findIndex((_, i) => Math.abs(y - bubbleY(i)) < 62);
    const option = ROWS[0].options.findIndex((_, i) => x > bubbleX(i) - R - 22 && x < bubbleX(i) + 142);
    return row >= 0 && option >= 0 ? { row, option } : null;
  }
  const click = (event) => {
    const hit = bubbleAt(event);
    if (!hit) return;
    const { row, option } = hit;
    if (step === 'hold') { // a pick on a marked sheet goes on the next one
      picked[row] = option;
      begin('out');
      return;
    }
    const writing = step === 'write' && job.row === row;
    if (writing ? job.option === option : answers[row] === option) { picked[row] = null; return; }
    picked[row] = option;
    if (writing) { paint(); begin('think'); } // the half-filled bubble goes
    else if (step === 'move' && !job.chosen) begin('think');
    if (step === 'think') since = LENGTH.think;
    chosen = false;
  };
  const move = (event) => {
    if (event.pointerType !== 'mouse') return;
    pointer.set((event.clientX / window.innerWidth) * 2 - 1, (event.clientY / window.innerHeight) * 2 - 1);
    if (event.target === renderer.domElement) renderer.domElement.style.cursor = bubbleAt(event) ? 'pointer' : '';
  };
  const drop = (event) => { event.preventDefault(); lost = true; go(); onLost?.(true); };
  const restore = () => { lost = false; map.needsUpdate = true; draw(); go(); onLost?.(false); };
  renderer.domElement.addEventListener('click', click);
  renderer.domElement.addEventListener('webglcontextlost', drop);
  renderer.domElement.addEventListener('webglcontextrestored', restore);
  window.addEventListener('pointermove', move);
  document.addEventListener('visibilitychange', go);
  const sizes = new ResizeObserver(resize);
  sizes.observe(container);
  const views = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; go(); });
  views.observe(container);

  fresh();
  if (still) {
    answers = ROWS.map((row) => row.pen);
    paint();
    ROWS.forEach((row, i) => mark(c, i, answers[i] === row.right));
    score(c, points());
    begin('hold');
  }
  resize();
  go();

  return {
    setPaused(next) { paused = next; go(); },
    dispose() {
      ended = true;
      cancelAnimationFrame(frame);
      sizes.disconnect();
      views.disconnect();
      window.removeEventListener('pointermove', move);
      document.removeEventListener('visibilitychange', go);
      renderer.domElement.removeEventListener('webglcontextlost', drop);
      renderer.domElement.removeEventListener('webglcontextrestored', restore);
      scene.traverse((item) => {
        item.geometry?.dispose();
        item.material?.map?.dispose();
        item.material?.dispose();
      });
      lamp.shadow.map?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
