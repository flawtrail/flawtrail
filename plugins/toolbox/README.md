# Toolbox

Three small tools testers reach for all day, in one screen in the sidebar.

**Nothing you paste leaves the browser.** The plugin has no permissions, contacts nothing and has no code on the server. It doesn't save or count anything either: leave the page and it is gone.

## Hashes

![Naming two hashes from a Windows account](screenshots/hashes.png)

Paste one or more hashes, one on each line. For each it shows the likely types, the most likely first, with the number for `hashcat -m` and the name for `john --format`.

- It knows the raw hashes (MD5, SHA, SHA-3), Windows and Active Directory (NTLM, LM, NetNTLM, Kerberos, cached credentials), Unix, databases, web applications, network equipment, Wi-Fi and protected files.
- Lines from shadow, htpasswd and secretsdump work as they are.
- Many hashes look the same: 32 digits can be MD5 or NTLM, and nothing in the hash tells which. The answer then has all of them, and says what decides it.
- hashcat 8 gave some types a new number. You see both. The old one works in every version.
- A dash under John means that we aren't sure of the name, not that John can't do it.

It takes 50 lines at a time. It doesn't crack anything.

## Decoder

![Text that went through three steps](screenshots/decoder.png)

Text goes through the steps you add, and you see what comes out of each. Move or remove a step and everything after it is worked out again. When a step fails, it says why.

- **Decode:** Base64, Base64url, URL, HTML entities, hex, Unicode escapes, ROT13.
- **Unpack:** gzip and deflate.
- **Tidy:** JSON with line breaks. Long numbers and double keys stay as they are.
- **Encode:** Base64, Base64url, URL, HTML entities, hex, Unicode escapes.

**Guess the steps** finds the way to something readable, if there is one. What isn't text is shown as hex.

It takes a million characters, and a step may give 4 MB.

## JWT

![What is worth a look in a token](screenshots/jwt.png)

Shows the header and the payload, when the token was issued and when it expires, and what is worth a look: no signature, a secret that can be guessed, keys the header points to, no expiry, a very long one, or no audience.

For HS256, HS384 and HS512 you can type a secret and see whether the token was signed with it. Browsers only allow that when Flawtrail is opened over https, or on localhost.

It doesn't check signatures made with a private key (RS256, ES256 and so on), and it can't read encrypted tokens beyond their header.

## Set it up

Turn it on. There are no settings. Everyone in the team finds it in the sidebar and in the search.

## Where the numbers come from

- hashcat: its [example hashes](https://hashcat.net/wiki/doku.php?id=example_hashes). The tests use them.
- John: the format names in its [source code](https://github.com/openwall/john).
