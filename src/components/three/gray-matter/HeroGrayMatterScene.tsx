import SceneShell from "../shared/SceneShell";
import GrayMatterScene from "./GrayMatter";

export default function HeroGrayMatterScene({ label, hint }: { label: string; hint: string }) {
  return (
    <div className="relative h-full w-full">
      <SceneShell
        label={label}
        fallback={null}
        className="h-full w-full"
        camera={{ position: [0, 0, 6], fov: 35 }}
        style={{ touchAction: "pan-y" }}
      >
        <group position={[-0.75, -1.0, 0]}>
          <GrayMatterScene scale={0.58} />
        </group>
      </SceneShell>
      <p className="gm-hint pointer-events-none absolute bottom-[4%] left-[26%] hidden text-sm text-dust lg:block">
        {hint}
      </p>
    </div>
  );
}
