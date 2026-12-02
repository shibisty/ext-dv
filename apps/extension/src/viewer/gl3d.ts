// WebGL layer of the 3D view: the level mesh, shaded by height and light, with the radar images laid on floors.

import type { LevelMesh } from './level';

export interface GlOverview { img: TexImageSource; posX: number; posY: number; scale: number; w: number; h: number; zMin: number; zMax: number }

const VS = `
attribute vec3 aPos; attribute vec3 aNrm;
uniform mat4 uVP;
varying vec3 vPos; varying vec3 vNrm;
void main(){ vPos = aPos; vNrm = aNrm; gl_Position = uVP * vec4(aPos, 1.0); }`;

const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vPos; varying vec3 vNrm;
uniform float uPass; uniform float uAlpha; uniform vec3 uEye; uniform vec4 uCut;
uniform vec2 uZ; uniform vec3 uLo; uniform vec3 uHi; uniform vec3 uLight;
uniform sampler2D uT0; uniform sampler2D uT1; uniform vec4 uP0; uniform vec4 uP1; uniform vec4 uZr; uniform vec2 uUse;
uniform vec3 uBCS; uniform float uOvAmt; uniform float uClip;
vec3 bcs(vec3 c){
  c *= uBCS.x;
  c = (c - 0.5) * uBCS.y + 0.5;
  float g = dot(c, vec3(0.299, 0.587, 0.114));
  return mix(vec3(g), c, uBCS.z);
}
void main(){
  // cut-away: everything above the chosen height is not drawn (roofs over the followed player)
  if (vPos.z > uClip) discard;
  vec3 n = normalize(vNrm);
  // x-ray: pass 1 draws floors and ceilings, pass 2 the walls, see-through
  bool wall = abs(n.z) < 0.55;
  if (uPass > 0.5 && uPass < 1.5 && wall) discard;
  if (uPass > 1.5 && !wall) discard;
  // what stands between the camera and the followed player is cut out (a cone narrowing to the camera)
  if (uCut.w > 0.0) {
    vec3 d = uCut.xyz - uEye;
    float tt = dot(vPos - uEye, d) / dot(d, d);
    if (tt > 0.0 && tt < uCut.w) {
      float r = mix(30.0, 110.0, tt / uCut.w);
      if (distance(vPos, uEye + d * tt) < r) discard;
    }
  }
  float h = clamp((vPos.z - uZ.x) / max(1.0, uZ.y - uZ.x), 0.0, 1.0);
  vec3 col = mix(uLo, uHi, h);
  // radar image on floors: layer 0 or 1 by height
  if (n.z > 0.55 && uOvAmt > 0.0) {
    vec4 t = vec4(0.0);
    if (uUse.y > 0.5 && vPos.z >= uZr.z && vPos.z < uZr.w) {
      vec2 uv = vec2((vPos.x - uP1.x) / uP1.z, (uP1.y - vPos.y) / uP1.w);
      if (uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0) t = texture2D(uT1, uv);
    } else if (uUse.x > 0.5) {
      vec2 uv = vec2((vPos.x - uP0.x) / uP0.z, (uP0.y - vPos.y) / uP0.w);
      if (uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0) t = texture2D(uT0, uv);
    }
    col = mix(col, t.rgb, t.a * uOvAmt);
  }
  float l = 0.45 + 0.55 * max(dot(n, uLight), 0.0) + 0.15 * n.z;
  float a = uPass > 1.5 ? uAlpha : 1.0;
  gl_FragColor = vec4(bcs(col * l) * a, a);
}`;

// players as capsules the size of their hitbox: a unit sphere split at the equator, the top half lifted
const CVS = `
attribute vec3 aPos; attribute float aUp;
uniform mat4 uVP; uniform vec4 uC; uniform float uH;
varying vec3 vN;
void main(){
  vec3 p = aPos * uC.w;
  p.z += aUp > 0.5 ? uH - uC.w : uC.w;
  vN = aPos;
  gl_Position = uVP * vec4(p + uC.xyz, 1.0);
}`;
const CFS = `
precision mediump float;
varying vec3 vN; uniform vec4 uCol; uniform vec3 uLight;
void main(){
  vec3 n = normalize(vN);
  float l = 0.55 + 0.45 * max(dot(n, uLight), 0.0);
  gl_FragColor = vec4(uCol.rgb * l * uCol.a, uCol.a);
}`;

/** a player capsule: feet position, height, radius, color 0..1 */
export interface Actor { x: number; y: number; z: number; h: number; r: number; col: number[]; sel?: boolean }

function capsuleMesh(): { pos: Float32Array<ArrayBuffer>; up: Float32Array<ArrayBuffer>; idx: Uint16Array<ArrayBuffer> } {
  const LON = 16, LAT = 6;
  const pos: number[] = [], up: number[] = [], idx: number[] = [];
  const rings: [number, number][] = [];
  for (let i = 0; i <= LAT; i++) rings.push([-90 + (90 * i) / LAT, 0]);
  for (let i = 0; i <= LAT; i++) rings.push([(90 * i) / LAT, 1]);
  for (const [lat, u] of rings) {
    const a = (lat * Math.PI) / 180;
    for (let j = 0; j < LON; j++) {
      const b = (j / LON) * Math.PI * 2;
      pos.push(Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a));
      up.push(u);
    }
  }
  for (let r = 0; r < rings.length - 1; r++) for (let j = 0; j < LON; j++) {
    const a = r * LON + j, b = r * LON + ((j + 1) % LON), c = a + LON, d = b + LON;
    idx.push(a, b, d, a, d, c);
  }
  return { pos: Float32Array.from(pos), up: Float32Array.from(up), idx: Uint16Array.from(idx) };
}

export class Gl3d {
  readonly canvas: HTMLCanvasElement;
  private gl!: WebGLRenderingContext;
  private prog!: WebGLProgram;
  private buf: { pos: WebGLBuffer; nrm: WebGLBuffer; count: number } | null = null;
  private tex: (WebGLTexture | null)[] = [null, null];
  private ov: (GlOverview | null)[] = [null, null];
  private ovList: GlOverview[] = [];
  mesh: LevelMesh | null = null;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private cprog!: WebGLProgram;
  private cloc: Record<string, WebGLUniformLocation | null> = {};
  private cap!: { pos: WebGLBuffer; up: WebGLBuffer; idx: WebGLBuffer; n: number };
  /** the GPU dropped the context (driver reset, too many contexts, GPU process crash); drawing waits for the restore */
  lost = false;
  /** called when the context is lost or comes back */
  onState: (lost: boolean) => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    let why = '';
    const onErr = (e: Event) => { why = (e as WebGLContextEvent).statusMessage || why; };
    canvas.addEventListener('webglcontextcreationerror', onErr);
    // the nicest context first, then plainer ones (some drivers refuse antialiasing)
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, failIfMajorPerformanceCaveat: false })
      ?? canvas.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: true })
      ?? (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    canvas.removeEventListener('webglcontextcreationerror', onErr);
    if (!gl) throw new Error(why || 'no WebGL context (disabled or blocked by the browser)');
    if (gl.isContextLost()) throw new Error('the WebGL context is lost (the browser may block 3D after a GPU problem; restart the browser)');
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.onState(true); });
    canvas.addEventListener('webglcontextrestored', () => {
      try {
        this.init();
        this.lost = false;
        const m = this.mesh; this.buf = null; this.setMesh(m);
        this.tex = [null, null]; this.setOverviews(this.ovList);
        this.onState(false);
      } catch { /* stays lost */ }
    });
    this.init();
  }

  /** programs and the capsule mesh (again after a context restore) */
  private init(): void {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`shader: ${gl.getShaderInfoLog(s) ?? '?'}`);
      return s;
    };
    const link = (vs: string, fs: string) => {
      const p = gl.createProgram()!;
      gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`link: ${gl.getProgramInfoLog(p) ?? '?'}`);
      return p;
    };
    const p = link(VS, FS);
    this.prog = p;
    for (const n of ['uVP', 'uZ', 'uLo', 'uHi', 'uLight', 'uT0', 'uT1', 'uP0', 'uP1', 'uZr', 'uUse', 'uBCS', 'uOvAmt', 'uClip', 'uPass', 'uAlpha', 'uEye', 'uCut']) this.loc[n] = gl.getUniformLocation(p, n);
    this.cprog = link(CVS, CFS);
    for (const n of ['uVP', 'uC', 'uH', 'uCol', 'uLight']) this.cloc[n] = gl.getUniformLocation(this.cprog, n);
    const m = capsuleMesh();
    const mk = (target: number, data: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>) => { const b = gl.createBuffer()!; gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
    this.cap = { pos: mk(gl.ARRAY_BUFFER, m.pos), up: mk(gl.ARRAY_BUFFER, m.up), idx: mk(gl.ELEMENT_ARRAY_BUFFER, m.idx), n: m.idx.length };
  }

  setMesh(m: LevelMesh | null): void {
    const gl = this.gl;
    this.mesh = m;
    if (this.lost) return;
    if (this.buf) { gl.deleteBuffer(this.buf.pos); gl.deleteBuffer(this.buf.nrm); this.buf = null; }
    if (!m || !m.pos.length) return;
    const pos = gl.createBuffer()!, nrm = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, pos); gl.bufferData(gl.ARRAY_BUFFER, m.pos, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, nrm); gl.bufferData(gl.ARRAY_BUFFER, m.nrm, gl.STATIC_DRAW);
    this.buf = { pos, nrm, count: m.pos.length / 3 };
  }

  /** up to two radar images: [main, lower level] */
  setOverviews(list: GlOverview[]): void {
    const gl = this.gl;
    this.ovList = list;
    if (this.lost) return;
    for (let i = 0; i < 2; i++) {
      if (this.tex[i]) { gl.deleteTexture(this.tex[i]!); this.tex[i] = null; }
      const o = list[i] ?? null;
      this.ov[i] = o;
      if (!o) continue;
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, o.img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.tex[i] = t;
    }
  }

  draw(vp: Float32Array, w: number, h: number, dpr: number, o: {
    lo: number[]; hi: number[]; bg: number[]; bright: number; contrast: number; sat: number; overview: boolean; clip: number; cull: boolean;
    /** walls drawn see-through with this opacity (0 = off) */
    xray?: number;
    /** camera position and the followed player: walls between them are cut out */
    eye?: number[]; cut?: number[] | null;
    actors?: Actor[];
    /** draw the hidden parts of players faintly (off in first person) */
    ghosts?: boolean;
  }): void {
    const gl = this.gl, c = this.canvas;
    if (this.lost || gl.isContextLost()) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    gl.viewport(0, 0, c.width, c.height);
    gl.clearColor(o.bg[0]!, o.bg[1]!, o.bg[2]!, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!this.buf || !this.mesh) { this.drawActors(vp, o.actors ?? [], o.ghosts !== false); return; }
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    // faces seen from behind (the outer walls of the level from outside) are not drawn
    if (o.cull) { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); } else gl.disable(gl.CULL_FACE);
    gl.useProgram(this.prog);
    const L = this.loc;
    gl.uniformMatrix4fv(L.uVP!, false, vp);
    gl.uniform2f(L.uZ!, this.mesh.min[2], this.mesh.max[2]);
    gl.uniform3fv(L.uLo!, o.lo); gl.uniform3fv(L.uHi!, o.hi);
    const ld = [0.35, 0.25, 0.9], ll = Math.hypot(...ld);
    gl.uniform3f(L.uLight!, ld[0]! / ll, ld[1]! / ll, ld[2]! / ll);
    gl.uniform3f(L.uBCS!, o.bright, o.contrast, o.sat);
    gl.uniform1f(L.uOvAmt!, o.overview ? 0.9 : 0);
    gl.uniform1f(L.uClip!, o.clip);
    const eye = o.eye ?? [0, 0, 0];
    gl.uniform3f(L.uEye!, eye[0]!, eye[1]!, eye[2]!);
    if (o.cut) {
      // keep 48 units in front of the player: the floor and walls they touch stay
      const len = Math.hypot(o.cut[0]! - eye[0]!, o.cut[1]! - eye[1]!, o.cut[2]! - eye[2]!);
      gl.uniform4f(L.uCut!, o.cut[0]!, o.cut[1]!, o.cut[2]!, Math.max(0, 1 - 48 / Math.max(1, len)));
    } else gl.uniform4f(L.uCut!, 0, 0, 0, 0);
    const xray = o.xray ?? 0;
    gl.uniform1f(L.uAlpha!, xray);
    const P = (ov: GlOverview | null) => (ov ? [ov.posX, ov.posY, ov.w * ov.scale, ov.h * ov.scale] : [0, 0, 1, 1]);
    gl.uniform4fv(L.uP0!, P(this.ov[0]!)); gl.uniform4fv(L.uP1!, P(this.ov[1]!));
    gl.uniform4f(L.uZr!, this.ov[0]?.zMin ?? -1e9, this.ov[0]?.zMax ?? 1e9, this.ov[1]?.zMin ?? -1e9, this.ov[1]?.zMax ?? -1e9);
    gl.uniform2f(L.uUse!, this.ov[0] ? 1 : 0, this.ov[1] ? 1 : 0);
    for (let i = 0; i < 2; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.tex[i] ?? null); }
    gl.uniform1i(L.uT0!, 0); gl.uniform1i(L.uT1!, 1);
    const ap = gl.getAttribLocation(this.prog, 'aPos'), an = gl.getAttribLocation(this.prog, 'aNrm');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.pos); gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.nrm); gl.enableVertexAttribArray(an); gl.vertexAttribPointer(an, 3, gl.FLOAT, false, 0, 0);
    if (!xray) {
      gl.uniform1f(L.uPass!, 0);
      gl.drawArrays(gl.TRIANGLES, 0, this.buf.count);
      this.drawActors(vp, o.actors ?? [], o.ghosts !== false);
      return;
    }
    // x-ray: solid floors, then players, then walls blended over them without hiding what is behind
    gl.uniform1f(L.uPass!, 1);
    gl.drawArrays(gl.TRIANGLES, 0, this.buf.count);
    this.drawActors(vp, o.actors ?? [], o.ghosts !== false);
    gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.pos); gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.nrm); gl.enableVertexAttribArray(an); gl.vertexAttribPointer(an, 3, gl.FLOAT, false, 0, 0);
    gl.uniform1f(L.uPass!, 2);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, this.buf.count);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  /** player capsules: solid where visible, faint where hidden behind walls */
  private drawActors(vp: Float32Array, list: Actor[], ghosts = true): void {
    if (!list.length) return;
    const gl = this.gl, L = this.cloc;
    gl.useProgram(this.cprog);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    gl.uniformMatrix4fv(L.uVP!, false, vp);
    const ld = [0.35, 0.25, 0.9], ll = Math.hypot(...ld);
    gl.uniform3f(L.uLight!, ld[0]! / ll, ld[1]! / ll, ld[2]! / ll);
    const ap = gl.getAttribLocation(this.cprog, 'aPos'), au = gl.getAttribLocation(this.cprog, 'aUp');
    // the level program may have left its normals attribute on: only ours are used here
    for (let i = 0; i < 4; i++) if (i !== ap && i !== au) gl.disableVertexAttribArray(i);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cap.pos); gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cap.up); gl.enableVertexAttribArray(au); gl.vertexAttribPointer(au, 1, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.cap.idx);
    const one = (a: Actor, alpha: number) => {
      gl.uniform4f(L.uC!, a.x, a.y, a.z, a.r);
      gl.uniform1f(L.uH!, Math.max(a.h, a.r * 2));
      const k = a.sel ? 1.25 : 1;
      gl.uniform4f(L.uCol!, Math.min(1, a.col[0]! * k), Math.min(1, a.col[1]! * k), Math.min(1, a.col[2]! * k), alpha);
      gl.drawElements(gl.TRIANGLES, this.cap.n, gl.UNSIGNED_SHORT, 0);
    };
    gl.disable(gl.BLEND);
    gl.depthFunc(gl.LEQUAL);
    for (const a of list) one(a, 1);
    if (!ghosts) { gl.disableVertexAttribArray(au); return; }
    // hidden parts: drawn where something nearer is in front
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.depthFunc(gl.GREATER);
    for (const a of list) one(a, 0.32);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(au);
  }
}

// ---------- matrices (column-major, as WebGL wants) ----------
export function perspective(fovy: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}

export function lookAt(eye: number[], at: number[], up: number[]): Float32Array {
  let zx = eye[0]! - at[0]!, zy = eye[1]! - at[1]!, zz = eye[2]! - at[2]!;
  let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
  let xx = up[1]! * zz - up[2]! * zy, xy = up[2]! * zx - up[0]! * zz, xz = up[0]! * zy - up[1]! * zx;
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * eye[0]! + xy * eye[1]! + xz * eye[2]!), -(yx * eye[0]! + yy * eye[1]! + yz * eye[2]!), -(zx * eye[0]! + zy * eye[1]! + zz * eye[2]!), 1]);
}

export function mul(a: Float32Array, b: Float32Array): Float32Array {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!;
    o[c * 4 + r] = s;
  }
  return o;
}
