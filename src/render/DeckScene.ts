import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { beamRadius } from '../sim/optics.ts';
import { PARAMS } from '../sim/params.ts';
import { C } from '../ui/theme.ts';
import type { Topology } from '../worker/protocol.ts';

const FLASH_TAU = 45; // ms reales
const SCALE = 10; // unidades de escena por mm
const { optics, network } = PARAMS;
const TOP = network.size.depth / 2; // la cara superior del parche, con y hacia arriba

/** Escena imperativa: React solo la crea y la destruye. */
export class DeckScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  private readonly controls: OrbitControls;
  private readonly observer: ResizeObserver;
  private readonly beam: THREE.ShaderMaterial;
  private readonly tip: THREE.MeshBasicMaterial;
  private cells: THREE.InstancedMesh | null = null;
  private lines: THREE.LineSegments | null = null;
  private topo: Topology | null = null;
  private flash = new Float32Array(0);
  private raf = 0;
  private last = performance.now();
  /** irradiancia mostrada; se suaviza para que los pulsos cortos sean visibles */
  private shown = 0;
  private readonly color = new THREE.Color();
  private readonly base = { e: new THREE.Color('#3E4C5C'), i: new THREE.Color('#0F6B7A') };
  private readonly lit = { e: new THREE.Color('#FFFFFF'), i: new THREE.Color(C.cyan) };
  private readonly read: () => { I: number; amber: boolean };
  private readonly host: HTMLElement;

  constructor(host: HTMLElement, read: () => { I: number; amber: boolean }) {
    this.host = host;
    this.read = read;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.setClearColor(C.bg);
    host.append(this.renderer.domElement);
    this.camera.position.set(8, 4.6, 10.5);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 30;
    this.controls.target.set(0, 0.6, 0);

    const box = new THREE.BoxGeometry(network.size.x * SCALE, network.size.depth * SCALE, network.size.y * SCALE);
    this.scene.add(new THREE.LineSegments(new THREE.EdgesGeometry(box),
      new THREE.LineBasicMaterial({ color: C.line })));
    box.dispose();

    // Fibra: el radio y la separación son los del modelo óptico.
    const r = optics.fiberRadius * SCALE;
    const tipY = (TOP + optics.tipGap) * SCALE;
    const length = 5;
    const body = new THREE.CylinderGeometry(r, r, length, 32, 1, true);
    const fiber = new THREE.Mesh(body, new THREE.MeshBasicMaterial({
      color: '#2A3A4A', transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    fiber.position.y = tipY + length / 2;
    const rim = new THREE.LineSegments(new THREE.EdgesGeometry(body, 40),
      new THREE.LineBasicMaterial({ color: C.dim }));
    rim.position.copy(fiber.position);
    this.tip = new THREE.MeshBasicMaterial({ color: C.cyan, transparent: true, side: THREE.DoubleSide });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 32), this.tip);
    disc.rotation.x = Math.PI / 2;
    disc.position.y = tipY;
    this.scene.add(fiber, rim, disc);

    // Cono de luz: misma apertura (NA) y atenuación axial que src/sim/optics.ts.
    const depth = network.size.depth + optics.tipGap;
    const cone = new THREE.CylinderGeometry(r, beamRadius(depth, optics) * SCALE, depth * SCALE, 48, 24, true);
    const rho = optics.fiberRadius * Math.sqrt((optics.nTissue / optics.NA) ** 2 - 1);
    this.beam = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: {
        uI: { value: 0 }, uColor: { value: new THREE.Color(C.cyan) },
        uRho: { value: rho }, uS: { value: optics.scatter }, uDepth: { value: depth },
      },
      vertexShader: `varying float vZ; varying vec3 vN; varying vec3 vV; uniform float uDepth;
        void main() { vZ = (1.0 - uv.y) * uDepth; vec4 p = modelViewMatrix * vec4(position, 1.0);
          vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }`,
      // La raíz cúbica comprime el rango: la irradiancia cae ~25 veces en el parche.
      fragmentShader: `varying float vZ; varying vec3 vN; varying vec3 vV;
        uniform float uI, uRho, uS; uniform vec3 uColor;
        void main() { float T = uRho * uRho / ((uS * vZ + 1.0) * (vZ + uRho) * (vZ + uRho));
          float face = abs(dot(normalize(vN), normalize(vV)));
          gl_FragColor = vec4(uColor, 0.42 * pow(uI * T, 0.3333) * (0.25 + 0.75 * face)); }`,
    });
    const mesh = new THREE.Mesh(cone, this.beam);
    mesh.position.y = tipY - (depth * SCALE) / 2;
    this.scene.add(mesh);

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
    this.raf = requestAnimationFrame(this.frame);
  }

  setTopology(t: Topology): void {
    for (const o of [this.cells, this.lines]) {
      if (!o) continue;
      this.scene.remove(o);
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    this.cells?.dispose();
    this.topo = t;
    this.flash = new Float32Array(t.n);
    const at = (i: number) => new THREE.Vector3(
      t.pos[3 * i]! * SCALE, (TOP - t.pos[3 * i + 2]!) * SCALE, t.pos[3 * i + 1]! * SCALE);
    this.cells = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.085, 2), new THREE.MeshBasicMaterial(), t.n);
    const m = new THREE.Matrix4();
    for (let i = 0; i < t.n; i++) {
      const p = at(i);
      this.cells.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z));
      this.cells.setColorAt(i, i < t.nE ? this.base.e : this.base.i);
    }
    const pts = new Float32Array(t.edges.length * 3);
    for (let k = 0; k < t.edges.length; k++) at(t.edges[k]!).toArray(pts, 3 * k);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pts.length), 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.scene.add(this.cells, this.lines);
  }

  spike(id: number): void {
    if (id < this.flash.length) this.flash[id] = 1;
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(100, now - this.last);
    this.last = now;
    const { I, amber } = this.read();
    this.shown = Math.max(I, this.shown * Math.exp(-dt / 60));
    const level = this.shown / optics.Imax;
    this.beam.uniforms.uI!.value = level;
    (this.beam.uniforms.uColor!.value as THREE.Color).set(amber ? C.amber : C.cyan);
    this.tip.color.set(amber ? C.amber : C.cyan);
    this.tip.opacity = 0.08 + 0.92 * Math.sqrt(level);
    this.paint(Math.exp(-dt / FLASH_TAU));
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  private paint(decay: number): void {
    const { topo: t, cells, lines, flash, color } = this;
    if (!t || !cells || !lines) return;
    for (let i = 0; i < t.n; i++) {
      const k = i < t.nE ? 'e' : 'i';
      cells.setColorAt(i, color.copy(this.base[k]).lerp(this.lit[k], flash[i]!));
    }
    cells.instanceColor!.needsUpdate = true;
    const attr = lines.geometry.getAttribute('color') as THREE.BufferAttribute;
    const rgb = attr.array as Float32Array;
    for (let e = 0; e < t.edges.length; e += 2) {
      // Cada arista se ilumina con su neurona presináptica y se apaga hacia la diana.
      const pre = t.edges[e]!;
      const c = pre < t.nE ? this.lit.e : this.lit.i;
      const a = 0.003 + 0.045 * flash[pre]! ** 2;
      const o = 3 * e;
      rgb[o] = c.r * a; rgb[o + 1] = c.g * a; rgb[o + 2] = c.b * a;
      rgb[o + 3] = c.r * a * 0.3; rgb[o + 4] = c.g * a * 0.3; rgb[o + 5] = c.b * a * 0.3;
    }
    attr.needsUpdate = true;
    for (let i = 0; i < flash.length; i++) flash[i]! *= decay;
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.controls.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
