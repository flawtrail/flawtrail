import { Composition, Still } from "remotion";
import { PICTURES, type PictureName } from "../film/pictures";
import { FPS, FRAMES, HEIGHT, WIDTH } from "../film/time";
import { VueScenes } from "./VueScenes";

export const Root = () => (
  <>
    <Composition id="film" component={VueScenes} defaultProps={{ show: "film" as const }} durationInFrames={FRAMES} fps={FPS} width={WIDTH} height={HEIGHT} />
    {Object.entries(PICTURES).map(([name, { width, height }]) => (
      <Still key={name} id={name} component={VueScenes} defaultProps={{ show: name as PictureName }} width={width} height={height} />
    ))}
  </>
);
