# Translating Flawtrail

People who use Flawtrail translate it. You can add your language, finish one that
somebody has started, or correct a single word. You don't have to be a programmer: the
texts are in files of their own, and nothing in the code names a language.

There are two parts, and one is worth doing without the other:

- **The fixed texts in reports**, such as *Contents*, *Severity* and *Recommendation*.
  About 330 short texts in one file, `reports.json`. With those translated, people can
  choose your language for their reports.
- **Flawtrail itself**: menus, pages, errors and emails, in the other files.

The texts of most pages are still being moved from the code to these files. Until a
page has been moved it is in English for everybody. So the files grow with each
version, and there will be more to translate later.

## Where the texts are

Each language is a folder in [`locales`](https://github.com/flawtrail/flawtrail/tree/main/locales),
named after its code, with the same files in it:

```
locales/
  en/           English, which the others are translated from
    reports.json
    signin.json
    home.json
    …
  nb/           Norwegian Bokmål
```

A code is two or three letters, such as `de` or `nb`. Add a country only where the
language differs between countries: `pt-BR` and `pt-PT`.

## Correct something

Open the file on GitHub, choose the pencil, change the text and send it as a pull
request. The checks say if something is wrong with it.

## Start a language

Get Flawtrail running first, as [CONTRIBUTING.md](../CONTRIBUTING.md#get-it-running)
says. Then:

```sh
pnpm i18n:add de
```

This makes `locales/de` with every file in it and every text empty. An empty text isn't
translated yet, and people see it in English. So you can stop at any time and send what
you have.

```sh
pnpm i18n:status       # how far each language is
pnpm i18n:status de    # what is left in yours
pnpm i18n:check        # looks for mistakes, as the pull request will
```

Start with `reports.json`. In the rest, `signin.json`, `app.json` and `home.json` are
what people see most.

## How a text is written

| In English | What it means | What you do |
|---|---|---|
| `"Sign in"` | Just a text | Translate it |
| `"Hello {{name}}"` | Flawtrail puts something in here | Keep `{{name}}` as it is, wherever it fits in your sentence |
| `"Read <link>the guide</link>"` | The words between the marks are a link, or bold | Translate the words and keep the marks |
| `"days_one"` and `"days_other"` | One day, several days | Fill in every form your language has |

**Forms for numbers.** English has two, and your file has those your language needs:
Polish has `_one`, `_few`, `_many` and `_other`, and Japanese only `_other`. Which number
gets which form is in
[the table of Unicode](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html).
Some languages have a `_many` that is only for millions, such as French and Spanish. You
can leave that one empty.

Change only what stands after the colon. The names before it are how the code finds a
text. Dates, numbers and lists follow your language automatically.

## See it running

```sh
pnpm dev               # http://localhost:3000
```

Choose your language under **Settings → Your account → Language**. For a report, choose it
in the settings of an engagement. On your own computer you can choose every language,
however little of it is there. The page changes when you save a file; load it again if it
doesn't. If Flawtrail was running before you added the language, start it again.

Look at the pages on a narrow window too. Long words have to fit on a phone.

## The website

[flawtrail.com](https://flawtrail.com/no) has its texts in
[`apps/website/locales`](https://github.com/flawtrail/flawtrail/tree/main/apps/website/locales),
written in the same way. It is apart from the app: a language can be in one of them and not
in the other. The guides, and the pages about features and plugins, are in English.

```sh
pnpm i18n:add de website
```

Which pages your language has is up to you. The front page is one of them, and each page
has files of its own:

| Page | Files |
|---|---|
| All of them: the menus, the buttons and the error page | `frame.json`, `missing.json` |
| The front page | `home.json`, `film.json`, `log.json`, `plugins.json`, `themes.json` |
| Prices, *About*, privacy and accessibility | `pricing.json`, `about.json`, `privacy.json`, `accessibility.json` |

When those of a page are done, write its address in your language in
`apps/website/app/utils/languages.ts`. That line is all the code there is to change:

```ts
{ code: "de", name: "Deutsch", pages: { home: "/de", pricing: "/de/preise" } },
```

The website now has the pages, offers the language on them and tells search engines. It
isn't built as long as a page on the list lacks a text, and says which. In `frame.json` and
`missing.json` an empty text is in English. The texts called `id` in `privacy.json` and
`accessibility.json` are the end of an address: small letters, with `-` instead of a space.
The first links in `frame.json` stand side by side at the top of every page, so keep them
short, and look at them in a window that is 1024 pixels wide.

```sh
pnpm --filter @flawtrail/website dev     # http://localhost:3200/de
```

## The words to choose

- **Write the way people talk at work.** Short sentences, and say *you* the way a
  colleague would: *du* in German and Norwegian, *tu* or *vous* in French as is usual
  in good software there.
- **Translate what it means, not each word.** If a sentence sounds translated, write
  it again.
- **Use the words testers use.** If everybody in your country says *pentest*, *retest* or
  *phishing*, so do you. Check how reports in your language write *finding*, *severity*
  and *risk acceptance*.
- **One word for one thing.** `terms.json` has the severities, the statuses and the roles.
  Use the same words in the other files.
- **Buttons say what happens**: *Save profile*, not *OK*. No exclamation marks.
- **Names stay as they are**: Flawtrail, Markdown, CVSS, OWASP.

Please don't send a translation from a machine that nobody has read. It's fine to
start with one, if you know the language and go through every text.

## When the English changes

`pnpm i18n:sync` brings all languages in line with English. Whoever changes an English
text runs it. It adds what is new, takes away what is gone, and writes down in
`look-again.json` which of your texts belong to an English one that has changed. Yours stay
in use until you have looked. `pnpm i18n:status de` lists them.

If a translation still fits, take its lines out of `look-again.json`. If not, change it
and run `pnpm i18n:sync`, which takes them out.

## When people can choose it

- **For reports:** when `reports.json` is complete. A report is for a customer, and there
  is no place in it for a sentence in another language.
- **For Flawtrail itself:** from 80% on. The rest is in English. Someone who has chosen a
  language keeps it, also when a new version brings texts that aren't translated yet.

Both lists show the languages that aren't there yet, and how far they are.

Languages that are written from right to left can be translated, but the pages aren't laid
out for them. Open an issue before you start with the app, and begin with the reports.

## Send it

Make a pull request with your folder. Translations are a part of Flawtrail, so they need
the same [agreement](../CLA.md) as code: one page, and a box to tick. Write in the pull
request who else could read it through, if you know somebody.

You work in files, without an account anywhere else than on GitHub. They have the format of
i18next (JSON v4), which most translation tools open. If enough people take part, we can
connect such a tool later.
