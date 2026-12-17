import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import StudioLights from "../shared/StudioLights";
import { noiseGLSL } from "./noise.glsl";

interface Props {
  /** 0..1 how much the surface boils. */
  energy?: number | undefined;
  scale?: number | undefined;
}

/**
 * A chrome "gray matter" blob: a sphere displaced along its normal by ridged simplex noise.
 * Normals are rebuilt in the vertex shader from two tangent samples, so lighting follows
 * the folds without a normal map. Drag to spin it; it keeps its momentum.
 */
export function GrayMatterMesh({ energy = 1, scale = 1 }: Props) {
  const mesh = useRef<THREE.Mesh>(null);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uAmp: { value: 0.2 },
      uFreq: { value: 1.6 },
      uPointer: { value: new THREE.Vector3(0, 0, 10) },
      uPress: { value: 0 },
    }),
    [],
  );

  const material = useMemo(() => {
    const m = new THREE.MeshPhysicalMaterial({
      color: "#d9d4cf",
      metalness: 1,
      roughness: 0.2,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      iridescence: 0.2,
      iridescenceIOR: 1.6,
      iridescenceThicknessMinimum: 180,
      iridescenceThicknessMaximum: 520,
    });
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
uniform float uTime; uniform float uAmp; uniform float uFreq; uniform vec3 uPointer; uniform float uPress;
${noiseGLSL}
float field(vec3 p){
  float r = ridged(p * uFreq + vec3(0.0, uTime * 0.12, uTime * 0.05));
  float dent = smoothstep(0.9, 0.0, distance(p, uPointer)) * (0.35 + uPress);
  return r * uAmp - dent * 0.18;
}
vec3 displace(vec3 p){ return p + normalize(p) * field(normalize(p)); }`,
        )
        .replace(
          "#include <beginnormal_vertex>",
          `vec3 n0 = normalize(normal);
vec3 tA = normalize(cross(n0, abs(n0.y) < 0.99 ? vec3(0.0,1.0,0.0) : vec3(1.0,0.0,0.0)));
vec3 tB = normalize(cross(n0, tA));
float e = 0.012;
vec3 p0 = displace(position);
vec3 pA = displace(position + tA * e);
vec3 pB = displace(position + tB * e);
vec3 objectNormal = normalize(cross(pA - p0, pB - p0));
if (dot(objectNormal, n0) < 0.0) objectNormal = -objectNormal;
#ifdef USE_TANGENT
vec3 objectTangent = vec3( tangent.xyz );
#endif`,
        )
        .replace("#include <begin_vertex>", "vec3 transformed = p0;");
    };
    return m;
  }, [uniforms]);

  const drag = useRef({ active: false, x: 0, y: 0, vx: 0.12, vy: 0 });
  const local = useMemo(() => new THREE.Vector3(), []);

  useFrame((state, dt) => {
    const d = drag.current;
    uniforms.uTime.value += dt * energy;
    uniforms.uPress.value = THREE.MathUtils.damp(uniforms.uPress.value, d.active ? 0.6 : 0, 6, dt);
    if (!mesh.current) return;
    if (!d.active) {
      d.vx = THREE.MathUtils.damp(d.vx, 0.12, 0.8, dt);
      d.vy = THREE.MathUtils.damp(d.vy, 0, 0.8, dt);
    }
    mesh.current.rotation.y += d.vx * dt * 2;
    mesh.current.rotation.x = THREE.MathUtils.clamp(
      mesh.current.rotation.x + d.vy * dt * 2,
      -1.2,
      1.2,
    );
    // Hovering the mouse presses a soft dent into the surface.
    const hit = state.raycaster;
    hit.setFromCamera(state.pointer, state.camera);
    const sphere = new THREE.Sphere(mesh.current.position, scale * 1.1);
    const p = hit.ray.intersectSphere(sphere, local);
    if (p) {
      mesh.current.worldToLocal(local.copy(p));
      uniforms.uPointer.value.lerp(local.divideScalar(scale), 0.25);
    } else {
      uniforms.uPointer.value.lerp(new THREE.Vector3(0, 0, 10), 0.05);
    }
  });

  return (
    <mesh
      ref={mesh}
      scale={scale}
      material={material}
      onPointerDown={(e) => {
        e.stopPropagation();
        (e.target as Element).setPointerCapture?.(e.pointerId);
        drag.current = { ...drag.current, active: true, x: e.clientX, y: e.clientY };
        document.body.style.cursor = "grabbing";
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d.active) return;
        d.vx = (e.clientX - d.x) * 0.25;
        d.vy = (e.clientY - d.y) * 0.25;
        d.x = e.clientX;
        d.y = e.clientY;
      }}
      onPointerUp={(e) => {
        (e.target as Element).releasePointerCapture?.(e.pointerId);
        drag.current.active = false;
        document.body.style.cursor = "";
      }}
      onPointerOver={() => {
        if (!drag.current.active) document.body.style.cursor = "grab";
      }}
      onPointerOut={() => {
        if (!drag.current.active) document.body.style.cursor = "";
      }}
    >
      <icosahedronGeometry args={[1, 64]} />
    </mesh>
  );
}

export default function GrayMatterScene({ energy, scale }: Props) {
  return (
    <>
      <StudioLights />
      <GrayMatterMesh energy={energy} scale={scale} />
    </>
  );
}
