# Logo and pictures

An F that is a path, and the finding on it. The dot is red when a finding is
new, amber while somebody fixes it, and green once the fix has been tested. When
there is no finding, it is red.

## The logo

| File | For |
|---|---|
| `logo/logo-light.svg`, `logo-dark.svg` | The name with the mark, on a light and on a dark background |
| `logo/mark-light.svg`, `mark-dark.svg` | The mark alone |
| `logo/logo-black.svg`, `logo-white.svg` | One colour: print, stickers, engraving |
| `logo/app-icon.svg` | On its purple tile, for app icons |
| `logo/logo-animated-light.svg`, `-dark.svg`, `logo/mark-animated-light.svg`, `-dark.svg` | It draws itself, and the dot goes from red to green. For web pages and READMEs: a few kilobytes, sharp at any size, and it stands still for people who asked for less movement |
| The same names with `.webp` | For places that take no SVG, such as slides, chats and posts. The background is see-through |

`node brand/animate.ts webp` makes the moving ones again.

Leave at least the size of the dot free around it. Don't stretch it, turn it or give
the F another colour.

## Pictures for the networks

All in `social/`, and made by [`apps/video`](../apps/video/README.md): change the
drawing or a size there, and run
`pnpm --filter @flawtrail/video render pictures`.

| Where | File | Size |
|---|---|---|
| Profile picture everywhere: GitHub organisation, X, LinkedIn, Mastodon, Bluesky, YouTube, Discord, Reddit, Facebook | `avatar.png` | 1024 × 1024 |
| GitHub: Settings → General → Social preview | `link.png` | 1280 × 640 |
| GitHub: top of a README, light and dark | `github-readme-light.png`, `github-readme-dark.png` | 1600 × 400 |
| X | `x-header.png` | 1500 × 500 |
| LinkedIn company page | `linkedin-cover.png` | 2256 × 382 |
| Mastodon | `mastodon-header.png` | 1500 × 500 |
| Bluesky | `bluesky-banner.png` | 3000 × 1000 |
| YouTube | `youtube-banner.png` | 2560 × 1440 |
| Discord server | `discord-banner.png` | 1920 × 1080 |
| Reddit | `reddit-banner.png` | 1920 × 384 |
| Facebook page | `facebook-cover.png` | 1640 × 624 |
| A post, square or wide | `post-square.png`, `post-wide.png` | 1080 × 1080, 1600 × 900 |

## Our other repositories

Each has a banner of its own at the top of its README, with something of what is in it in
front of the same shore. `banners.ts` draws them, light and dark, 1600 × 400. It also draws
`social.png`, 1280 × 640, which a link to that repository shows elsewhere: upload it on GitHub under
*Settings → General → Social preview*. This repository and
`.github` have `link.png` there.

```sh
node brand/banners.ts flawtrail-go ../flawtrail-go/.github
```

The other names are `plugins`, `flawtrail-python`, `flawtrail-burp`, `vdp` and `hosting`. They use the
icons in `plugins/`, the covers on the website and the shore of `github-readme-*.png`, so draw
them again when those change.
