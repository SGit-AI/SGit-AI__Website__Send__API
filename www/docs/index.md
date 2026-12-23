# The modules

> The twelve modules of a release, what each exports, and the error codes a caller is expected to act on.

*Source: <https://api.send.sgit.ai/docs/> · api.send.sgit.ai v0.1.3 · this file is generated from the same content as the page, so the two cannot drift. Every page on this site has a `.md` twin; internal links below point at pages, swap `.html` for `.md` to read the twin.*

---

# The modules

One import gives every module as a namespace, plus `VERSION` and `RELEASE`:

```js
import * as send from 'https://api.send.sgit.ai/v0.1.3/send/send-api.js'
send.VERSION                       // 'v0.1.3'
send.crypto, send.envelope, send.friendly, send.words, send.link, send.secret, send.keys, send.qr, send.vault
send.SendTransfers, send.TransferError, send.lockFile, send.openFile, send.Keyring, send.KEYRING_KINDS
```

Each module can also be imported on its own by its path under `send/`.

## crypto, `send/send-crypto.js`

| Export | What it does |
|---|---|
| `generateKey()` | A fresh AES-256-GCM key, extractable |
| `exportKey(key)`, `importKey(str, usages, { extractable = true })` | The key as 43 characters of unpadded base64url, and back; `EKEY` if the length is wrong |
| `encryptBytes(key, bytes, label = null)` | `IV (12) || ciphertext || tag (16)`, a fresh IV every call. The optional label, bytes or a string, is additional authenticated data: it is not in the result, it is not hidden, and the result opens only with exactly the same label |
| `decryptBytes(key, bytes, label = null)` | The plaintext, or `EDECRYPT` when the key, the bytes or the label are wrong |
| `deriveKeyPbkdf2(passphrase, salt, iterations = 600000, { extractable = false })` | PBKDF2-HMAC-SHA256 to an AES key. Since v0.1.3 it cannot be exported unless you ask for that |
| `sha256Hex`, `randomBytes`, `bytesToBase64url`, `base64urlToBytes`, `bytesToHex`, `toBytes`, `isKeyString` | Helpers |
| `isPersonKey(key, type)`, `spkiBytes`, `fingerprintBytes`, `wrapBytes(publicKey, bytes)`, `unwrapBytes(privateKey, bytes)` | A few bytes locked to one public key, RSA-OAEP with SHA-256, 4096 bits. What [keys](#keys) and [secret](#secret) are made with |
| `OVERHEAD` | 28: an encrypted payload is exactly this much larger than its plaintext |

## envelope, `send/send-envelope.js`

`wrap(meta, bytes)` puts `{ filename, ... }` in front of the file under the `SGMETA\0` magic; `unwrap(bytes)` returns `{ meta, bytes, enveloped }`. Bytes without an envelope come back whole with an empty meta, so an older transfer still opens. [The byte layout](/docs/contracts/#envelope).

## friendly, `send/send-friendly.js`

`newFriendlyToken()` makes `word-word-1234` from the 320-word list in `send-words.js`; `isFriendlyToken(s)`; `deriveTransferId(token)` is the first 12 hex of SHA-256; `deriveKey(token, { extractable = false })` is PBKDF2 with salt `sgraph-send-v1`. `COMBINATIONS` is 1,024,000,000.

`randomWords(n = 6)` gives an array of n random words from the same list, every word equally likely: `randomWords(6).join(' ')` is a passphrase to say to somebody. Six words are 320^6, about 1.07 x 10^15 choices.

## link, `send/send-link.js`

| Export | What it does |
|---|---|
| `parseFragment(urlOrHash)` | `{ kind }` of `transfer` (with `transferId`, `key` or null, and `sealedKey` when the key is locked), `recipient` (`to`, a public key for `keys.readPublicKey`), `private-key` (`privateKey`, which does not belong in a link: warn), `friendly` (`token`), `vault-key` or `read-key` (`vaultId`, `secret`, `declared`), `secret` (`sealed`, the `s.` text, whole or damaged), `empty`, `unknown`. Never throws |
| `findSecret(text)` | The sealed secret in a block of text with other words around it, for `secret.fromText`; `null` when there is none. Line breaks inside it are fine. The last whole one wins; when none is whole, the last damaged one comes back so that the page can say so |
| `parseKeyPart(text)` | What stands after the last `/` of a link: `{ key }`, or `{ key: null, sealedKey }`, or null. For every place where a file can live |
| `transferLink`, `friendlyLink`, `vaultLink` | Build a link on an open page: `{ openUrl, ... }` |
| `classifyCredential(s)` | `vault`, `read-public`, `read-private` or `unknown`, by the declared prefix |
| `parseVaultCredential(s)` | `{ kind: 'vault' or 'read', secret, vaultId, declared }`, prefix first, shape second |
| `publicReadKey(hex, vaultId)`, `privateVaultKey(passphrase, vaultId)` | The prefixed forms |

## secret, `send/send-secret.js` {#secret}

**Not reviewed for security yet** ([issue 173](https://github.com/SovereignWebsite/Issues__Send)): do not use it for a real secret. It is a design for review.

One short secret, sealed so that a link, a QR code or a block of text carries it whole. Nothing is sent to a server.

```js
const words  = send.friendly.randomWords(6).join(' ')                       // say these another way, never in the same chat
const sealed = await send.secret.seal({ text: 'made-up-secret', passphrase: words, endsAt: new Date(Date.now() + 7 * 86400e3) })
const link   = send.secret.toLink(sealed, 'https://send.sgit.ai/secret/')
const bytes  = send.secret.fromText(send.link.findSecret(pasted))           // findSecret is null when there is no secret in it
send.secret.inspect(bytes)                                                  // { version, opens, needs, endsAt, ended }: a claim until it opens
const got    = await send.secret.open(bytes, { passphrase: words })         // { text, template, endsAt }
```

| Export | What it does |
|---|---|
| `seal({ text, template, opens, passphrase, to, endsAt })` | The sealed bytes. `opens` is `passphrase` (the default), `open`, or `person` with `to`, their public key from [keys](#keys); `endsAt` is a Date, or `null` for no end, and must be given |
| `inspect(bytes)` | What the label says, before anything is opened. For one person also `to`, the fingerprint of the key it needs |
| `open(bytes, { passphrase, privateKey })` | `{ text, template, endsAt }` |
| `sealKey({ keyString, opens, passphrase, to })`, `openKey(text, { passphrase, privateKey })` | The key of a file, locked in the same format with the template name `key`: it goes in a link in place of the 43 characters |
| `toText(bytes)`, `toLink(bytes, page)`, `fromText(text)` | The bytes as `s.` and base64url, as a link, and back |
| `tidy(passphrase)`, `checksum(bytes)`, `wholeLengths(bytes)` | Helpers |
| `FORMAT_VERSION`, `TYPES`, `ITERATIONS`, `MARK`, and the lengths `LABEL`, `KEY`, `SALT`, `IV`, `TAG`, `CHECK` | The numbers of the format |

With `opens: 'open'` the key is beside the secret, so anyone who has the link can read it, and the page has to say so. The end date is a help, not a lock: this module checks it against the clock of the device and nothing else, so a wrong clock opens it, and other software may not look at it at all. [The byte layout](/docs/contracts/#secret).

| Code | When |
|---|---|
| `EMARK` | The text is not a sealed secret |
| `EDAMAGED` | The checksum is wrong, or a part is missing |
| `EVERSION`, `ETYPE`, `ESERVER` | A newer version, an unknown type, or with a limit on openings: this release does not open those |
| `EENDED` | The end date has passed; the error has `endsAt` |
| `EPASSPHRASE` | A passphrase is missing, or was given for a type that does not use one |
| `EPERSON` | It is for one person and no private key was given; the error has `to` |
| `EOPEN` | A wrong passphrase, another key, or it was changed. AES-GCM cannot tell which |
| `ECONTENT` | It opened, but this release cannot show what is inside |
| `ETEXT`, `ETEMPLATE`, `EDATE`, `ERECIPIENT` | `seal` was given something it cannot seal |

## keys, `send/send-keys.js` {#keys}

**Not reviewed for security yet**: do not use it for a real secret.

One person's key pair, of the kind that sgit makes: RSA-OAEP, SHA-256, 4096 bits. Something locked to the public half opens only with the private half.

```js
const pair   = await send.keys.makeKeyPair()                                 // takes a few seconds
const backup = await send.keys.backupKey({ privateKey: pair.privateKey, passphrase: words })
const mine   = await send.keys.restoreKey(backup, { passphrase: words })     // the private key in it cannot be taken out again: keep this one
const link   = `https://send.sgit.ai/send/#${await send.keys.publicKeyText(mine.publicKey)}`

const { publicKey, fingerprint } = await send.keys.readPublicKey(pasted)     // compare the fingerprint with the person
const sealed = await send.secret.seal({ text: 'made-up-secret', opens: 'person', to: publicKey, endsAt: null })
const got    = await send.secret.open(sealed, { privateKey: mine.privateKey })
```

| Export | What it does |
|---|---|
| `makeKeyPair({ extractable = true })` | A new pair. Extractable, so that a backup can be made; keep what `restoreKey` or `importPrivateKey` gives |
| `readPublicKey(text)` | `{ publicKey, fingerprint }` from a `PUBLIC KEY` block, the bundle that sgit exports, a key file with that bundle in it, our own text, or a link that holds it. A private key is refused |
| `publicKeyPem(publicKey)`, `publicKeyText(publicKey)` | The public key for other programs, and as `to.` and 736 characters for a link |
| `fingerprint(publicKey)` | `sha256:` and 16 hex characters, the same as sgit's |
| `compareText(publicKey)` | The longer one for two people to compare: the first 32 hex characters of the same SHA-256, in groups of four |
| `privateKeyPem(privateKey)`, `importPrivateKey(text, { extractable = false })` | The private half for sgit or openssl, and back as `{ publicKey, privateKey, fingerprint }`. Never show it, store it or send it as it is |
| `privateKeyText(privateKey)` | The private half as `private.` and 687 characters, which `importPrivateKey` reads too. It is **not locked**. Only for a key that is published on purpose, to test and to learn |
| `backupKey({ privateKey, passphrase })`, `restoreKey(text, { passphrase })` | The private half in the format of a sealed secret, about 4,400 characters, and back |

A fingerprint says which key it is. It does not say whose it is, and nothing here proves who sent something.

| Code | When |
|---|---|
| `ENOKEY` | There is no public key in the text, or more than one |
| `EPRIVATE` | It is a private key |
| `EDAMAGED`, `EVERSION` | A part is missing or changed; a short form of a later version |
| `EKEYTYPE` | Another kind of key, or another size |
| `EFINGERPRINT` | The file names a fingerprint that is not the one of its key |

## transfers, `send/send-transfers.js`

`new SendTransfers({ endpoint, accessToken })`. The three calls `create`, `upload`, `complete`; the public `info`, `download`, `downloadBase64`; `remove(id, deleteSecret)`; `health()`. The whole job: `send({ bytes, filename, friendlyToken, maxDownloads, expiresAt, revocable, onProgress })` returns `{ transferId, keyString, friendlyToken, encryptedBytes, deleteSecret }`; `receive({ transferId, keyString } or { friendlyToken })` returns `{ filename, meta, bytes }`.

The same in two steps, for a file that is kept somewhere else, or whose key is locked first: `lockFile({ bytes, filename })` gives `{ payload, keyString }` and sends nothing; `store({ payload, fileSizeBytes, maxDownloads, expiresAt, revocable })` stores it and never sees the key; `openFile(payload, keyString)` gives the file back, wherever the payload came from.

Errors are `TransferError` with a `code`:

| Code | When |
|---|---|
| `EAUTH` | 401: no access token, or a wrong one |
| `EFORBIDDEN` | 403: for example a wrong delete secret |
| `ENOTFOUND` | 404: never existed, or deleted. An end state, not a retry |
| `EGONE` | 410: expired or exhausted. Also an end state |
| `ETOOLARGE` | A direct upload over 4 MB, refused before any request; or 413 from the server |
| `EDECRYPT`, `EKEY` | Wrong key; no key where one was needed |
| `ENETWORK` | The host could not be reached |
| `EEDGE` | The edge answered with an HTML page; the status cannot be trusted |

## qr, `send/send-qr.js`

`toSvg(text, { ecc, margin, size, dark, light, title })` returns an SVG string with one path; `toDataUrl(text)` the same for an `<img>`; `modules(text)` the grid; `fits(text, ecc)`. For a page that refuses `innerHTML`: `toElement(text, options)` takes the same options and returns the same drawing as an SVG element, built node by node; `drawing(text, { ecc, margin })` returns `{ size, path }`, the numbers alone. Colours default to `currentColor` on a transparent background, so a code takes the page's theme.

## vault, `send/send-vault.js`

`await ready()` loads the vendored library from this release; `client({ endpoint, accessToken })`; `createVault(sg, { name })` returns `{ vault, vaultId, vaultKey, readKey }`; `openVault(sg, vaultKey)` (a read key opens read-only); `openReadOnly(sg, readKey)`; `writeFile`, `writeFiles` (one commit for many files), `readFile`, `readText`, `listFolder`, `listAll`, `history`; `publish(vault)` with compare-and-swap and a merge on `ECAS`; `readKeyOf(vault)`; `randomPassphrase()`; `cloneBranch()`. Every folder is loaded before a write into it, which is the trap the sgit.ai page records.

## keyring, `send/send-keyring.js`

`new Keyring({ storage })`, `KINDS` (`sgit-vault-key`, `sgit-read-key`, `send-transfer`, `send-access-token`), `list({ kind })`, `get`, `add({ kind, label, value, ...meta })`, `update`, `remove`, `clear`, `exportJson()`, `importJson(text)`. One JSON document under `send.sgit.ai.keyring.v1` in the page's localStorage, plaintext at rest, per device.

## words, `send/send-words.js`

`WORDS`, frozen, 320 entries; `WORD_COUNT`; `COMBINATIONS`. The list send.sgraph.ai has used since v0.2.6, so a token made by either site opens on the other.
