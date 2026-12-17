import { OrbitControls } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { astar, index, randomGrid, type Vec3 } from "@/lib/astar3d";

const SIZE: Vec3 = [14, 8, 14];
const START: Vec3 = [0, 0, 0];
const GOAL: Vec3 = [13, 7, 13];

interface Props {
  seed: number;
  runId: number;
}

const toWorld = ([x, y, z]: Vec3, out = new THREE.Vector3()) =>
  out.set(x - (SIZE[0] - 1) / 2, y - (SIZE[1] - 1) / 2, z - (SIZE[2] - 1) / 2);

/**
 * A* in a 14×8×14 voxel world. Obstacles are one InstancedMesh, the search frontier is a
 * second one revealed over time, the final path is a tube that grows along a Catmull-Rom curve.
 */
export default function Pathfinding({ seed, runId }: Props) {
  const grid = useMemo(() => randomGrid(SIZE, 0.26, seed, [START, GOAL]), [seed]);
  const result = useMemo(() => astar(grid, START, GOAL), [grid]);

  const walls = useRef<THREE.InstancedMesh>(null);
  const seen = useRef<THREE.InstancedMesh>(null);
  const tube = useRef<THREE.Mesh>(null);
  const progress = useRef(0);

  const wallCount = useMemo(() => grid.cells.reduce((a, c) => a + c, 0), [grid]);

  useLayoutEffect(() => {
    const m = walls.current;
    if (!m) return;
    const o = new THREE.Object3D();
    let n = 0;
    for (let z = 0; z < SIZE[2]; z++)
      for (let y = 0; y < SIZE[1]; y++)
        for (let x = 0; x < SIZE[0]; x++) {
          if (!grid.cells[index(SIZE, [x, y, z])]) continue;
          toWorld([x, y, z], o.position);
          o.scale.setScalar(0.86);
          o.updateMatrix();
          m.setMatrixAt(n++, o.matrix);
        }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
  }, [grid]);

  const curve = useMemo(() => {
    if (result.path.length < 2) return null;
    return new THREE.CatmullRomCurve3(
      result.path.map((p) => toWorld(p)),
      false,
      "centripetal",
    );
  }, [result]);

  const tubeGeo = useMemo(
    () => (curve ? new THREE.TubeGeometry(curve, result.path.length * 8, 0.12, 10, false) : null),
    [curve, result.path.length],
  );
  useEffect(() => () => tubeGeo?.dispose(), [tubeGeo]);

  // Restart the animation whenever the maze changes or the user presses run.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runId is a trigger
  useEffect(() => {
    progress.current = 0;
  }, [result, runId]);

  const o = useMemo(() => new THREE.Object3D(), []);
  useFrame((_, dt) => {
    const v = result.visited.length;
    progress.current += dt * Math.max(60, v / 3.2);
    const shown = Math.min(v, Math.floor(progress.current));
    const m = seen.current;
    if (m) {
      for (let i = 0; i < shown; i++) {
        const age = Math.min(1, (progress.current - i) / 40);
        toWorld(result.visited[i] as Vec3, o.position);
        o.scale.setScalar(0.34 * (1 - age * 0.45));
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
      }
      m.count = shown;
      m.instanceMatrix.needsUpdate = true;
    }
    if (tube.current && tubeGeo) {
      const t = Math.max(0, (progress.current - v) / (result.path.length * 6));
      const total = tubeGeo.index ? tubeGeo.index.count : 0;
      tubeGeo.setDrawRange(0, Math.floor((Math.min(1, t) * total) / 6) * 6);
    }
  });

  return (
    <>
      <color attach="background" args={["#2b2422"]} />
      <fog attach="fog" args={["#2b2422", 18, 40]} />
      <ambientLight intensity={0.5} />
      <directionalLight position={[8, 14, 6]} intensity={2.2} color="#fff3e6" />
      <directionalLight position={[-10, -4, -8]} intensity={0.6} color="#c8cdd3" />

      <instancedMesh ref={walls} args={[undefined, undefined, Math.max(1, wallCount)]}>
        <boxGeometry />
        <meshStandardMaterial
          color="#8a7b74"
          roughness={0.6}
          transparent
          opacity={0.38}
          depthWrite={false}
        />
      </instancedMesh>

      <instancedMesh
        ref={seen}
        args={[undefined, undefined, Math.max(1, result.visited.length)]}
        frustumCulled={false}
      >
        <boxGeometry />
        <meshStandardMaterial color="#c8cdd3" emissive="#c8cdd3" emissiveIntensity={0.25} />
      </instancedMesh>

      {tubeGeo && (
        <mesh ref={tube} geometry={tubeGeo}>
          <meshStandardMaterial
            color="#ff5a3c"
            emissive="#ff5a3c"
            emissiveIntensity={1.4}
            toneMapped={false}
          />
        </mesh>
      )}

      <mesh position={toWorld(START)}>
        <sphereGeometry args={[0.32, 32, 16]} />
        <meshStandardMaterial color="#ff5a3c" emissive="#ff5a3c" emissiveIntensity={1} />
      </mesh>
      <mesh position={toWorld(GOAL)}>
        <octahedronGeometry args={[0.42]} />
        <meshStandardMaterial color="#f1ece6" emissive="#f1ece6" emissiveIntensity={0.6} />
      </mesh>

      <lineSegments>
        <edgesGeometry args={[new THREE.BoxGeometry(SIZE[0], SIZE[1], SIZE[2])]} />
        <lineBasicMaterial color="#b9ada6" transparent opacity={0.25} />
      </lineSegments>

      <OrbitControls
        enablePan={false}
        minDistance={12}
        maxDistance={34}
        autoRotate
        autoRotateSpeed={0.35}
        makeDefault
      />
    </>
  );
}

export function pathStats(seed: number) {
  const r = astar(randomGrid(SIZE, 0.26, seed, [START, GOAL]), START, GOAL);
  return { visited: r.visited.length, length: r.path.length };
}
