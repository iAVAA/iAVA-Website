import { AdaptiveDpr, PerformanceMonitor } from "@react-three/drei";
import { Canvas, type CanvasProps } from "@react-three/fiber";
import { type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { hasWebGL, prefersReducedMotion } from "./env";

interface Props extends Omit<CanvasProps, "children"> {
  children: ReactNode;
  /** Shown when WebGL is missing. */
  fallback: ReactNode;
  label: string;
  className?: string;
}

/**
 * Wraps every scene: WebGL check, reduced motion, pauses when off-screen or the tab is hidden,
 * lowers DPR when the frame rate drops.
 */
export default function SceneShell({ children, fallback, label, className, ...canvas }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [visible, setVisible] = useState(true);
  const [dpr, setDpr] = useState(1.75);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    setSupported(hasWebGL());
    setReduced(prefersReducedMotion());
    const el = host.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), {
      rootMargin: "100px",
    });
    io.observe(el);
    const onVis = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return (
    <div ref={host} className={className} role="img" aria-label={label}>
      {supported === false ? (
        fallback
      ) : supported ? (
        <Canvas
          dpr={[1, dpr]}
          frameloop={visible && !reduced ? "always" : "demand"}
          gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
          {...canvas}
        >
          <PerformanceMonitor
            onDecline={() => setDpr(1)}
            onIncline={() => setDpr(1.75)}
            flipflops={3}
          />
          <AdaptiveDpr pixelated={false} />
          <Suspense fallback={null}>{children}</Suspense>
        </Canvas>
      ) : null}
    </div>
  );
}
