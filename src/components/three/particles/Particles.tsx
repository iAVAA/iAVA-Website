import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { noiseGLSL } from "../gray-matter/noise.glsl";

const COUNT = 48_000;

function sphere(out: Float32Array) {
  for (let i = 0; i < COUNT; i++) {
    const u = Math.random() * 2 - 1;
    const a = Math.random() * Math.PI * 2;
    const r = 2.2 * Math.cbrt(0.85 + Math.random() * 0.15);
    const s = Math.sqrt(1 - u * u);
    out.set([r * s * Math.cos(a), r * u, r * s * Math.sin(a)], i * 3);
  }
}

function torusKnot(out: Float32Array) {
  for (let i = 0; i < COUNT; i++) {
    const t = (i / COUNT) * Math.PI * 2 * 1;
    const p = 2;
    const q = 3;
    const r = 1.4 + 0.55 * Math.cos(q * t);
    const c = new THREE.Vector3(r * Math.cos(p * t), r * Math.sin(p * t), 0.55 * Math.sin(q * t));
    const j = new THREE.Vector3().randomDirection().multiplyScalar(0.28 * Math.random());
    out.set([c.x + j.x, c.y + j.y, c.z + j.z], i * 3);
  }
}

/** Sample filled pixels of text drawn on a 2D canvas. */
function text(out: Float32Array, word: string) {
  const w = 512;
  const h = 200;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d");
  if (!ctx) return sphere(out);
  ctx.fillStyle = "#fff";
  ctx.font = "900 150px 'Archivo Variable', Arial Black, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(word, w / 2, h / 2 + 8);
  const data = ctx.getImageData(0, 0, w, h).data;
  const pts: number[] = [];
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2) if ((data[(y * w + x) * 4 + 3] ?? 0) > 128) pts.push(x, y);
  for (let i = 0; i < COUNT; i++) {
    const k = Math.floor(Math.random() * (pts.length / 2)) * 2;
    const x = ((pts[k] ?? 0) / w - 0.5) * 6.4 + (Math.random() - 0.5) * 0.02;
    const y = -((pts[k + 1] ?? 0) / h - 0.5) * 2.5;
    out.set([x, y, (Math.random() - 0.5) * 0.35], i * 3);
  }
}

const vertex = /* glsl */ `
uniform float uTime; uniform float uMix; uniform vec3 uPointer; uniform float uPixel;
attribute vec3 aFrom; attribute vec3 aTo; attribute float aSeed;
varying float vGlow;
${noiseGLSL}
vec3 curl(vec3 p){
  float e = 0.1;
  vec3 dx = vec3(e,0,0), dy = vec3(0,e,0), dz = vec3(0,0,e);
  float x = snoise(p+dy) - snoise(p-dy) - snoise(p+dz) + snoise(p-dz);
  float y = snoise(p+dz) - snoise(p-dz) - snoise(p+dx) + snoise(p-dx);
  float z = snoise(p+dx) - snoise(p-dx) - snoise(p+dy) + snoise(p-dy);
  return vec3(x,y,z) / (2.0*e);
}
void main(){
  float t = smoothstep(0.0, 1.0, clamp(uMix * 1.4 - aSeed * 0.4, 0.0, 1.0));
  vec3 p = mix(aFrom, aTo, t);
  // In flight particles ride a curl-noise current; at rest they only breathe.
  float flight = sin(t * 3.14159);
  p += curl(p * 0.35 + uTime * 0.08 + aSeed) * (0.04 + flight * 0.9);
  vec3 toP = p - uPointer;
  float d = length(toP);
  p += normalize(toP) * smoothstep(1.4, 0.0, d) * 0.7;
  vGlow = smoothstep(1.6, 0.0, d) + flight * 0.6;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uPixel * (1.0 + aSeed) * (8.0 / -mv.z);
}`;

const fragment = /* glsl */ `
varying float vGlow;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.15, length(c));
  vec3 silver = vec3(0.78, 0.80, 0.83);
  vec3 tally = vec3(1.0, 0.35, 0.24);
  gl_FragColor = vec4(mix(silver, tally, clamp(vGlow, 0.0, 1.0)), a * 0.5);
}`;

/** 48k particles morphing sphere → torus knot → "iAVA", flowing through curl noise on the GPU. */
export default function Particles({ word = "iAVA" }: { word?: string }) {
  const shapes = useMemo(() => {
    const s = [
      new Float32Array(COUNT * 3),
      new Float32Array(COUNT * 3),
      new Float32Array(COUNT * 3),
    ] as const;
    sphere(s[0]);
    torusKnot(s[1]);
    text(s[2], word);
    return s;
  }, [word]);

  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const seeds = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) seeds[i] = Math.random();
    g.setAttribute("position", new THREE.BufferAttribute(shapes[0].slice(), 3));
    g.setAttribute("aFrom", new THREE.BufferAttribute(shapes[0].slice(), 3));
    g.setAttribute("aTo", new THREE.BufferAttribute(shapes[1].slice(), 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 6);
    return g;
  }, [shapes]);
  useEffect(() => () => geo.dispose(), [geo]);

  const dpr = useThree((s) => s.viewport.dpr);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uMix: { value: 0 },
      uPointer: { value: new THREE.Vector3(0, 0, 50) },
      uPixel: { value: 1.25 * dpr },
    }),
    [dpr],
  );

  const stage = useRef({ from: 0, to: 1, clock: 0 });
  const points = useRef<THREE.Points>(null);
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), []);
  const hit = useMemo(() => new THREE.Vector3(), []);

  const advance = () => {
    const s = stage.current;
    const from = s.to;
    const to = (s.to + 1) % 3;
    (geo.getAttribute("aFrom") as THREE.BufferAttribute).set(
      shapes[from] as Float32Array,
    ).needsUpdate = true;
    (geo.getAttribute("aTo") as THREE.BufferAttribute).set(shapes[to] as Float32Array).needsUpdate =
      true;
    stage.current = { from, to, clock: 0 };
  };

  useFrame((state, dt) => {
    const s = stage.current;
    s.clock += dt;
    uniforms.uTime.value += dt;
    uniforms.uMix.value = Math.min(1, s.clock / 2.6);
    if (s.clock > 6.5) advance();
    state.raycaster.setFromCamera(state.pointer, state.camera);
    if (state.raycaster.ray.intersectPlane(plane, hit)) uniforms.uPointer.value.lerp(hit, 0.2);
    if (points.current) points.current.rotation.y = Math.sin(uniforms.uTime.value * 0.15) * 0.35;
  });

  return (
    <>
      <color attach="background" args={["#2b2422"]} />
      <points ref={points} geometry={geo} onClick={advance}>
        <shaderMaterial
          vertexShader={vertex}
          fragmentShader={fragment}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </>
  );
}
