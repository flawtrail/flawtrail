# Installing, updating and backing up

For whoever runs Flawtrail. The commands work in bash and in PowerShell, from the
folder with `compose.yaml` or `docker-compose.yml`. Without Docker, write `pnpm`
instead of `docker compose run --rm tools`. On a cluster, read [On Kubernetes](KUBERNETES.md) first: it
has the same commands for there.

## Install

You need Docker and about 4 GB of memory, on Intel or ARM. In an empty folder, with the
version from [the releases](https://github.com/flawtrail/flawtrail/releases) in the place of `VERSION`:

```sh
curl -LO https://github.com/flawtrail/flawtrail/releases/download/vVERSION/compose.yaml
docker run --rm -v "${PWD}:/here" ghcr.io/flawtrail/flawtrail/tools:VERSION setup:env    # writes .env with random secrets
docker compose up -d                           # downloads and starts everything
docker compose logs tools                      # shows the first administrator's password
```

To check that an image was built from this repository, and not by somebody else:
`gh attestation verify oci://ghcr.io/flawtrail/flawtrail/web:VERSION --repo flawtrail/flawtrail`.

### From the source

The same in a copy of the repository, for a version you have changed. Wherever
this page says `docker compose up`, add `--profile app` and `--build`.

```sh
node scripts/setup-env.mjs                     # writes .env with random secrets
docker compose --profile app up -d --build     # builds and starts everything
docker compose logs tools                      # shows the first administrator's password
```

### The first time


Open the app and sign in with the address and password from the log. Flawtrail
then asks for your name, your own address and a new password, and opens nothing
else until you have given them. After that the password in the log is useless.
Until then, anyone who can read the log can use it, so sign in right away.

Before you invite anyone, set `NUXT_PUBLIC_ORIGIN` in `.env` to the address people
use, put a [reverse proxy](#behind-a-reverse-proxy) with TLS in front, and
[set up backups](#back-up). The README has the other settings.

For a look around with example data instead, run
`docker compose run --rm tools db:seed` on a new installation. It adds
people who share one password, so keep it away from real work.

### Without Docker

To run the finished app on your own computer, on Windows, macOS or Linux. It
needs Node.js 24 and a PostgreSQL server: `pnpm db:up` starts one in Docker, or put
the address of yours in `DATABASE_URL`.

```sh
corepack enable
pnpm install
pnpm setup:env      # .env with random secrets
pnpm db:setup       # prints the first administrator's password
pnpm start          # builds what has changed, then http://localhost:3000
```

- Only this computer can open it. `HOST=0.0.0.0` in `.env` lets others in; put a
  [reverse proxy](#behind-a-reverse-proxy) with TLS in front first.
- For another port, set `PORT` in `.env`, and the same port in
  `NUXT_PUBLIC_ORIGIN` and `RENDER_ORIGIN`.
- PDFs use the Chrome that `pnpm install` downloads, or the one in
  `PUPPETEER_EXECUTABLE_PATH`.
- Don't run `pnpm dev` from the same folder at the same time.

For a team, use Docker. There, the browser that makes PDFs and the plugins are
shut in, without internet and without your files. Here they run as you.

### Behind a reverse proxy

Set `TRUST_PROXY=true` in `.env`, or the number of proxies when there are more: `2`
for a load balancer with nginx behind it. Flawtrail then takes the visitor's address
from `X-Forwarded-For`, counted from the right, for the audit log and for how
often somebody may try to sign in.

- Without it, everyone looks like the proxy. Twenty wrong passwords from anyone
  then keep all of you out for ten minutes. The log of `web` says so when it
  happens.
- Every proxy must add the caller's address to `X-Forwarded-For`, and the last one
  must pass on `Host` and `X-Forwarded-Proto`. In nginx:

  ```nginx
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;      # writing together
    proxy_set_header Connection "upgrade";
    client_max_body_size 45m;
    gzip on;                                     # pages and data, about a tenth of the size
    gzip_proxied any;
    gzip_types application/json;
  }
  ```

  Scripts and styles are packed already.

- With an `https://` address in `NUXT_PUBLIC_ORIGIN`, browsers are told to come by
  https only for the next half year (`Strict-Transport-Security`). So keep a
  certificate on that name.

- Leave it out when people can also reach the app without the proxy: they could
  then claim any address.

### Several web servers

One is enough for most teams. With two, people go on working when one of them fails. On
Kubernetes [that is a setting](KUBERNETES.md#when-a-node-fails). `compose.yaml` starts one
of everything: for a second `web` on another machine, you need a setup of your own, with a
load balancer in front.

- **They share one PostgreSQL,** and need nothing else, such as Redis. What somebody
  writes reaches people on the other server through it, in well under a second. Give the
  database a second server too, or it is the one thing that everything waits for.
- **Uploads** are in a folder that every server can write in, or in
  [a bucket](#in-an-s3-bucket).
- **The settings are the same on each:** above all `DATABASE_URL`, `NUXT_APP_SECRET`,
  `SECRETS_KEY` and `TRUST_PROXY`, and the files in `PLUGIN_FOLDER`.
- **The load balancer** can send anybody to any of them. It has to ask each one for
  `/api/health` every few seconds, and leave out those that don't answer with 200. It also
  has to let through websockets on `/collab`, and may close one after 60 seconds of
  silence, not sooner.
- **Connections:** each web server needs one more than its pool (`DATABASE_POOL_MAX`, 10).
- **New versions:** stop all web servers of the version before, then start the new one.

When one stops, the browsers that were connected to it say "Reconnecting" and go to
another one, usually within a few seconds. When it hangs without closing its connections,
that can take up to about a minute. What people typed stays on their page meanwhile and is
sent then, so they shouldn't close it. The others see their cursors go after about 20
seconds.

When the database goes to its second server, the counts of wrong passwords start again,
and nobody can sign in until it is there.

#### Behind a connection pooler

PgBouncer in *transaction* mode gives out a connection for one transaction at a time.
Migrations and backups hold on to theirs for longer, and web servers listen to each other
on one. So put the address of PostgreSQL itself in `DATABASE_DIRECT_URL`, beside the one of
the pooler in `DATABASE_URL`.

Does the log of `web` say "This server can't hear what others say over the database"? With
one web server, that means nothing. With several, that address is missing or wrong. No text
gets lost, but what is written on another server shows up only after a few seconds and
without cursors, and a PDF can miss the last words.

### Email

**Settings → Email** tells people when something waits for them: new findings,
deadlines, retests, reviews, comments, tests people ask for and more. It needs a mail
server that takes mail over SMTP, an address to send from, and `NUXT_PUBLIC_ORIGIN`,
because every link in an email starts with it. Without a proper address there, email
can't be turned on. Save, send yourself a test, then turn it on.

- **Encryption:** STARTTLS (port 587) and TLS (port 465) are both required once
  chosen: without them, or with a certificate that isn't valid for the server's
  name, nothing is sent. For a mail server with a certificate from your own
  authority, mount that authority's certificate into the `web` and `worker`
  containers and point `NODE_EXTRA_CA_CERTS` at it. *None* sends everything
  readable, the password too: only for a server on the same machine or in a
  closed network.
- **The password** is stored encrypted, never shown, and only used for the
  server, port and encryption it was given for. Changing one of them clears it.
- **Email content:** only what kind of thing waits, how many, and for which
  system or engagement code. One about
  [old data that will be deleted](OLD-ENGAGEMENTS.md#delete-after-a-time) also says what
  goes, and when. *Include finding titles* adds number, title, severity and due date.
  Think twice: mail is forwarded and kept, and a title often says where the weakness is.
  The subject never names a finding.
- **Recipients:** active people with something to do, never about what they did
  themselves. Everyone chooses under **Settings → Notifications**. Just before
  sending, the worker checks that they may still open what it is about. An email
  that has left can't be taken back when somebody loses access later.
- **When it fails:** the worker tries seven times over about 21 hours. **Settings
  → Email** shows how the latest ones went, and **Settings → Status** whether the
  mail server lets the worker in. If the connection breaks at the very end,
  nobody knows whether the email arrived. It is then shown as not sent and not
  repeated.
- "Sent" means that the mail server took it. If it ends up as spam, look at SPF,
  DKIM and DMARC for the address you send from.

### Nobody can sign in any more

```sh
docker compose run --rm tools admin:password
```

prints a new one-time password for the administrator, and signs them and the apps they
connected out. With several, add the
address of the one who needs it. When password sign-in is turned off and single
sign-on doesn't work, add `--turn-on-passwords`.

An administrator with two-factor authentication still needs a code after the new password.
When the phone and the recovery codes are both gone, remove it too:

```sh
docker compose run --rm tools admin:password name@example.com --remove-second-step
```

The audit log shows all of this.

### Somebody lost their phone

1. They sign in with a recovery code: **Use a recovery code instead**, below the
   code. Then they turn two-factor authentication off and on again under **Your account**,
   with the new phone.
2. Without recovery codes, an administrator opens them under **Settings → People**
   and chooses **Remove two-factor authentication**. That signs them out everywhere. Make sure it
   really is them asking: afterwards their password is enough. If the phone was
   stolen, set a new password there as well.
3. For the only administrator, use the command above.

When nobody's codes are accepted any more, look at the server's clock: a code is
right for about a minute and a half around the time it was made.

## Back up

Three things belong together:

| What | Where | Without it |
|---|---|---|
| The database | the `pgdata` volume | Everything is gone |
| Uploads: evidence, images, delivered PDFs | the `uploads` volume, or [your bucket](#in-an-s3-bucket) | Findings lose their evidence, and delivered reports can't be downloaded |
| `SECRETS_KEY` | `.env`, next to `compose.yaml` or `docker-compose.yml` | **Every upload and every backup is lost**, and stored keys and tokens (AI, sign-in, plugins, webhooks, the mail server's password) have to be entered again. The private keys of a plugin, such as Letterbox, come back only from [a saved copy](PLUGINS.md#keys-of-a-plugin). Passwords on PDFs have to be made again, under each engagement's *Settings*. Codes from authenticator apps stop working too: people sign in with a recovery code and set up their second step again |

Flawtrail backs up the first two every night. The third one is up to you.

> **Without `SECRETS_KEY` a backup is useless.** Every backup is encrypted with
> it, and it is never in one. Without the exact value there is no way to open a
> backup, for you or for us. Keep a copy in a password manager or a safe, not next
> to the backups, and check that it is there before you need it.

### Set it up

Backups go to a folder, or to an S3 bucket if you would rather have that. Put one of the
two in `.env`, then `docker compose up -d`. The first backup is made right away, or as
soon as somebody has signed in to a new installation. **Settings → Backups** shows how it
went and has a button for one more. Give every installation a folder or a bucket of its
own.

**A folder:** `BACKUP_DIR=/mnt/backups/pentest`, the full path. Choose another disk
or a share on another machine: a backup beside the original is lost with it. With
the disk connected, make a folder on it and give it to the user the app runs as in
Docker:

```sh
sudo mkdir -p /mnt/backups/pentest
sudo chown 1000 /mnt/backups/pentest
```

Flawtrail never does this itself, and use a folder on the disk, not the top of it
(`/mnt/backups`). Then a disk that isn't connected shows: the folder isn't there, or
Docker made an empty one that the app can't write in, and the backup fails instead
of ending up on the wrong disk.

**An S3 bucket,** instead of a folder: the five `BACKUP_S3_` settings in `.env.example`.
Best with another account or provider, and never the bucket for uploads, if you have
one. See [a bucket nobody can wipe](#a-bucket-nobody-can-wipe).

| Setting | Without it | |
|---|---|---|
| `BACKUP_TIME` | `02:00` | In the time zone of the server: UTC in Docker, unless `TZ` is set |
| `BACKUP_KEEP_DAYS` | `7` | In a folder: the backups of so many days are kept |
| `BACKUP_KEEP_WEEKS` | `4` | In a folder: so many weeks, one for each |

### What happens at night

- The worker reads the whole database as it is at one moment, compresses it and
  encrypts it before it leaves the server. Everybody can go on working.
- Uploads in the `uploads` volume are copied too, only the new ones, because an
  upload never changes. Uploads in a bucket aren't: back that bucket up with the
  tools of your storage.
- It reads the database and the new uploads back. Only then does the backup count.
  In a folder, the first backup of a week also reads all uploads that were copied
  before, and copies the damaged ones again.
- In a folder, old backups are removed, and then the uploads that no backup needs
  any more. When new backups fail, the old ones stay.
- When an upload can't be read on the server, the backup says how many it misses,
  and the copies from before are kept.
- When it doesn't work, it is tried twice more within about half an hour. Then
  everybody who may change the settings gets an [email](#email), if email is on,
  and **Settings → Status** says what is wrong. A [webhook](WEBHOOKS.md) can listen
  for `backup_failed` and `backup_incomplete`.

A worker that isn't running can't send an email. If somebody has to know that too,
watch Settings → Status, or let your own monitoring look for a new folder in `daily`
or `weekly` every day.

Left out on purpose: sessions, the apps people connected (they connect them again),
[reports by link](FIRST-STEPS.md#a-report-by-link) (make new ones), the job queue and the
readings on the status page.

A picture that was blacked out in Flawtrail, or evidence that was deleted, is still in
the backups from before. In a folder it is gone when the last of those is. In a
bucket it stays, see below. The same goes for an engagement that is
[locked](#what-is-locked-or-deleted).

### By hand

```sh
docker compose run --rm tools backup                  # make one now
docker compose run --rm tools backup:list             # which ones there are
docker compose run --rm tools backup:check latest     # read all of one, changes nothing
```

`backup:check` decrypts everything, uploads too. Run it now and then.

### A bucket nobody can wipe

Somebody who breaks into the server finds the key to the bucket. So give that key
no right to delete:

1. Make a bucket that nobody else can read, with **versioning on**. Without it, a
   key that can add a file can also overwrite one.
2. Make an access key for it with only these rights:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject"], "Resource": "arn:aws:s3:::your-backups/*" },
       { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::your-backups" }
     ]
   }
   ```

3. Let the bucket itself remove old backups, with a lifecycle rule for each of these
   folders. The first backup of a week is in `weekly`, the others in `daily`:

   | Folder | Remove after | Old versions after |
   |---|---|---|
   | `daily/` | 8 days | 8 days |
   | `weekly/` | 30 days | 30 days |
   | `before-restore/` | 30 days | 30 days |

   **No rule for `uploads/`.** Each upload is copied there once, and all backups
   share it. That also means that deleted evidence stays there. To get rid of it
   for good, start with an empty bucket and delete the old one after a month.

Rules count days, also when no new backups come in. After a month without one, the
last one is gone. So look at that email.

### What is locked or deleted

[Locking an engagement](OLD-ENGAGEMENTS.md) and deleting after a time reach what is in
Flawtrail now. What was copied before still has all of it:

- **Backups in a folder:** until the last one from before is removed, after about four weeks unless you
  changed `BACKUP_KEEP_WEEKS`. To be rid of it sooner, make a new backup, check it, and then delete the older
  folders in `daily` and `weekly`. The next backup removes the uploads that none needs any more.
  What a restore has saved in `before-restore` goes after the same time, once there are backups that
  are that much newer.
- **Backups in a bucket:** the rows go with your lifecycle rules. The files in `uploads/` stay until you
  start with an empty bucket, see above.
- **Your own copies:** dumps, snapshots of volumes or of the whole server, and archived logs of PostgreSQL.
- **The disk:** what a database or a file system deletes can be on the disk for a while longer. Encrypt the disk.

The locked file is in the place for uploads, in parts of 32 MB, and is in every backup like other uploads. It is
encrypted with the passphrase, and then with `SECRETS_KEY` like every upload. So **it takes both to open one**:
keep `SECRETS_KEY` as long as you have locked engagements. You don't have the passphrase, and there is no
command that opens a file without it.

- After you restore a backup, an engagement is as it was then: open, if it was locked later.
  One that was unlocked and locked again since needs the passphrase from before. So keep old
  passphrases as long as you keep backups.
- An update never needs you to unlock anything first. A file that an older version made is brought up to
  date while it is unlocked. An older version can't open a file of a newer one.
- Locking needs room for the engagement's files once more, until the originals are deleted. The worker
  does it, one engagement at a time. It tries every file out in a schema of its own in the database before it
  deletes anything, so the database user must be allowed to make one. It is, unless you took that away.
- When it is interrupted, by a restart for example, it starts again or goes on. Nothing is deleted before
  the file was read back and compared.

How the encryption works: [Architecture, Locking away](ARCHITECTURE.md#locking-away).

### Without Flawtrail's own backup

You can also back up with the tools of PostgreSQL and copy the uploads yourself:
the database first, then the uploads, so that every file the database mentions is
there. Such a copy of the database isn't encrypted and holds everything your testers
found.

```sh
mkdir backup
docker compose exec postgres pg_dump -U flawtrail -Fc -f /tmp/flawtrail.dump flawtrail
docker compose cp postgres:/tmp/flawtrail.dump backup/flawtrail.dump
docker compose exec postgres rm /tmp/flawtrail.dump
docker compose cp web:/data/uploads backup/uploads
```

## Restore

The commands need the `SECRETS_KEY` and the `BACKUP_` settings from then in `.env`.

```sh
docker compose stop web worker
docker compose run --rm tools backup:restore                 # shows which ones there are
docker compose run --rm tools backup:restore 2026-12-24-020004-9f3a
docker compose up -d
```

On a new machine there is nothing to stop. Don't start the app first either: the
restore starts the database itself.

- It reads the whole backup first. When something in it is damaged, or `SECRETS_KEY`
  is another one than then, it says so and changes nothing.
- When there is work in this installation already, it stops and says how much. With
  `--replace` it goes on, and first saves what is there now in `before-restore`.
- The database is replaced completely or not at all. After that, the uploads that
  are missing or damaged are put back. Should that stop halfway, it says how to go on.
- A backup from an older version is brought up to date. One from a newer version
  needs that version of Flawtrail.

**Before you let people in:** accounts, roles, passwords and API keys are as they
were when the backup was made. Somebody who has left since can sign in again, and a
key that was revoked since works again. Everybody has to sign in again.

**Try it once before you need it**, on another machine, and add `--trial`. That turns
off email, webhooks and plugins, or the copy writes to your people and changes things
in other systems. Take the `BACKUP_` settings out of `.env` again before you start the
app there, or its backups end up among the real ones.

### A dump made with PostgreSQL's tools

```sh
docker compose stop web worker
docker compose cp backup/flawtrail.dump postgres:/tmp/flawtrail.dump
docker compose exec postgres dropdb -U flawtrail --if-exists --force flawtrail
docker compose exec postgres createdb -U flawtrail flawtrail
docker compose exec postgres pg_restore -U flawtrail -d flawtrail --exit-on-error /tmp/flawtrail.dump
docker compose exec postgres rm /tmp/flawtrail.dump
docker compose cp backup/uploads/. web:/data/uploads
docker compose run --rm --no-deps --user root web chown -R node:node /data/uploads
docker compose up -d
```

`dropdb` removes the database that is there now. Open a finding with a screenshot
before you let people in. When the picture stays away and `docker compose logs web`
says that it was encrypted with another `SECRETS_KEY`, put the right one in `.env`
and start again: what people upload with the wrong one can't be read with the right
one.

## Where uploads are kept

In a folder, without setting anything up: the `uploads` volume in Docker, or
`UPLOADS_DIR` without it. That is all most teams need. [An S3 bucket](#in-an-s3-bucket)
is an option, for example when your other files are in one already.

Every file (evidence, pasted images, logos, fonts, reports as PDF or Word) is encrypted
with AES-256-GCM before it leaves the app, with a key made from `SECRETS_KEY`.
That can't be turned off. A file that was changed or swapped in the storage isn't
shown. Never change `SECRETS_KEY`: there is no command yet that encrypts
everything again with a new one.

The original of every picture is kept exactly as it was uploaded. Findings show a smaller
copy of a large screenshot, and reports hold screenshots without loss unless there are so
many that the file would be too large to keep: then the largest become JPEGs.
Those copies take some room in the same place, usually less than half of what the originals
do. They are encrypted too, go with their original, and aren't in backups: they are made again when somebody looks.

It protects the files when someone gets hold of a disk, a volume, a bucket or a
backup. It does **not** protect:

- **The database.** Findings, comments, HTTP requests and responses and the names
  of files are in PostgreSQL as readable text. Put it on an encrypted disk, or
  use a managed database with encryption.
- **A server that somebody has broken into.** It has the key, or it couldn't show
  the files.
- **How many files there are, how large, and the SHA-256 of each.** That hash is
  its name, so someone who has a file already can tell that you have it too.

### What takes up space

**Settings → Status** begins with how much Flawtrail keeps and what that is: evidence, the asset inventory, backups, reports,
findings and engagements, and themes and plugins. Press a part to see what is in it. Below the bar is how full the disk with the
uploads is. With a bucket there is no such line.

- Files count with their size as they were uploaded, and once, also when the same file was added several times.
- The database counts with its indexes, as PostgreSQL says it. After you delete a lot, a table stays as large for
  a while, and uses that room for what comes next.
- Backups count with everything that lies in their folder or bucket. The worker measures it after each backup.

When something large could be smaller, **Free up space** says what, how much it takes up and which setting that is: fewer backups, a
shorter history of assets, less of what sources sent, or no originals of screenshots that were blacked out long ago. Nothing is deleted from that page.

### In an S3 bucket

You only need this if you would rather have uploads in a bucket than in the folder.
Any S3-compatible storage should do: Amazon S3, MinIO, Cloudflare R2, Ceph and
others. It is tested with MinIO.

1. Make a bucket that nobody else can read, and an access key for it with only
   these rights:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], "Resource": "arn:aws:s3:::your-bucket/*" },
       { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::your-bucket" }
     ]
   }
   ```

   Without `ListBucket`, Amazon says "access denied" about a file that isn't there.
2. Put the `S3_` settings in `.env`. `.env.example` has them all. Flawtrail doesn't
   start with half of them.
3. `docker compose up -d`, and look at "File storage" in Settings →
   Status. New files go to the bucket from now on, and the ones in the volume can
   still be read.
4. Are there files in the volume already? Make a backup, then move them:

   ```sh
   docker compose run --rm tools files:move
   ```

   People can go on working meanwhile, and you can stop it and start it again: a file
   leaves the volume only after its copy in the bucket was read back. What can't be moved
   is named and stays where it was.

People never get an address in the bucket: every download goes through Flawtrail,
which checks who asks. When the bucket keeps old versions, evidence that is
deleted in Flawtrail stays there as an old version until your rules remove it.

A file is the same in a folder and in a bucket. To go back, or to another bucket,
copy the files with any tool, keep their names, and change the settings.

## Update

Administrators see in Settings when a new version is out. When it fixes a security vulnerability in
the version you run, they see it on their home page too, until you have updated. With [email](#email) set up,
each of them also gets one email about it, from your own mail server, and can turn that off under
Settings → Notifications.

The server asks GitHub twice a day, or again after an hour when it got no answer, and doesn't say which
version it runs. With several web servers, each asks. Without internet access, or when
`NUXT_PUBLIC_SOURCE_URL` points somewhere other than GitHub, nobody is asked.

Every six hours it also reads the [signed list](PLUGINS.md#the-signed-list) of plugins and report
themes, from GitHub too, and sends nothing about you. That has a switch of its own under
Settings → Plugins → Sources, and `PLUGIN_CATALOG_URL=off` in `.env` turns it off for good.

Under Settings → Status you choose which versions you hear about, or turn it off:

- **Stable**, for daily work. This is what a new installation has.
- **Stable and beta**: nearly finished, to try before everybody gets them.
- **Stable, beta and alpha**: early, and not for real findings.

Nothing is installed by itself, and new versions of plugins and
[report themes](THEMES.md#new-versions) wait until you take them. The way back from a trial
version is the backup you made before it.

1. Read `CHANGELOG.md` for the versions in between.
2. **Back up:** `docker compose run --rm tools backup`, or as above.
3. Put the `compose.yaml` of the new version in place of the old one. Keep `.env`.

```sh
docker compose up -d
```

`tools` updates the database first, and the app starts only when that worked.
Updates go forwards only. To go back to an older version, restore the backup you
made before.

In development, or without Docker: `pnpm install`, then `pnpm db:setup`, then start
it again.

### What `pnpm db:setup` does

- It applies the migrations in `packages/db/prisma/migrations` that this database
  doesn't have yet, each one once.
- It adds built-in roles that are missing. Roles you have changed stay as they are.
- In an empty installation it adds the starter library and the first
  administrator.
- It recognises report themes that came with Flawtrail, so they can get
  [new versions](THEMES.md#new-versions). Nothing in them changes.
- It says when there are uploads that still have to [move to the bucket](#in-an-s3-bucket).

It is safe to run at any time.

### When an update fails

The app stays down, and `docker compose logs tools` names the migration that
failed. Each one happens completely or not at all, so your data is as it was
before that step.

- **Something was in the way**, such as a full disk or a lost connection: fix it
  and start again. It goes on where it stopped.
- **Anything else:** go back to the version you had. If it was the first
  migration of the update that failed, the old version starts as it is. If
  others came before it, the old version needs its own database back. With the old
  version in place:

  ```sh
  docker compose stop web worker
  docker compose exec postgres dropdb -U flawtrail --if-exists --force flawtrail
  docker compose exec postgres createdb -U flawtrail flawtrail
  docker compose run --rm tools backup:restore                 # choose the one from before the update
  docker compose up -d
  ```

  `dropdb` removes the database, so run `docker compose run --rm tools backup:check`
  with the name of that backup before it. In both cases,
  [report it](../CONTRIBUTING.md), with the message but without names, addresses
  and anything from your findings.

## A public demo

A demo is an installation with the example organisation that anybody may walk into.
Visitors choose who they want to be: the security lead, a pentester, a system owner or
somebody at a customer. There are no passwords, and every half hour it is emptied
and filled again.

**It needs an installation of its own**, with its own database and its own uploads. In
`.env`:

```sh
DEMO=true
DEMO_RESET_EVERY=30      # minutes, from 10 to 1440
```

Then start it as usual. `pnpm db:setup`, which the containers run first, marks the empty
database as a demo and fills it. In one that is in use it stops and changes nothing, and
without that mark nothing is ever emptied, whatever `DEMO` says.

What visitors can do: write and review findings, work together in the same text, sort
what agents reported, retest, accept risks, ask for a test and plan it, and make the report as PDF, or as Word for
the roles that have it. The planner, the toolbox and the Markdown export are installed
too, when [the plugin host](PLUGINS.md#for-operators) runs: they come with Flawtrail and reach no
other host. What is off, on the server and not only in the pages:

- uploading files, and importing scans and findings;
- installing, setting up and removing plugins;
- report themes, components, webhooks, email and AI;
- accounts, roles, agents, API keys and all settings;
- reports by link, locking engagements away, and deleting after a time;
- the API and MCP.

Requests are small and counted per address, so set `TRUST_PROXY`
[behind a reverse proxy](#behind-a-reverse-proxy). A demo doesn't keep the addresses or
browsers of visitors, asks search engines to stay away, and starts over early when its
database and files grow past 500 MB. Visitors see what others write until then. When something
has to go at once:

```sh
docker compose run --rm tools demo:reset
```

Don't turn on backups, email or AI for it, and put it on another host name than an
installation with real findings.
