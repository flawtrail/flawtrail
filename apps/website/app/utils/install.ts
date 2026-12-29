import { CHART, IMAGES, SITE } from "../../site.ts";

/**
 * What a version is installed from. Always by its number: "latest" on GitHub, of the
 * images and in Helm passes over betas, and while there is nothing else it is an error.
 */
export const installedFrom = (version: string) => ({
  compose: `${SITE.repository}/releases/download/v${version}/compose.yaml`,
  tools: `${IMAGES}/tools:${version}`,
  chart: CHART,
});

/** The commands on /self-host. */
export function installCommands(version: string) {
  const { compose, tools, chart } = installedFrom(version);
  return {
    file: `curl -LO ${compose}`,
    secrets: `docker run --rm -v "\${PWD}:/here" ${tools} setup:env`,
    start: "docker compose up -d\ndocker compose logs tools",
    helm: `kubectl create namespace pentest

kubectl -n pentest create secret generic flawtrail \\
  --from-literal=NUXT_APP_SECRET="$(openssl rand -hex 32)" \\
  --from-literal=SECRETS_KEY="$(openssl rand -hex 32)" \\
  --from-literal=BROWSERLESS_TOKEN="$(openssl rand -hex 32)" \\
  --from-literal=PLUGIN_HOST_TOKEN="$(openssl rand -hex 32)" \\
  --from-literal=POSTGRES_PASSWORD="$(openssl rand -hex 32)"

helm install flawtrail ${chart} \\
  --version ${version} -n pentest --set secrets.existingSecret=flawtrail`,
  };
}
