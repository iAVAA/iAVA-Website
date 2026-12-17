import { lazy, Suspense, useEffect, useState } from "react";
import SceneShell from "./shared/SceneShell";

const GrayMatterScene = lazy(() => import("./gray-matter/GrayMatter"));
const Pathfinding = lazy(() => import("./pathfinding/Pathfinding"));
const Particles = lazy(() => import("./particles/Particles"));

export type SceneId = "gray-matter" | "pathfinding" | "particles";

export interface SceneMeta {
  id: SceneId;
  title: string;
  description: string;
  techniques: string[];
  hint: string;
}

interface Props {
  scenes: SceneMeta[];
  labels: { techniques: string; fallback: string; run: string; reset: string; loading: string };
}

const cameras: Record<SceneId, [number, number, number]> = {
  "gray-matter": [0, 0, 5.2],
  pathfinding: [16, 11, 18],
  particles: [0, 0, 9],
};

export default function LabStage({ scenes, labels }: Props) {
  const [active, setActive] = useState<SceneId>("gray-matter");
  const [seed, setSeed] = useState(7);
  const [runId, setRunId] = useState(0);

  useEffect(() => {
    const fromHash = () => {
      const id = location.hash.slice(1) as SceneId;
      if (scenes.some((s) => s.id === id)) setActive(id);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [scenes]);

  const select = (id: SceneId) => {
    setActive(id);
    history.replaceState(null, "", `#${id}`);
  };
  const narrow = typeof window !== "undefined" && window.innerWidth < 640;
  const camera: [number, number, number] =
    narrow && active !== "pathfinding"
      ? [cameras[active][0], cameras[active][1], cameras[active][2] * 1.5]
      : cameras[active];
  const meta = scenes.find((s) => s.id === active) ?? scenes[0];
  if (!meta) return null;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="relative overflow-hidden rounded-3xl bg-backdrop-deep ring-1 ring-line">
        <SceneShell
          key={active}
          label={`${meta.title}. ${meta.description}`}
          className="aspect-[4/5] w-full sm:aspect-[16/11]"
          camera={{ position: camera, fov: 40 }}
          fallback={
            <p className="grid h-full place-items-center p-8 text-center text-dust">
              {labels.fallback}
            </p>
          }
        >
          <Suspense fallback={null}>
            {active === "gray-matter" && (
              <>
                <color attach="background" args={["#332b29"]} />
                <GrayMatterScene scale={1.25} />
              </>
            )}
            {active === "pathfinding" && <Pathfinding seed={seed} runId={runId} />}
            {active === "particles" && <Particles />}
          </Suspense>
        </SceneShell>
        <p className="pointer-events-none absolute bottom-4 left-5 text-sm text-dust">
          {meta.hint}
        </p>
        {active === "pathfinding" && (
          <div className="absolute top-4 right-4 flex gap-2">
            <button
              type="button"
              className="btn btn-key min-h-10 px-4 text-sm"
              onClick={() => setRunId((r) => r + 1)}
            >
              {labels.run}
            </button>
            <button
              type="button"
              className="btn btn-ghost min-h-10 bg-backdrop-deep/60 px-4 text-sm backdrop-blur"
              onClick={() => setSeed((s) => s + 1)}
            >
              {labels.reset}
            </button>
          </div>
        )}
      </div>

      <div>
        <div role="tablist" aria-label="Scenes" className="flex flex-col gap-1">
          {scenes.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={s.id === active}
              className="lab-tab rounded-2xl px-5 py-4 text-left transition-colors"
              onClick={() => select(s.id)}
            >
              <span className="block text-lg font-semibold">{s.title}</span>
            </button>
          ))}
        </div>
        <div className="mt-6 px-1" aria-live="polite">
          <p className="text-dust">{meta.description}</p>
          <h3 className="mt-6 text-sm font-medium text-dust">{labels.techniques}</h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {meta.techniques.map((t) => (
              <li key={t} className="rounded-full px-3 py-1 text-sm ring-1 ring-line">
                {t}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
