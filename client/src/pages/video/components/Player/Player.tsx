import { useState } from "react";

/**
 * The video, holding the URL it started with: a fresh signature for the
 * same file would reload it and lose the viewer's place. Only when that URL
 * fails, because it expired on a page left open, does it take the newest
 * one. The parent keys it by file, so a new video does start over.
 */
export function Player({ src, poster }: { src: string; poster: string | null }) {
  const [current, setCurrent] = useState(src);
  return (
    // biome-ignore lint/a11y/useMediaCaption: a render has no caption file to offer yet
    <video
      src={current}
      poster={poster ?? undefined}
      controls
      playsInline
      preload="metadata"
      onError={() => setCurrent(src)}
    />
  );
}
