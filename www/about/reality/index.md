# Reality, what exists

> The code-verified list of what this repository implements, generated from website/data/features.json on every build. If it is not listed here, it does not exist.

*Source: <https://api.send.sgit.ai/about/reality/> · api.send.sgit.ai v0.1.4 · this file is generated from the same content as the page, so the two cannot drift. Every page on this site has a `.md` twin; internal links below point at pages, swap `.html` for `.md` to read the twin.*

---

# Reality: what exists

Generated from `website/data/features.json` on every build; audited 2026-12-22, v0.1.3: the rows since v0.1.2 by reading the release and running its tests; the older rows as audited on 2026-10-20 against the code. **If it is not listed here, it does not exist.** Status words: *shipped* (code, tests, served), *proposed* (described in a brief, no code), *absent* (asked about, not built, not planned yet).

## The release

| Feature | Status | Since | Evidence |
|---|---|---|---|
| A release directory that is a complete, independent copy: nothing in it loads from another version or another host | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `releases/v0.1.3/`; `tools/release.py check` fails on a reference outside the directory only by hash, see the note in corrections |
| A manifest with the SHA-256 of every file, recomputed by the gate | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `releases/v0.1.3/manifest.json`, `tools/release.py check` |
| The live host checked file by file after a deploy | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `tools/live_check.py`, the verify-live job; not yet run, the host has no DNS yet (see needs) |
| Presigned or multipart uploads for payloads over 4 MB | <span class="sg-status sg-status-proposed">proposed</span> |  | `send-transfers.js` refuses with ETOOLARGE; the server route exists on send.sgraph.ai |

## Crypto and envelope

| Feature | Status | Since | Evidence |
|---|---|---|---|
| AES-256-GCM encrypt and decrypt, IV in front, keys as 43-character base64url | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `send/send-crypto.js`, `tests/crypto.test.mjs` |
| The SGMETA envelope: the file name inside the plaintext | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `send/send-envelope.js`, `tests/crypto.test.mjs` |
| PBKDF2 derivation (600,000 rounds) for friendly tokens | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `send/send-crypto.js` deriveKeyPbkdf2, `tests/link.test.mjs` |
| Interoperability with send.sgraph.ai proved against the live host | <span class="sg-status sg-status-proposed">proposed</span> |  | the formats match the published contracts (sgit.ai/api/transfers); a round trip against send.sgraph.ai needs an access token and has not been run from this repository |

## Tokens and links

| Feature | Status | Since | Evidence |
|---|---|---|---|
| Friendly tokens from the 320-word list, id and key derived as send.sgraph.ai derives them | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `send/send-friendly.js`, `send/send-words.js` |
| The link grammar: transfer with key, link only, friendly, vault key, read key; the | truncation | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `send/send-link.js`, `tests/link.test.mjs` |
| Credential classification by declared prefix first, shape second | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `send/send-link.js` classifyCredential, parseVaultCredential |

## The sealed secret

| Feature | Status | Since | Evidence |
|---|---|---|---|
| One secret sealed into a link, a QR code or a block of text, with a passphrase or open, and an end date. **Not reviewed for security yet: not for a real secret** | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.2 | `send/send-secret.js`, `tests/secret.test.mjs`: the fixed examples open, and this release and the reference make the same bytes |
| A security review of the sealed secret | <span class="sg-status sg-status-absent">absent</span> |  | issue 173 of SovereignWebsite/Issues__Send |
| An optional label on encryptBytes and decryptBytes, protected as additional authenticated data | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.2 | `send/send-crypto.js`, `tests/label.test.mjs` |
| Random words for a passphrase, every word equally likely | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.2 | `send/send-friendly.js` randomWords, `tests/words.test.mjs` runs all 65,536 values |
| A sealed secret recognised in a link and found in a block of text | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.2 | `send/send-link.js` parseFragment and findSecret, `tests/secret.test.mjs` |
| Sealing for one person's public key. **Not reviewed for security yet: not for a real secret** | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.3 | `send/send-secret.js`, `tests/person.test.mjs`: one changed byte at any place does not open |
| The key of a file locked in the same format, with a passphrase or for one person, and the link that carries it. **Not reviewed for security yet** | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.3 | `send/send-secret.js` sealKey and openKey, `send/send-link.js` parseKeyPart, `tests/person.test.mjs` |
| A limit on openings | <span class="sg-status sg-status-absent">absent</span> |  | the format has a place for it; this release refuses it |
| Proof of who sent it, a signature | <span class="sg-status sg-status-absent">absent</span> |  | anyone who has a public key can seal for that person |
| Several people as the recipients of one secret | <span class="sg-status sg-status-absent">absent</span> |  | seal it once for each |

## A person's key

| Feature | Status | Since | Evidence |
|---|---|---|---|
| Make a key pair in the browser, RSA-OAEP with 4096 bits; read a public key from PEM, sgit's bundle, a key file or a link. **Not reviewed for security yet** | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.3 | `send/send-keys.js`, `tests/person.test.mjs` |
| The same keys and fingerprints as sgit, both ways | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.3 | `tests/person.test.mjs` with sgit-ai 0.27.0; the two tests are skipped where sgit is not installed, as in CI |
| A backup of the private half, locked with a passphrase | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.3 | `send/send-keys.js` backupKey and restoreKey, `tests/person.test.mjs` |
| A short form of a private key, not locked, for keys that are published on purpose to test and to learn | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.3 | `send/send-keys.js` privateKeyText, `tests/person.test.mjs`: it is refused where a public key belongs |
| Reading a message of `sgit pki encrypt` | <span class="sg-status sg-status-absent">absent</span> |  | another format: only the keys are shared |

## Transfers

| Feature | Status | Since | Evidence |
|---|---|---|---|
| create, upload, complete, info, download, download-base64, delete | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `send/send-transfers.js`, `tests/transfers.test.mjs` against `tests/server.mjs` |
| send() and receive(): envelope, encrypt, the three calls; download, decrypt, unwrap | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `tests/transfers.test.mjs`: byte-identical round trip, the name never in a request |
| Locking and storing as two steps: lockFile, store, openFile | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.3 | `send/send-transfers.js`, `tests/person.test.mjs`: the place that stores gets no key |
| Expiry, download caps, and opt-in revocation with a delete secret | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `tests/transfers.test.mjs`: 410 after the cap, 403 then 404 on delete |
| Coded errors: EAUTH, EGONE, ENOTFOUND, EDECRYPT, EKEY, ETOOLARGE, ENETWORK, EEDGE | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `send/send-transfers.js` TransferError |

## Vaults

| Feature | Status | Since | Evidence |
|---|---|---|---|
| The vault library v0.2.3 vendored unchanged, twelve files hashed against VENDOR.md | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `vendor/sg-vault/v0.2.3/`, `tests/vault.test.mjs` checks every hash before loading |
| Create a vault, open with a vault key or a read key, write files as commits, read, list, history | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `send/send-vault.js`, `tests/vault.test.mjs` |
| Publish with compare-and-swap, merge on ECAS; the lazy-folder trap avoided | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `tests/vault.test.mjs`: two clients race, both changes survive |
| Per-device clone branch, made once | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `send/send-vault.js` cloneBranch |
| Signed commits and format 2 object ids (sgit 0.19 to 0.21) | <span class="sg-status sg-status-absent">absent</span> |  | the vendored library writes signature: null; a vault that requires signatures must not be written from the browser |
| Vault creation and writes proved against the live host | <span class="sg-status sg-status-proposed">proposed</span> |  | tests run against the in-memory server, which implements the documented routes; a live run needs an access token |

## QR codes

| Feature | Status | Since | Evidence |
|---|---|---|---|
| A link as a QR code, SVG, drawn in the browser, themed with currentColor | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `send/send-qr.js`, `tests/qr.test.mjs`; qrcode-generator 2.0.4 vendored and hashed |
| The same drawing as an SVG element or as data, for a page that refuses innerHTML | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.2 | `send/send-qr.js` toElement and drawing, `tests/qr-element.test.mjs`, `tests/browser.html` |
| Scanning a QR code with the device camera | <span class="sg-status sg-status-proposed">proposed</span> |  | a phone's camera app opens the link; in-page scanning is not built |

## Keyring

| Feature | Status | Since | Evidence |
|---|---|---|---|
| A per-device keyring in localStorage with a kind on every entry; export and import | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `send/send-keyring.js`, `tests/keyring.test.mjs` |
| Keys at rest encrypted, unlocked by a passkey | <span class="sg-status sg-status-proposed">proposed</span> |  | secrets.sgit.ai's design; this keyring is plaintext in the browser's storage and says so |
| Handing a vault key to a registry over an append lane | <span class="sg-status sg-status-proposed">proposed</span> |  | the flow in sgit.ai/docs/send-a-vault-key; not built here |

## The website and the pipeline

| Feature | Status | Since | Evidence |
|---|---|---|---|
| Every page with a markdown twin, llms.txt, llms-full.txt, sitemap; chrome injected at build | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `tools/sitekit.py`, `www/` |
| The gate: build is committed, manifests match, links, twins, origins, tripwire, prose, version | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `tools/check.py`, `.github/workflows/ci.yml` |
| Deploy to GitHub Pages on dev, tag, then verify the live host | <span class="sg-status sg-status-shipped">shipped</span> | v0.1.0 | `.github/workflows/deploy-pages.yml`; the first run waits on Pages and DNS (see needs) |
| A review/ folder with the project as layered graphs | <span class="sg-status sg-status-proposed">proposed</span> |  | `review/intent/` holds the brief as sections; the derived graph and the navigator are not built |

**Counted, not remembered:** 6 absent, 7 proposed, 34 shipped.
