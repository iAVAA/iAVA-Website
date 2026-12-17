import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  createStack,
  drop,
  type Layer,
  STACK_LABELS,
  type StackState,
  score,
  slide,
  speedFor,
} from "@/lib/games/stack";
import { readBest, saveBest } from "@/lib/games/storage";

const H = 0.5;

interface Labels {
  score: string;
  best: string;
  over: string;
  restart: string;
  help: string;
}

function colorAt(i: number) {
  // From umber at the base to silver at the top, a little warmer every few layers.
  const c = new THREE.Color("#8a7b74").lerp(new THREE.Color("#d9dde2"), Math.min(1, i / 18));
  return i % 6 === 5 ? c.lerp(new THREE.Color("#ff5a3c"), 0.55) : c;
}

interface Falling {
  layer: Layer;
  y: number;
  vy: number;
  id: number;
  color: THREE.Color;
}

function World({ game, onTick }: { game: StackState; onTick: (m: Layer) => void }) {
  const moving = useRef<THREE.Mesh>(null);
  const spawn = useRef(0);
  const camera = useThree((s) => s.camera);
  const height = game.layers.length;
  const [falling, setFalling] = useState<Falling[]>([]);
  const fallRefs = useRef<Map<number, THREE.Mesh>>(new Map());

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset the slide clock on every new layer
  useEffect(() => {
    spawn.current = 0;
  }, [height]);

  useEffect(() => {
    const handler = (e: Event) => {
      const { chunk, index } = (e as CustomEvent<{ chunk: Layer; index: number }>).detail;
      setFalling((f) => [
        ...f.slice(-6),
        { layer: chunk, y: index * H, vy: 0, id: performance.now(), color: colorAt(index) },
      ]);
    };
    window.addEventListener("stack:chunk", handler);
    return () => window.removeEventListener("stack:chunk", handler);
  }, []);

  useFrame((_, dt) => {
    if (!game.over) {
      spawn.current += dt;
      const p = slide(spawn.current, speedFor(height));
      const m = { ...game.moving, [game.axis]: p };
      onTick(m);
      if (moving.current) {
        moving.current.position.set(m.x, height * H, m.z);
        moving.current.scale.set(m.w, H, m.d);
      }
    }
    const targetY = Math.max(4, height * H + 3.5);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, targetY, 3, dt);
    camera.lookAt(0, targetY - 4, 0);
    for (const f of falling) {
      f.vy -= 18 * dt;
      f.y += f.vy * dt;
      const mesh = fallRefs.current.get(f.id);
      if (mesh) {
        mesh.position.y = f.y;
        mesh.rotation.x += dt * 1.5;
      }
    }
  });

  return (
    <>
      <ambientLight intensity={1.1} />
      <directionalLight position={[6, 12, 4]} intensity={2.2} color="#fff3e6" />
      <directionalLight position={[-6, 3, -4]} intensity={0.6} color="#c8cdd3" />
      {game.layers.map((l, i) => (
        <mesh
          key={i}
          position={[l.x, i === 0 ? -3.5 * H : i * H, l.z]}
          scale={[l.w, i === 0 ? H * 8 : H, l.d]}
        >
          <boxGeometry />
          <meshStandardMaterial color={colorAt(i)} roughness={0.45} metalness={0.15} />
        </mesh>
      ))}
      {!game.over && (
        <mesh ref={moving}>
          <boxGeometry />
          <meshStandardMaterial color={colorAt(height)} roughness={0.45} metalness={0.15} />
        </mesh>
      )}
      {falling.map((f) => (
        <mesh
          key={f.id}
          ref={(m) => {
            if (m) fallRefs.current.set(f.id, m);
            else fallRefs.current.delete(f.id);
          }}
          position={[f.layer.x, f.y, f.layer.z]}
          scale={[f.layer.w, H, f.layer.d]}
        >
          <boxGeometry />
          <meshStandardMaterial color={f.color} roughness={0.45} />
        </mesh>
      ))}
    </>
  );
}

export default function StackGame({ labels }: { labels: Labels }) {
  const [game, setGame] = useState<StackState>(createStack);
  const [best, setBest] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const live = useRef<Layer>(game.moving);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => setBest(readBest("stack")), []);

  const gameRef = useRef(game);
  gameRef.current = game;

  const act = useCallback(() => {
    const g = gameRef.current;
    if (g.over) {
      setFlash(null);
      setGame(createStack());
      return;
    }
    const r = drop({ ...g, moving: live.current });
    if (r.chunk) {
      window.dispatchEvent(
        new CustomEvent("stack:chunk", { detail: { chunk: r.chunk, index: g.layers.length } }),
      );
    }
    if (r.state.over) setBest(saveBest("stack", score(g)));
    else {
      const label = STACK_LABELS[(r.state.layers.length - 2) % STACK_LABELS.length] ?? "";
      setFlash(r.perfect ? `${label}, perfect` : label);
    }
    setGame(r.state);
  }, []);

  useEffect(() => {
    host.current?.focus({ preventScroll: true });
  }, []);

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable game surface, not a button
    <div
      ref={host}
      role="button"
      tabIndex={0}
      aria-label={labels.help}
      className="relative h-full w-full cursor-pointer touch-manipulation outline-none select-none"
      onPointerDown={act}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          act();
        }
      }}
    >
      <Canvas
        orthographic
        camera={{ position: [8, 4, 8], zoom: 52, near: -50, far: 100 }}
        dpr={[1, 2]}
      >
        <World
          game={game}
          onTick={(m) => {
            live.current = m;
          }}
        />
      </Canvas>
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-5">
        <div>
          <p className="display text-5xl tabular-nums">{score(game)}</p>
          <p className="mt-2 h-5 text-sm text-dust" aria-live="polite">
            {game.over ? labels.over : flash}
          </p>
        </div>
        <p className="text-sm text-dust">
          {labels.best} <span className="tabular-nums text-key">{best}</span>
        </p>
      </div>
      {game.over && (
        <div className="pointer-events-none absolute inset-x-0 bottom-6 flex justify-center">
          <span className="btn btn-key">{labels.restart}</span>
        </div>
      )}
    </div>
  );
}
