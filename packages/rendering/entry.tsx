/** Where Remotion starts when it draws an export. */
import { Composition, registerRoot } from "remotion";
import { projectDuration } from "../project-schema/index.ts";
import { Timeline, type TimelineProps } from "./Timeline.tsx";

registerRoot(() => (
  <Composition
    id="timeline" component={Timeline} width={1080} height={1920} fps={30} durationInFrames={1}
    defaultProps={{ project: null, assets: [], base: "", variant: "master" } as unknown as TimelineProps}
    calculateMetadata={({ props }) => props.project
      ? { width: props.project.width, height: props.project.height, fps: props.project.fps, durationInFrames: Math.max(1, projectDuration(props.project)) }
      : {}}
  />
));
