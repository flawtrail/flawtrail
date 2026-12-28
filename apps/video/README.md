# The product film

One finding in 41 seconds: an agent finds it, a human verifies it, the team reports it, a
plugin makes a ticket of it when an agent asks and a person says yes, the owner fixes it and
a tester confirms it. Before that comes a night with a report in Word, as most people know
it. After it, somebody outside the company reports a vulnerability on the company's
[VDP page](https://github.com/flawtrail/vdp), and one report is seen in all the themes that
come with Flawtrail. The rest is filmed in the app and on the page themselves, with the
example data anybody gets, so what it shows is what there is. Nobody speaks: the words are on
the screen, and there is music under it. Here are also the picture people see when they share
a link, and those for the networks in [`brand/social`](../../brand/README.md).

```sh
pnpm --filter @flawtrail/video record http://localhost:3000            # film the app, all shots
pnpm --filter @flawtrail/video record http://localhost:3000 owner      # or one of them again
pnpm --filter @flawtrail/video studio                                  # look through the film, frame by frame
pnpm --filter @flawtrail/video render                                  # all of it, into apps/website/public and brand
pnpm --filter @flawtrail/video render 8.5 21                           # only these moments, in seconds, into out/
pnpm --filter @flawtrail/video render film                             # only the film, or one part of its six: film 2
pnpm --filter @flawtrail/video render pictures                         # only those for links and networks
pnpm --filter @flawtrail/video sound                                   # only put the music under it again
```

## Filming

The shots change what is in Flawtrail, and each goes on where the one before ended: the
finding that is accepted in the first is delivered in the third, gets its ticket in the fifth
and is fixed in the seventh. So take an installation of its own with fresh example data
([docs/DEMO.md](../../docs/DEMO.md)), and film all of them in one go. The plugin for Jira
needs a Jira to talk to: `record/jira.ts` stands in for one while the app is filmed, so start
Flawtrail with `PLUGIN_ALLOWED_HOSTS=localhost:3166` (or the address you give in `STAND_IN`). It has to run on this computer, with `SEED_ADMIN_EMAIL` and
`SEED_ADMIN_PASSWORD` in `.env`. That takes two minutes, and Google Chrome. One shot alone
can be taken again as long as nothing after it was filmed.

The last shot, `vdp`, needs the VDP page and nothing else. Get
[flawtrail/vdp](https://github.com/flawtrail/vdp) into the folder `flawtrail-vdp` beside this
repository and start its example there with `pnpm dev nordlys`. The company's reply is sent
with the program that comes with the page. If yours is somewhere else, put the folder with
the reports, which `pnpm dev` prints, in `VDP_DESK`.

A shot in `record/story.ts` says what somebody does, and `record/recorder.ts` does it with a
mouse and a keyboard and takes thirty pictures a second. The page's clock only moves from one
picture to the next, so it doesn't matter how fast the computer is. The hand isn't quite
steady and people make a slip now and then, always the same ones. Nothing in the app or on
the VDP page is drawn afterwards, except for the pointer, which isn't on the pictures.

The pictures end up in `takes/`, which is not in the repository. `film/shots.json` is: it says
how long each shot is and when somebody clicked and typed.

## Cutting

The film is counted in beats, of 28 frames each. `film/time.ts` says for each shot which second
of it is seen on which beat, so that a click lands on one, and what is in between runs faster
or slower. The music, the cards with the words and the chapters on the website all go by the
same numbers. After a change to a shot, its seconds there have to be looked at again.

Nothing may flash more than three times in a second, because that can give people a seizure.
A card that fills the picture stays for a beat. The reports at the end come faster and faster,
so they are dealt like cards, from dark to light, and no spot on the picture goes back and
forth. A new theme has to find its place in that order (`THEMES` in `film/time.ts`).

| | |
|---|---|
| `record/story.ts` | The shots: who does what |
| `record/jira.ts` | As much of a Jira as one ticket needs |
| `record/vdp.ts` | Opens the VDP page, and replies as the company |
| `film/time.ts` | What is seen on which beat, and the words. The website reads it too. |
| `film/Film.vue` | Plays the shots, with the camera, the pointer and the cards |
| `film/Request.vue` | What the agent tried. This, the pile of files and `Call.vue` are the only things that aren't from the app |
| `film/Call.vue` | The tool the agent used, and what it was told, word for word |
| `film/DocxFile.vue` | One of the files in the pile |
| `film/music.ts` | The music, written and played in code |
| `film/pictures.ts` | The pictures and the size each network wants |
| `src/` | The bit of React that tells Vue which frame it is: Remotion speaks React. |

Rendering the film takes a minute, and needs `ffmpeg` to join its parts. It uses the Chrome in
`BROWSER` (the path of `chrome-headless-shell`), or Remotion's own, which it downloads the
first time.

## The music

`film/music.ts` makes every sound from sines, saws and noise: drums, bass, chords, the clicks,
and the power that goes off. There are no recordings in it, so it has the licence of the rest,
and it comes out the same each time. `ffmpeg` only sets how loud it is.

## Remotion's licence

[Remotion](https://www.remotion.dev/docs/license) is not open source. Individuals,
non-profits and companies of up to three people may use it for free; a larger company
needs a licence to render with it. That is only about making the film. Nothing of
Remotion is in the app, its images or the website, and nobody needs it to run or build
those.
