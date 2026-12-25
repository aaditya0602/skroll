import type { Scene } from "../../schema/index.ts";
import type { Look } from "../look.ts";
import { ArrayScene } from "./Array.tsx";
import { ChartScene } from "./Chart.tsx";
import { CodeScene } from "./Code.tsx";
import { CompareScene } from "./Compare.tsx";
import { ContainersScene } from "./Containers.tsx";
import { EquationScene } from "./Equation.tsx";
import { GraphScene } from "./Graph.tsx";
import { GridScene } from "./Grid.tsx";
import { Canvas, type Frame } from "./kit.tsx";
import { TimelineScene } from "./Timeline.tsx";
import { HookScene, RecapScene } from "./Words.tsx";

/** A scene is a pure function of (beat, progress). Nothing here keeps time. */
export function SceneView({ scene, mathml, ...rest }: { scene: Scene; mathml?: string[]; frame: Frame; look: Look; w: number; h: number; seed: string }) {
  if (scene.kind === "equation") return <EquationScene scene={scene} mathml={mathml} {...rest} />;
  return <Canvas look={rest.look} w={rest.w} h={rest.h} alt={scene.alt}>{draw(scene, rest)}</Canvas>;
}

function draw(scene: Exclude<Scene, { kind: "equation" }>, p: { frame: Frame; look: Look; w: number; h: number; seed: string }) {
  switch (scene.kind) {
    case "hook": return <HookScene scene={scene} {...p} />;
    case "graph": return <GraphScene scene={scene} {...p} />;
    case "grid": return <GridScene scene={scene} {...p} />;
    case "array": return <ArrayScene scene={scene} {...p} />;
    case "containers": return <ContainersScene scene={scene} {...p} />;
    case "timeline": return <TimelineScene scene={scene} {...p} />;
    case "code": return <CodeScene scene={scene} {...p} />;
    case "chart": return <ChartScene scene={scene} {...p} />;
    case "compare": return <CompareScene scene={scene} {...p} />;
    case "recap": return <RecapScene scene={scene} {...p} />;
  }
}
