import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Show } from "../film/main";
import { AbsoluteFill, cancelRender, continueRender, delayRender, staticFile, useCurrentFrame } from "remotion";

type Scenes = typeof import("../film/main");
type Player = Awaited<ReturnType<Scenes["mount"]>>;

/** The scenes are Vue. React, which is what Remotion speaks, only says which frame it is. */
export function VueScenes({ show }: { show: Show }) {
  const frame = useCurrentFrame();
  const place = useRef<HTMLDivElement>(null);
  const [player, setPlayer] = useState<Player | null>(null);
  const [loading] = useState(() => delayRender("Loading the scenes", { timeoutInMilliseconds: 60_000 }));

  useEffect(() => {
    let gone = false;
    let mounted: Player | undefined;
    (async () => {
      await new Promise<void>((done, fail) => {
        const css = Object.assign(document.createElement("link"), { rel: "stylesheet", href: staticFile("film.css"), onload: () => done(), onerror: () => fail(new Error("film.css is missing: run pnpm scenes")) });
        document.head.append(css);
      });
      // Built by Vite beforehand. The bundler here must leave it alone.
      const scenes = (await import(/* webpackIgnore: true */ new URL(staticFile("film.js"), location.href).href)) as Scenes;
      mounted = await scenes.mount(place.current!, show);
      if (gone) return mounted.unmount();
      setPlayer(mounted);
    })().catch(cancelRender);
    return () => {
      gone = true;
      mounted?.unmount();
    };
  }, [show]);

  useLayoutEffect(() => {
    if (!player) return;
    const drawing = delayRender(`Drawing frame ${frame}`);
    player.draw(frame).then(() => {
      continueRender(loading);
      continueRender(drawing);
    }, cancelRender);
  }, [player, frame, loading]);

  return <AbsoluteFill ref={place} />;
}
