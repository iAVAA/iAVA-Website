import { type ComponentType, lazy, Suspense, useEffect, useState } from "react";

type SceneProps = { label: string; hint: string };

/**
 * Loads three.js and the hero scene only after the page is idle and only on large screens,
 * so it never competes with the portrait and headline for the first paint.
 */
export default function HeroGrayMatter(props: SceneProps) {
  const [Scene, setScene] = useState<ComponentType<SceneProps> | null>(null);

  useEffect(() => {
    if (!window.matchMedia("(min-width: 1024px)").matches) return;
    const load = () => setScene(() => lazy(() => import("./HeroGrayMatterScene")));
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 600));
    const id = idle(load);
    return () => {
      if (window.cancelIdleCallback) window.cancelIdleCallback(id as number);
    };
  }, []);

  if (!Scene) return null;
  return (
    <Suspense fallback={null}>
      <div className="gm-fade h-full w-full">
        <Scene {...props} />
      </div>
    </Suspense>
  );
}
