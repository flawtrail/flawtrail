# On Kubernetes

For whoever runs Flawtrail on a cluster. The chart starts the same parts as
`compose.yaml`, and closes them off with NetworkPolicies. What the settings do and how to
look after an installation is in [Installing, updating and backing up](OPERATIONS.md); this
page has what is different here. The commands are for bash.

## What you need

- Kubernetes 1.25 or later, on Intel or ARM, and Helm 3.8 or later. Everything
  together asks for a little over 2 GB of memory, and needs about 4 when it is busy.
- A StorageClass that makes volumes. The database and the uploads are kept in them. A
  database or a bucket of your own instead is up to you.
- A network plugin that enforces NetworkPolicies, such as Calico or Cilium. With
  another one everything works, but the policies do nothing: plugins and the browser
  that makes PDFs could then reach the internet and the rest of your cluster.

## Install

```sh
kubectl create namespace pentest

kubectl -n pentest create secret generic flawtrail \
  --from-literal=NUXT_APP_SECRET="$(openssl rand -hex 32)" \
  --from-literal=SECRETS_KEY="$(openssl rand -hex 32)" \
  --from-literal=BROWSERLESS_TOKEN="$(openssl rand -hex 32)" \
  --from-literal=PLUGIN_HOST_TOKEN="$(openssl rand -hex 32)" \
  --from-literal=POSTGRES_PASSWORD="$(openssl rand -hex 32)"

helm install flawtrail oci://ghcr.io/flawtrail/charts/flawtrail \
  --version VERSION -n pentest --set secrets.existingSecret=flawtrail
```

> **Keep a copy of `SECRETS_KEY`** in a password manager or a safe, now. Uploads and
> backups are encrypted with it, and without the exact value all of them are lost:
>
> ```sh
> kubectl -n pentest get secret flawtrail -o go-template='{{.data.SECRETS_KEY | base64decode}}'
> ```

The chart makes no secrets itself: one that came out different the next time would
cost you every upload. External Secrets and Sealed Secrets work too, with the same
keys in the Secret they make.

When everything runs, look up the first administrator's password and open the app
on <http://localhost:3000>:

```sh
kubectl -n pentest rollout status deploy/flawtrail-worker     # the last one to start
kubectl -n pentest logs deploy/flawtrail-web -c setup
kubectl -n pentest port-forward service/flawtrail-web 3000
```

Sign in right away: until then, anyone who can read that log can use the password. Is
it gone, because the pod was started again? Then
[make a new one](#the-other-commands). `helm test flawtrail -n pentest` checks
that the app answers and reaches its database.

### Your settings

Keep them in a file and give it to every `helm` command. This page calls it
`values.yaml`:

```yaml
secrets:
  existingSecret: flawtrail
origin: https://pentest.example.com
```

```sh
helm upgrade flawtrail oci://ghcr.io/flawtrail/charts/flawtrail \
  --version VERSION -n pentest -f values.yaml
```

`helm show values oci://ghcr.io/flawtrail/charts/flawtrail --version VERSION`
lists them all. Anything from `.env.example` that isn't there goes in `extraEnv`:

```yaml
extraEnv:
  - { name: NUXT_OAUTH_OIDC_ISSUER, value: "https://idp.example.com" }
  - { name: NUXT_OAUTH_OIDC_CLIENT_ID, value: pentest }
```

Passwords and keys go in the Secret, under their name from `.env.example`. After
changing it:

```sh
kubectl -n pentest rollout restart deploy -l app.kubernetes.io/instance=flawtrail
```

Never change `SECRETS_KEY`. `POSTGRES_PASSWORD` stays as it is too: the database in the
chart only reads it the first time.

## Open it to others

With an Ingress. `trustProxy` is `true` for one proxy, or how many there are: `2` for a
load balancer that speaks HTTP with the Ingress behind it.

```yaml
origin: https://pentest.example.com
trustProxy: true
ingress:
  enabled: true
  className: traefik
  host: pentest.example.com
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt
  tls:
    secretName: flawtrail-tls
```

Or with a Gateway that you have already:

```yaml
origin: https://pentest.example.com
trustProxy: true
httpRoute:
  enabled: true
  parentRefs: [{ name: gateway, namespace: gateways }]
  hostnames: [pentest.example.com]
```

What stands in front has to let through

- requests of 45 MB, for uploads. For ingress-nginx, that is the annotation
  `nginx.ingress.kubernetes.io/proxy-body-size: 45m`.
- connections that stay open: a websocket for writing together, and answers of the AI
  assistant that come word by word. Allow an hour, and don't collect answers before
  passing them on.

It also has to know the visitor's own address. Do all sign-ins in the audit log come
from an address in your cluster? Then set `externalTrafficPolicy: Local` on the Service
of your Ingress or Gateway.

## Your own PostgreSQL

The database in the chart is one small server without backups of its own or a second
one to take over. It is there to try things out. For real work, use a managed
PostgreSQL or an operator such as CloudNativePG, and turn on encryption of its disk. Its
address goes in the Secret. In the command that makes it, put this in place of the line
with `POSTGRES_PASSWORD`:

```sh
  --from-literal=DATABASE_URL='postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=verify-full'
```

And in the settings:

```yaml
postgresql:
  enabled: false
```

Flawtrail needs PostgreSQL 15 or newer, and is tested with 19. The user has to own the database, and needs no
other rights. If your provider has the extension `pg_trgm`, allow it: a [large asset inventory](INVENTORY.md#large-inventories)
is searched faster with it. Does the address belong to
PgBouncer in *transaction* mode? Then also put the one of the server itself in the
Secret, as `DATABASE_DIRECT_URL`.
[Why](OPERATIONS.md#behind-a-connection-pooler).

`sslmode=verify-full` encrypts the connection and checks who answers. Many providers
have an authority of their own for that. Put its certificate in a ConfigMap, and the
app trusts it, here and for the mail server, S3 and sign-in:

```sh
kubectl -n pentest create configmap our-authority --from-file=ca.crt
```

```yaml
caBundle:
  configMap: our-authority
```

With that, also add `&sslaccept=strict` to the address. Without it, the step that
updates the database encrypts its connection, but doesn't check who answers.

To move from the database in the chart to another one, make a
[backup](#back-up), change these settings, and [restore](#restore) it.

## Uploads

They are in a volume of 20 GB, which the chart makes. Most kinds of storage give a volume to one node at a
time (`ReadWriteOnce`), so the chart keeps everything that uses it on one node. With
storage that several nodes can use, set `uploads.volume.accessMode: ReadWriteMany`
before you install.

If you would rather have them in an S3-compatible bucket: the rights its key needs are
in [In an S3 bucket](OPERATIONS.md#in-an-s3-bucket). Put `S3_ACCESS_KEY_ID` and
`S3_SECRET_ACCESS_KEY` in the Secret, and:

```yaml
uploads:
  type: s3
  s3:
    endpoint: https://s3.eu-north-1.amazonaws.com
    region: eu-north-1
    bucket: your-bucket
```

Are there files in the volume already? Then keep it connected while they move:

1. Make a backup, and add this to the settings above:

   ```yaml
   uploads:
     volume:
       existingClaim: flawtrail-uploads
   ```

2. Run `helm upgrade`, and then `files:move`, one of
   [the other commands](#the-other-commands).
3. Take `existingClaim` out again. The volume stays until you delete it.

## When a node fails

As installed, everything runs once. When a part or its node fails, Kubernetes starts it
again somewhere else, and until then the app is away. For people to go on working:

1. **Bring a PostgreSQL that has a second server** to take over:
   [a managed one, or an operator](#your-own-postgresql). The one in the chart hasn't.
2. **Put the uploads where every node can reach them:** in a volume with
   `ReadWriteMany`, or in [a bucket](#uploads).
3. **Run two of each server:**

   ```yaml
   web:
     replicas: 2
     strategy: RollingUpdate
   worker:
     replicas: 2
   ```

The chart then spreads them over your nodes and zones, and lets a node be emptied only
while another web server runs. They need nothing else, such as Redis: what one has to
tell the other goes through PostgreSQL. An Ingress or Gateway can send people to any of
them. What they notice when one stops is in
[Several web servers](OPERATIONS.md#several-web-servers).

- **One of each is left:** the browser that makes PDFs, the spelling checker and the plugin
  host. When one of those stops, PDFs wait, and spelling or plugins are away until it runs
  again. People can go on writing.
- **A change of settings** goes unnoticed with `RollingUpdate`: a new web server answers
  before an old one stops. The step from one server to two is the exception: the one from
  before can leave a few requests without an answer when it stops.
- **A new version** still needs a moment without the app, see [Update](#update).

## Back up

Off until you choose where to. Read [Back up](OPERATIONS.md#back-up) first: it says what
is in a backup, how long they are kept, and why nobody can open one without
`SECRETS_KEY`.

**A volume,** best on other storage than the uploads. Give a claim you made, or let
the chart make one:

```yaml
backup:
  type: volume
  time: "02:00"          # in the time zone in `timezone`, which is UTC
  volume:
    storageClass: another-disk
    size: 50Gi
```

**A bucket** instead, best with another provider and
[a key that can't delete](OPERATIONS.md#a-bucket-nobody-can-wipe). Put
`BACKUP_S3_ACCESS_KEY_ID` and `BACKUP_S3_SECRET_ACCESS_KEY` in the Secret. Only the
worker and the commands below get them.

```yaml
backup:
  type: s3
  s3:
    endpoint: https://s3.eu-west-1.amazonaws.com
    region: eu-west-1
    bucket: your-backups
```

Snapshots of the volumes are no replacement: they lie on the same storage, and nobody
checks whether they can be read.

## The other commands

They run in a pod of their own, `tools`, which does nothing else. Where OPERATIONS.md
says `docker compose run --rm tools`, write
`kubectl -n pentest exec deploy/flawtrail-tools -- node scripts/tools.mjs`:

```sh
tools() { kubectl -n pentest exec deploy/flawtrail-tools -- node scripts/tools.mjs "$@"; }

tools admin:password                  # a new one-time password for the administrator
tools backup                          # make a backup now
tools backup:list                     # which ones there are
tools backup:check latest             # read all of one, changes nothing
tools files:move                      # move uploads from the volume to the bucket
```

| In OPERATIONS.md | Here |
|---|---|
| `docker compose logs tools` | `kubectl -n pentest logs deploy/flawtrail-web -c setup` |
| `docker compose logs web` | `kubectl -n pentest logs deploy/flawtrail-web` |
| `docker compose stop web worker` | `kubectl -n pentest scale deploy/flawtrail-web deploy/flawtrail-worker --replicas=0` |
| `docker compose up -d` after stopping | the same with `--replicas=1`, or as many as in your settings |
| `docker compose up -d` after a change in `.env` | `helm upgrade`, as [above](#your-settings) |
| `docker compose exec postgres … -U flawtrail … flawtrail` | `kubectl -n pentest exec statefulset/flawtrail-postgresql -- … -U flawtrail … flawtrail` |

The pod has the keys to everything, like the worker. If you would rather not have it
there all the time, set `tools.enabled: false`, and turn it on when you need it.

## Restore

Read [Restore](OPERATIONS.md#restore) first. With the function `tools` from above:

```sh
kubectl -n pentest scale deploy/flawtrail-web deploy/flawtrail-worker --replicas=0
tools backup:restore                                 # shows which ones there are
tools backup:restore 2026-12-24-020004-9f3a
kubectl -n pentest scale deploy/flawtrail-web deploy/flawtrail-worker --replicas=1
```

If it says that something still uses the database, wait until both have stopped. Start
as many as there were, the way you stopped them: Helm 4 refuses an upgrade while it finds
another number. When you change `web.replicas` or `worker.replicas` some time after, it
says that `kubectl` owns the number: add `--force-conflicts` once.

On a new cluster, make the Secret with the `SECRETS_KEY` from then, and install with the
same `backup` settings, with the old volume in `backup.volume.existingClaim`. Don't sign
in, and restore as above.

When you only try it, add `--trial`, and don't start the app like this: its backups would
end up among the real ones. Run `helm uninstall`, which keeps the volumes, and install it
again without the `backup` settings.

## Update

1. Read `CHANGELOG.md` for the versions in between.
2. **Back up:** `tools backup`.
3. `helm upgrade` with the new `--version`, as [above](#your-settings). With
   `strategy: RollingUpdate` in your settings, add `--set web.strategy=Recreate` this once:
   the version before can't work in a database that was updated.

The app is away for a moment, usually less than a minute: the old one saves what people
are writing and stops, the database is updated, and the new one starts. Browsers connect
again by themselves.

When it stays away, `kubectl -n pentest logs deploy/flawtrail-web -c setup` names
the step that failed. [When an update fails](OPERATIONS.md#when-an-update-fails) says what
to do. To go back to the version before:

```sh
helm rollback flawtrail -n pentest
```

If other steps came before the one that failed, the old version also needs its own
database back:

```sh
kubectl -n pentest scale deploy/flawtrail-web deploy/flawtrail-worker --replicas=0
kubectl -n pentest exec statefulset/flawtrail-postgresql -- dropdb -U flawtrail --if-exists --force flawtrail
kubectl -n pentest exec statefulset/flawtrail-postgresql -- createdb -U flawtrail flawtrail
tools backup:restore                                 # choose the one from before the update
kubectl -n pentest scale deploy/flawtrail-web deploy/flawtrail-worker --replicas=1
```

`dropdb` removes the database, so check that backup with `tools backup:check` before.

## A public demo

[What it is, and what visitors can't do](OPERATIONS.md#a-public-demo). Give it a release and
a database of its own:

```yaml
demo:
  enabled: true
  resetEvery: 30      # minutes
```

`tools demo:reset` starts it over at once.

## Argo CD and Flux

The chart comes out the same every time, so both can apply it. Two things to know:

- Make the Secret outside of the chart, before the first sync.
- Before a restore, turn off automatic syncing and self-healing. They would start the
  app again in the middle of it.

## Monitoring

[Monitoring](MONITORING.md) says what is sent and what never is. Here:

```yaml
telemetry:
  endpoint: http://alloy.monitoring:4318     # OTLP over HTTP
  headersFrom: { name: telemetry, key: headers }     # a Secret of yours, only if it needs one
  resourceAttributes: { deployment.environment.name: production }
  dashboard:
    enabled: true        # for the sidecar of the Grafana chart
```

## Limits

- A new version means a short break, also with several web servers.
- A volume that belongs to one node has to be released first when that node fails. It
  can take several minutes before the app starts on another one.
- Kubernetes has no limit per pod for the number of processes, as `compose.yaml` has.
  Your nodes can set one: `podPidsLimit` of the kubelet.
- There is no folder for plugins of your own (`PLUGIN_FOLDER`). In the app, **Settings →
  Plugins → Install from a file** does the same.
- The DNS of the cluster is taken to be in `kube-system`. PDFs fail when it is
  somewhere else: say where in `networkPolicy.dns`.
- On nodes with SELinux, such as Bottlerocket, pods that share a volume need the same
  level: `podSecurityContext: { seLinuxOptions: { level: "s0:c123,c456" } }`.

All pods fit the *restricted* Pod Security Standard, with a read-only disk and without
access to the Kubernetes API.

## Remove it

```sh
helm uninstall flawtrail -n pentest
```

That leaves the volumes with the database, the uploads and the backups, and your Secret.
With the same name and the same Secret, a new installation goes on where this one
stopped. To delete them too, for good:

```sh
kubectl -n pentest delete pvc -l app.kubernetes.io/instance=flawtrail
kubectl -n pentest delete secret flawtrail
```
