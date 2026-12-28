// Ofis oda resimlerini ve konumlarını üretir: npx electron scripts/rooms.mjs
// Çıktı depoya eklenir; uygulama çalışırken three kullanılmaz.
import { app, BrowserWindow, protocol } from 'electron';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const UNIT = 38; // 1x piksel / sahne birimi: büyük oda 280px listeli varsayılan pencereye sığar
const SPRITE = Math.round(UNIT * 1.5);
const SIZES = { small: 2, medium: 4, large: 6 }; // masa sütunu

// Bu işlev gizli pencerede çalışır; dışarıdaki değişkenlere erişemez.
async function draw(T, cols, UNIT, SPRITE) {
  T.ColorManagement.enabled = false;
  const R = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  R.outputColorSpace = T.LinearSRGBColorSpace;
  R.shadowMap.enabled = true;
  R.shadowMap.type = T.PCFShadowMap;
  R.setClearColor(0, 0);

  const scene = new T.Scene();
  const X0 = -3 * (cols - 2); // sütun başına oda sola 3 birim uzar
  const XC = X0 / 2;
  const WIDTH = 14 - X0;
  const fronts = []; // [masa, ağ]: karakterin önünde kalan parçalar
  const box = (x, y, z, w, h, d, color, emissive = 0) => {
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshLambertMaterial({ color, emissive }));
    m.position.set(x, y + h / 2, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  // Zemin, halılar, iki duvar
  box(XC, -.3, 0, WIDTH, .3, 10, '#8a6a55');
  for (let i = -6 + X0; i < 7; i++) box(i, 0, 0, .03, .004, 10, '#765844');
  box(4.4, 0, -2.8, 4.6, .03, 4, '#3f6b66');
  box(2.6, 0, 2.9, 6.4, .03, 3.2, '#8c4a3c');
  box(XC, 0, -5.1, WIDTH, 2.9, .2, '#6d7896');
  box(-7.1 + X0, 0, -.1, .2, 2.9, 10.2, '#5e6885');
  // Kapı ve cam
  box(-6.97 + X0, 0, 2.9, .06, 2.1, 1.3, '#7d5839');
  box(-6.9 + X0, 1, 3.35, .06, .12, .12, '#fac775');
  box(-2.4, .95, -4.97, 5.2, 1.6, .06, '#e6e8ec');
  box(-2.4, 1.05, -4.94, 5, 1.4, .06, '#6da7d8', '#24425c');
  box(-2.4, 1.05, -4.9, .07, 1.4, .05, '#e6e8ec');
  // Mola köşesi, kahve makinesi, bitkiler
  box(4.4, .03, -4.1, 3.2, .45, 1, '#b5654a');
  box(4.4, .03, -4.65, 3.2, 1.05, .3, '#97503a');
  box(2.75, .03, -4.1, .25, .75, 1.1, '#97503a');
  box(6.05, .03, -4.1, .25, .75, 1.1, '#97503a');
  box(4.4, .03, -2.4, 1.5, .4, .8, '#7d5839');
  box(4.6, .43, -2.4, .18, .18, .18, '#ffffff');
  box(1.5, 0, -4.6, .9, .9, .7, '#3c4254');
  box(1.5, .9, -4.6, .6, .7, .5, '#1a1d26');
  box(1.5, 1.3, -4.33, .3, .12, .04, '#d85a30', '#a03a18');
  const plant = (x, z) => { box(x, 0, z, .5, .45, .5, '#c98a62'); box(x, .45, z, .7, .6, .7, '#4d8f4a'); box(x + .1, 1, z - .05, .45, .5, .45, '#63a85c'); };
  plant(6.4, -.9);
  plant(-6.4 + X0, -4.4);
  plant(-6.4 + X0, 4.3);
  // Senin masan
  box(2.6, .8, 3.7, 3.6, .12, 1.1, '#6b4630');
  box(2.6, 0, 3.7, 3.3, .8, .8, '#573826');
  box(1.5, .92, 3.7, .7, .05, .5, '#e6e8ec');
  box(3.8, .92, 3.8, .2, .22, .2, '#d97757');
  const label = document.createElement('canvas');
  label.width = 320; label.height = 64;
  const g = label.getContext('2d');
  g.fillStyle = '#1a1d26'; g.fillRect(0, 0, 320, 64);
  g.fillStyle = '#f2f3f5'; g.font = '600 38px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('★ ★ ★', 160, 34);
  const plate = new T.Mesh(new T.PlaneGeometry(2, .4), new T.MeshBasicMaterial({ map: new T.CanvasTexture(label) }));
  plate.position.set(2.6, .42, 4.11);
  scene.add(plate);
  // Çalışma masaları: sütun 0 mola köşesine en yakın, her sütunda iki sıra
  const desks = [];
  for (let i = 0; i < cols * 2; i++) {
    const x = -1.9 - 3 * Math.floor(i / 2);
    const z = i % 2 ? 1.3 : -2.5;
    desks.push([x, z]);
    for (const m of [
      box(x, .8, z, 2.3, .1, .95, '#c8976a'),
      box(x, 0, z + .36, 2.2, .8, .08, '#a87850'),
      box(x - 1.05, 0, z, .08, .8, .8, '#a87850'),
      box(x + 1.05, 0, z, .08, .8, .8, '#a87850'),
      box(x - .6, .9, z - .1, .1, .2, .1, '#1a1d26'),
      box(x - .6, 1.05, z - .1, .95, .65, .07, '#1a1d26'),
    ]) fronts.push([i, m]);
    const screen = new T.Mesh(new T.PlaneGeometry(.85, .55), new T.MeshBasicMaterial({ color: '#11141b' }));
    screen.position.set(x - .6, 1.375, z - .06);
    scene.add(screen);
    fronts.push([i, screen]);
  }

  const sun = new T.DirectionalLight('#fff0d8', .75 * Math.PI);
  sun.position.set(6, 11, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 16, bottom: -16, far: 60 });
  scene.add(new T.AmbientLight('#ffffff', .62 * Math.PI), sun);

  // Kamera: onaylanan taslaktaki açı. Çerçeve, odanın ekran sınırlarına göre kurulur.
  const angle = 42 * Math.PI / 180;
  const cam = new T.OrthographicCamera(-1, 1, 1, -1, .1, 80);
  cam.position.set(XC + Math.cos(angle) * 17, 12, Math.sin(angle) * 17);
  cam.lookAt(XC, 1, 0);
  cam.updateMatrixWorld();
  const seen = [];
  for (const x of [-7.2 + X0, 7]) for (const y of [-.3, 2.9]) for (const z of [-5.2, 5]) seen.push(new T.Vector3(x, y, z).applyMatrix4(cam.matrixWorldInverse));
  const pad = .25;
  const left = Math.min(...seen.map((v) => v.x)) - pad, right = Math.max(...seen.map((v) => v.x)) + pad;
  const bottom = Math.min(...seen.map((v) => v.y)) - pad, top = Math.max(...seen.map((v) => v.y)) + pad;
  Object.assign(cam, { left, right, top, bottom });
  cam.updateProjectionMatrix();
  const width = Math.ceil((right - left) * UNIT), height = Math.ceil((top - bottom) * UNIT);
  const at = (x, y, z) => {
    const v = new T.Vector3(x, y, z).project(cam);
    return [Math.round((v.x + 1) * width / 2), Math.round((1 - v.y) * height / 2)];
  };

  const seat = ([x, z]) => at(x + .5, .7, z - .7);
  const map = {
    width, height, sprite: SPRITE,
    desks: desks.map(([x, z]) => ({
      seat: seat([x, z]),
      sign: at(x, .42, z + .41),
      screen: [at(x - 1.025, 1.65, z - .06), at(x - .175, 1.65, z - .06), at(x - .175, 1.1, z - .06), at(x - 1.025, 1.1, z - .06)],
    })),
    wait: [0, 1, 2, 3].map((k) => at(.2 + 2 * k, .04, 2.4)),
    lounge: [[3.6, .5, -3.9], [5.2, .5, -3.9], [2.9, .04, -1.6], [5.9, .04, -1.6]].map((p) => at(...p)),
    window: [-4.2, -2.4, -.6].map((x) => at(x, 1.3, -4.86)),
    door: at(-6.3 + X0, 0, 2.9),
    boss: at(2.6, .92, 4.1),
  };

  const images = {};
  const shoot = (layer) => {
    for (const x of [1, 2]) {
      R.setSize(width * x, height * x, false);
      R.render(scene, cam);
      images[`${layer}@${x}x`] = R.domElement.toDataURL('image/webp', .9).split(',')[1];
    }
  };
  shoot('back');

  // Ön katman yalnızca masalardır. Uzaktaki bir masanın, yakındaki oturanı örtmediği piksel piksel denetlenir.
  const meshes = scene.children.filter((o) => o.isMesh);
  const depth = ([x, z]) => Math.cos(angle) * x + Math.sin(angle) * z;
  const pixels = document.createElement('canvas');
  pixels.width = width; pixels.height = height;
  const px = pixels.getContext('2d', { willReadFrequently: true });
  let covered = 0;
  R.setSize(width, height, false);
  desks.forEach((desk) => {
    for (const m of meshes) m.visible = fronts.some(([i, f]) => f === m && depth(desks[i]) < depth(desk));
    R.render(scene, cam);
    px.clearRect(0, 0, width, height);
    px.drawImage(R.domElement, 0, 0);
    const [sx, sy] = seat(desk);
    const data = px.getImageData(sx - SPRITE / 2, sy - SPRITE * .75, SPRITE, SPRITE * .75).data;
    for (let k = 3; k < data.length; k += 4) if (data[k] > 40) covered++;
  });
  for (const m of meshes) m.visible = fronts.some(([, f]) => f === m);
  shoot('front');
  R.dispose();
  R.forceContextLoss();
  return { map, images, covered };
}

const FILES = {
  '/': ['text/html', () => '<!doctype html><meta charset="utf-8">'],
  '/three.module.js': ['text/javascript', () => readFileSync('node_modules/three/build/three.module.js')],
  '/three.core.js': ['text/javascript', () => readFileSync('node_modules/three/build/three.core.js')],
};
protocol.registerSchemesAsPrivileged([{ scheme: 'gen', privileges: { standard: true, secure: true } }]);

// Üst düzey await, ESM ana süreçte ready olayını kilitler.
void app.whenReady().then(async () => {
  protocol.handle('gen', (request) => {
    const file = FILES[new URL(request.url).pathname];
    return file ? new Response(file[1](), { headers: { 'Content-Type': file[0] } }) : new Response(null, { status: 404 });
  });
  const window = new BrowserWindow({ show: false });
  try {
    await window.loadURL('gen://rooms/');
    mkdirSync('src/renderer/office', { recursive: true });
    const rooms = {};
    for (const [name, cols] of Object.entries(SIZES)) {
      const { map, images, covered } = await window.webContents.executeJavaScript(
        `import('gen://rooms/three.module.js').then((T) => (${draw})(T, ${cols}, ${UNIT}, ${SPRITE}))`,
      );
      if (covered) throw new Error(`${name}: uzak masa yakındaki karakterin ${covered} pikselini örtüyor`);
      rooms[name] = map;
      for (const [file, data] of Object.entries(images)) {
        const bytes = Buffer.from(data, 'base64');
        writeFileSync(`src/renderer/office/${name}-${file}.webp`, bytes);
        console.log(name, file, `${map.width}x${map.height}`, Math.round(bytes.length / 1024), 'KB');
      }
    }
    writeFileSync('src/renderer/rooms.ts', `// scripts/rooms.mjs üretir; elle düzenlenmez. Noktalar 1x pikseldir, karakterin alt ortasını gösterir.
  import type { Room } from './layout.ts';

  export type Point = readonly [number, number];
  export interface Desk { seat: Point; sign: Point; screen: readonly [Point, Point, Point, Point] }
  export interface RoomMap { width: number; height: number; sprite: number; desks: readonly Desk[]; wait: readonly Point[]; lounge: readonly Point[]; window: readonly Point[]; door: Point; boss: Point }

  export const ROOMS: Record<Room, RoomMap> = ${JSON.stringify(rooms)};
  `);
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
