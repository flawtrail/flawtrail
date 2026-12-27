# Plugins and report themes for Flawtrail

What people running Flawtrail can add from **Settings → Plugins → Browse** and
**Settings → Report themes → Browse**. `catalog.json` lists everything with the
SHA-256 of each file, and `catalog.json.sig` is the keeper's signature on that
list. Flawtrail uses a file only when both fit.

| Trust | Means |
|---|---|
| Official | Made by the people behind Flawtrail |
| Reviewed | Made by someone else. The keeper looked through this exact version |
| Not reviewed | Listed so it can be found. Nobody has looked at it |

Trust belongs to one version. A new version starts over, and a listed version
never changes: fix a mistake with a new version.

## Share a report theme

1. In Flawtrail, choose **Share this theme** in the theme's menu. It takes your
   company out, puts an invented one in, and saves a file.
2. Add the file to `themes/` in a pull request. That is all: the keeper lists
   it.

Share only what you may pass on. A font needs a licence that allows it (most
bought fonts don't), and so does a picture. Look for your company's name, or a
client's, in the pages Flawtrail shows you before it saves the file.

## Share a plugin

1. Build the file with `flawtrail-plugin build --out plugins`.
2. List it: `flawtrail-plugin catalog add catalog.json plugins/<file> --trust unreviewed --notes "What changed"`.
   The list gets the plugin's own icon (`icon.svg` beside its `plugin.json`) too.
3. Open a pull request with both. Say where the source is and which commit the
   file was built from.

## For the keeper

The checks on a pull request read the files and never run them. They can't tell
whether a plugin is honest, or whether somebody may give a font away.

Before you merge a **theme**:

1. Read what the check wrote about it: its company, fonts, pictures,
   components, and addresses in its code.
2. Import the file in a Flawtrail of your own and look at every page. Is a real
   company in it, or a picture that isn't theirs to share?
3. Check that each font's licence is what the file says.
4. List it: `flawtrail-plugin catalog add catalog.json themes/<file> --trust reviewed --notes "First version"`.

Before you merge a **plugin**:

1. Check out the source at the commit the author named, build it, and compare
   the SHA-256.
2. Read the code in the file. Does it use everything it asks for? Does it send
   anything the README doesn't mention? Could its name or icon pass for
   somebody else's?
3. Set the trust you can stand for: run `catalog add` again with `--trust reviewed`.

After merging, sign on your own computer and push the list with its signature:

```sh
flawtrail-plugin catalog sign catalog.json --key signing.pem
```

The key never belongs in this repository or in its automation: whoever has it
decides what every Flawtrail that reads this list may install. A signature is good
for 90 days, so sign again before then even when nothing changed. A weekly check in this
repository fails when 45 days are left, and GitHub writes to you about it.

Something harmful got in, or something nobody may share? Withdraw it, sign and
push. Every Flawtrail that reads the list stops that version of a plugin by
itself. A theme can't do harm by itself, so there Flawtrail tells the people who
use it and stops offering it.

```sh
flawtrail-plugin catalog withdraw catalog.json <id> <version> --reason "What is wrong"
flawtrail-plugin catalog withdraw catalog.json <id> <version> --reason "What is wrong" --theme
```
