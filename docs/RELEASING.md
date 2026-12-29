# Releasing a version

For whoever owns the repository. A release is a tag; GitHub does the rest.

1. In `CHANGELOG.md`, rename *Unreleased* to the version, such as `## 0.2.0`.
   Say what people have to do when they update, if anything.
2. Set the same version in `apps/web/package.json`, if it isn't there yet.
3. Commit and push. Run every check on that commit, with the browser tests that a push leaves out:
   *Actions → Checks → Run workflow*, or `gh workflow run checks.yml --ref main -f browser=true`.
   A tag is public at once, so find out before.
4. When all of it is green, and nothing was pushed since:

```sh
git tag v0.2.0
git push origin v0.2.0
```

`.github/workflows/release.yml` then

- stops if the tag, the changelog and the app disagree about the version,
- runs every check again, and stops when an image has a known vulnerability that an update fixes,
- builds the four images for Intel and ARM, with a list of what is in them and
  signed proof of where they were built, and publishes them on `ghcr.io`,
- fills the version into the Helm chart (`deploy/chart`) and publishes it next to them,
  as `ghcr.io/flawtrail/charts/flawtrail`, signed too, with [its guide](KUBERNETES.md),
- installs what it published in an empty folder, on Intel and on ARM, and makes a PDF
  and a backup there (`published.yml`, which also runs by hand for any version),
- makes a **draft** release with the changelog and `compose.yaml`.

Sign in to an installation of it once, and look at a report. Then publish the draft. That also puts
the guides of that version on flawtrail.com.
`Chart.yaml` stays at 0.0.0 in the repository: only the published chart has a version.

## When it fixes a vulnerability

Give the version a heading `### Security` in `CHANGELOG.md`, and say there what was wrong and who is affected. The heading
is the signal: every Flawtrail that runs an older version shows its administrators a security update on their home page,
about twelve hours after you publish the release at the latest. It stays there until they have updated, also when newer versions without
the heading follow. An installation that has email set up also writes to its administrators, once for each version with the heading. Don't use the heading for anything else.

Did you find out later that a version fixed one? Add the heading to the notes of that release on GitHub.

Then publish the advisory that goes with it, under *Security → Advisories*.

## Trial versions

A version with something after it, such as `v0.3.0-beta.1`, is marked as a
trial and doesn't become `latest`.

Every Monday, `vulnerabilities.yml` looks for new vulnerabilities in the packages and the images as they are on `main`.
When it fails, fix what it names and release a new version.

## Change the website

It doesn't wait for a release. What changes in `apps/website` is on flawtrail.com some minutes after
it is on `main`, with the guides of the newest version. A guide that should be there before the next
release goes out by hand: *Actions → Website → Run workflow* takes everything as it is on `main`.

## Publish the theme kit and the VS Code extension

Neither waits for a release. The kit is [on npm](https://www.npmjs.com/package/@flawtrail/theme-kit), and the
extension, which has the kit inside it, on the
[Marketplace](https://marketplace.visualstudio.com/items?itemName=Flawtrail.flawtrail-themes).

1. Raise `version` in `packages/theme-kit/package.json` and `packages/vscode/package.json`, and wait for the checks.
   *Theme kit on macOS* is a check of its own: GitHub doesn't always have a Mac free.
2. *Actions → Publish the theme tools → Run workflow*, on `main`. It runs their tests again and publishes the versions
   that are there.

npm and the Marketplace trust that workflow and nothing else: `publish-theme-tools.yml`, with the environments `npm`
and `vscode-marketplace`, which only take `main`. So there is no key to keep, and none that can leak.

## Publish a new version of a plugin

An official plugin doesn't wait for a release. Its new version goes on the signed list in
[flawtrail/plugins](https://github.com/flawtrail/plugins), and every Flawtrail offers it within
six hours. It also comes with the next release, for people without internet.

1. Raise `version` in its `plugin.json`, and say what is new under that version in its
   `CHANGELOG.md`. People read that before they change to it.
2. Does it use something that the last released Flawtrail doesn't have? Then set
   [`minFlawtrail`](PLUGIN-DEVELOPMENT.md#when-it-needs-a-newer-flawtrail) to the version that
   has it, and publish it after that release. Set the same version in `apps/web/package.json`
   right away, or your own copy won't take the plugin.
3. Merge it, and wait for the checks.
4. On your own computer, with a clone of the list beside this repository:

```sh
git -C ../plugins pull
pnpm plugins:publish ../plugins --key <where the signing key is>
git -C ../plugins add -A && git -C ../plugins commit -m "Bug bounty 1.2.0" && git -C ../plugins push
```

The script builds every official plugin, lists the versions that aren't there yet, and
signs the list. A version that is listed already never changes. If its code did, the
script says so: raise its version. It also raises the version of Flawtrail that the check in
that repository uses, so the check knows what your plugins use. After the push, look at the
check: `gh run list -R flawtrail/plugins --limit 1`.

- **The signature is good for 90 days.** Run the script again before then, also when nothing
  is new: with `--key` it signs the list anew. A check in that repository fails when there
  are fewer than 45 days left, so GitHub writes to you.
- **The key never goes on a server, in a repository or in GitHub's secrets.** Whoever has it
  decides what every Flawtrail is offered. Keep a copy in a password manager.
- **Is a version harmful?** `pnpm plugin catalog withdraw ../plugins/catalog.json <id> <version> --reason "…"`,
  then run the script with `--key` and push. It stops in every Flawtrail that reads the list.
- **To change the key**, put the new public key beside the old one in `PUBLIC_CATALOG`
  (`packages/plugin-kit/src/catalog.ts`) and release that. Sign with the new one only when
  few people run anything older: an older Flawtrail refuses the list from then on. If the
  key got into the wrong hands, don't wait.

## Publish a new version of a report theme

The themes that come with Flawtrail are in `themes/`, each in a folder: `theme.json` with what it
is and its values, its templates, `styles.css` and `settings.json` if it is written as code, its
components and files, and a `CHANGELOG.md`. People have them in use, so a version never changes:
`themes/versions.json` has the SHA-256 of each, and the build stops when a theme's contents changed
and its version didn't.

1. Change the files. Raise `version` in `theme.json`, and say what is new under that version in
   `CHANGELOG.md`. People read that before they say yes.
2. Does it use something that the last released Flawtrail doesn't have, such as a new helper for
   templates? Then set `minFlawtrail` in `theme.json`, as [for a plugin](#publish-a-new-version-of-a-plugin).
3. `pnpm themes:record` checks all of them and writes the new version in `versions.json`.
   Commit that file too.
4. `pnpm plugins:publish` takes the themes along with the plugins. The new version is then offered in
   every Flawtrail that reads the list, and it comes with the next release for the others.

Before you raise a version, think of who has the theme: what you change is on their pages too. Keep
the keys of its settings, labels and components, or what people filled in is lost.

**For a new theme**, make a folder with version 1.0.0 and do the same. Its components have to start
with its id, such as `harbour-stamp`. New installations get a copy of it. Those there already find
it under *Browse* and *New theme*. A theme can't be taken away again, because people have it.

## Once, before the first release

- **Make the images public.** GitHub keeps new ones private: under *Packages*, open
  each of `web`, `worker`, `plugin-host`, `tools` and `flawtrail` (the chart),
  then *Package settings → Change visibility*. Until then nobody else can install.
- To have people find the chart, turn it on at [Artifact Hub](https://artifacthub.io): under
  *Control Panel → Repositories*, in the *flawtrail* organisation, edit **Flawtrail** and
  switch *Disabled* off. It is there already, and can only be read once the chart is public.
  `deploy/artifacthub-repo.yml` proves that it is ours.
- Say what it is, so people who search for it find it. GitHub's own search and Google
  read the description and the topics:

  ```sh
  gh repo edit flawtrail/flawtrail \
    --description "Open source pentest reporting you host yourself: findings, evidence, PDF reports, remediation and retests. For pentesters, consultants, AI agents and system owners." \
    --homepage https://flawtrail.com \
    --add-topic pentest,pentesting,penetration-testing,pentest-report,pentest-reporting,reporting-tool \
    --add-topic security-tools,vulnerability-management,cvss,self-hosted,mcp,offensive-security
  ```

  Under *Settings → General → Social preview*, upload `apps/website/public/social.png`.
- Publish the website: [apps/website](../apps/website/README.md) says how. Its MCP server
  needs a place that runs Node.js. When the [demo](OPERATIONS.md#a-public-demo) runs too,
  put its address in `site.ts`. Add the website's address in Google Search Console and Bing Webmaster Tools, with `/sitemap.xml`.
- Protect tags that start with `v` (*Settings → Rules*), so only you can release.

## When a release is broken

Publish a new version. Don't move a tag or replace an image: people have
installed it, and what they checked has to stay what it was.

GitHub sees to that for the release itself: *Settings → General → Enable release immutability* is on. Once
a release is published, its files and its tag can't be changed. Its title and notes can.
