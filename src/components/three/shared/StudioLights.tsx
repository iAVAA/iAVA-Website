import { Environment, Lightformer } from "@react-three/drei";

/** Procedural studio: no HDR download. Warm key, silver strips, umber walls. */
export default function StudioLights({ intensity = 1 }: { intensity?: number }) {
  return (
    <Environment resolution={256} frames={1}>
      <color attach="background" args={["#3d3431"]} />
      <Lightformer
        form="rect"
        intensity={4 * intensity}
        color="#fff3e6"
        position={[-4, 3, 3]}
        scale={[4, 6, 1]}
        target={[0, 0, 0]}
      />
      <Lightformer
        form="rect"
        intensity={2.4 * intensity}
        color="#c8cdd3"
        position={[5, 1, -2]}
        scale={[1, 8, 1]}
        target={[0, 0, 0]}
      />
      <Lightformer
        form="rect"
        intensity={1.6 * intensity}
        color="#c8cdd3"
        position={[0, 6, -4]}
        scale={[10, 1, 1]}
        target={[0, 0, 0]}
      />
      <Lightformer
        form="ring"
        intensity={1.2 * intensity}
        color="#ff5a3c"
        position={[3, -3, 4]}
        scale={1.6}
        target={[0, 0, 0]}
      />
      <Lightformer
        form="rect"
        intensity={0.8 * intensity}
        color="#6a5c56"
        position={[0, -5, 0]}
        rotation-x={Math.PI / 2}
        scale={[20, 20, 1]}
      />
    </Environment>
  );
}
