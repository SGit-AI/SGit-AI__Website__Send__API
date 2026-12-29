# api.send.sgit.ai, release v0.1.5

The client-side code that send.sgit.ai runs, published as one directory that is never edited
after it is on the default branch. A page pins it by its address and imports one module:

```html
<script type="module">
  import * as send from 'https://api.send.sgit.ai/v0.1.5/send/send-api.js'
</script>
```

| Module | What it is |
|---|---|
| `send/send-api.js` | The index: every module below, re-exported, and `VERSION` |
| `send/send-crypto.js` | AES-256-GCM through Web Crypto, with an optional protected label; keys as 43-character base64url, PBKDF2 |
| `send/send-envelope.js` | The SGMETA envelope: the file name inside the plaintext, never on the server |
| `send/send-friendly.js` | Friendly tokens, `river-cloud-3847`: the id and the key both derived from one string; `randomWords(n)` |
| `send/send-words.js` | The 320 words a friendly token is made of, as send.sgraph.ai ships them |
| `send/send-link.js` | The link grammar: transfer, link-only, friendly, vault key, read key, sealed secret; parse, build, read a locked key, and find a secret in a block of text |
| `send/send-secret.js` | One short secret, or the key of a file, sealed into a link, a QR code or a block of text: open, with a passphrase, or for one person. **Not reviewed for security yet** |
| `send/send-keys.js` | One person's key pair, of the kind that sgit makes: make, read, fingerprint, backup. **Not reviewed for security yet** |
| `send/send-transfers.js` | The transfer client: create, upload, complete, info, download, delete; `send()` and `receive()`. New in v0.1.5: a payload over 4 MB goes up in parts straight into the storage (`uploadInParts`, with progress, three tries for each part, waiting while offline, and Cancel, which throws the parts away), and comes back from the storage (`fetchPayload`) |
| `send/send-qr.js` | A link as a QR code, drawn in the browser: as an SVG string, an element, or data |
| `send/send-vault.js` | Files in a vault: create, open, write, publish with compare-and-swap, read key to share |
| `send/send-keyring.js` | The per-device keyring in localStorage, with a kind on every entry |
| `vendor/sg-vault/v0.2.3/` | The vault library that runs dev.vault.sgraph.ai, twelve files copied unchanged and hashed |
| `vendor/qrcode-generator/2.0.4/` | The QR encoder (Kazuhiko Arase, MIT), unchanged and hashed |
| `tests/` | The tests, co-located: `node --test 'tests/*.test.mjs'`; `tests/server.mjs` is the API in memory |

## What is new since v0.1.2

- `send/send-secret.js` seals and opens for one person: `seal({ opens: 'person', to })` and `open(bytes, { privateKey })`. The bytes of the other two types have not changed.
- `send/send-keys.js`, exported as `keys`: make a key pair, read a public key, the same fingerprint as sgit, a backup locked with a passphrase, and a short form for a private key that is published on purpose.
- `secret.sealKey` and `secret.openKey` lock the key of a file, and `link.parseKeyPart` reads it in a link.
- `deriveKeyPbkdf2` and `friendly.deriveKey` give a key that cannot be exported, unless you pass `{ extractable: true }`. This is the one thing that asks for a change, and only from code that exports such a key.
- `lockFile`, `openFile` and `SendTransfers.store`: the steps of `send()` and `receive()`, each on its own.

Everything v0.1.1 and v0.1.2 made still opens, and what they answered is still the answer; `tests/compat.test.mjs` holds that.
New answers: a fragment `<id>/s.…` is a `transfer` with `sealedKey`, one that starts with `to.` is a `recipient`, and one that starts
with `private.` is a `private-key`; all three were `unknown`. `ENOTYET` has gone, because the type for one person works now.

**The sealed secret and the keys of a person have not been reviewed for security yet** (issue 173 of
[SovereignWebsite/Issues__Send](https://github.com/SovereignWebsite/Issues__Send)). Do not use them for a real secret.

`manifest.json` lists every file with its size and SHA-256; `python3 tools/release.py check` recomputes them and fails
when the tree is not the release it names. Nothing here loads from any other release directory or from any other host.

Code Apache-2.0; the vendored files keep their own licences, in their own folders.
