# Releasing a version

For whoever owns the repository. A release is a tag; GitHub does the rest.

1. In `CHANGELOG.md`, rename *Unreleased* to the version, such as `## 0.2.0`.
   Say what people have to do when they update, if anything.
2. Set the same version in `apps/web/package.json`.
3. Commit, wait for the checks, then:

```sh
git tag v0.2.0
git push origin v0.2.0
```

`.github/workflows/release.yml` then

- stops if the tag, the changelog and the app disagree about the version,
- runs every check again, and stops when an image has a known hole that an update fixes,
- builds the four images for Intel and ARM, with a list of what is in them and
  signed proof of where they were built (once the repository is public), and publishes
  them on `ghcr.io`,
- fills the version into the Helm chart (`deploy/chart`) and publishes it next to them,
  as `ghcr.io/flawtrail/charts/flawtrail`, with [its guide](KUBERNETES.md),
- installs what it published in an empty folder, on Intel and on ARM, and makes a PDF
  and a backup there (`published.yml`, which also runs by hand for any version),
- makes a **draft** release with the changelog and `compose.yaml`.

`website.yml` makes the image of flawtrail.com beside it, with the guides of that version.

Sign in to an installation of it once, and look at a report. Then publish the draft.
`Chart.yaml` stays at 0.0.0 in the repository: only the published chart has a version.

A version with something after it, such as `v0.3.0-beta.1`, is marked as a
trial and doesn't become `latest`.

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
