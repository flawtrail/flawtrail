// The pictures for other places, in brand/social: what each of them wants, in pixels.
// Round and covered corners are why some of them have their words in the middle.

export interface Picture {
  /** `avatar`: the logo alone, still whole in a circle. `share`: what a link looks like. `banner`: the name on the shore. `shore`: no words, the website puts its own on it. */
  kind: "avatar" | "share" | "banner" | "shore";
  width: number;
  height: number;
  /** The size of the name's letters. */
  letters?: number;
  /** Where the words are: from the left edge, or in the middle. */
  left?: number;
  /** Exactly in the middle, and not a little above it. */
  middle?: boolean;
  dark?: boolean;
}

export const PICTURES = {
  // Every network cuts this to its own size, most of them to a circle.
  "avatar": { kind: "avatar", width: 1024, height: 1024 },
  "link": { kind: "share", width: 1280, height: 640 },
  // Behind the title of each page, for its links (apps/website/app/components/OgImage).
  "shore": { kind: "shore", width: 1200, height: 630 },
  "github-readme-light": { kind: "banner", width: 1600, height: 400, letters: 104, left: 96 },
  "github-readme-dark": { kind: "banner", width: 1600, height: 400, letters: 104, left: 96, dark: true },
  // The avatar covers the lower left corner.
  "x-header": { kind: "banner", width: 1500, height: 500, letters: 112 },
  "mastodon-header": { kind: "banner", width: 1500, height: 500, letters: 112 },
  "bluesky-banner": { kind: "banner", width: 3000, height: 1000, letters: 224 },
  "linkedin-cover": { kind: "banner", width: 2256, height: 382, letters: 112 },
  "facebook-cover": { kind: "banner", width: 1640, height: 624, letters: 124 },
  "reddit-banner": { kind: "banner", width: 1920, height: 384, letters: 108 },
  "discord-banner": { kind: "banner", width: 1920, height: 1080, letters: 190 },
  // Only the middle, 1235 by 338, is there on every screen.
  "youtube-banner": { kind: "banner", width: 2560, height: 1440, letters: 148, middle: true },
  "post-square": { kind: "share", width: 1080, height: 1080 },
  "post-wide": { kind: "share", width: 1600, height: 900 },
} satisfies Record<string, Picture>;
export type PictureName = keyof typeof PICTURES;
