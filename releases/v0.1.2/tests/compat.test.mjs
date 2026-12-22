/* What release v0.1.1 made still opens here, and what it answered is still the answer. The values in fixtures/v0.1.1.json
 * were written once by v0.1.1 itself, so nothing here loads from another release. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import * as send from '../send/send-api.js'

const was = JSON.parse(fs.readFileSync(new URL('./fixtures/v0.1.1.json', import.meta.url), 'utf8'))
const { crypto: c, envelope, friendly, link, qr, words } = send
const text = b => new TextDecoder().decode(b)

test('every payload v0.1.1 encrypted opens, with and without an envelope', async () => {
    const key = await c.importKey(was.key)
    for (const p of was.payloads) assert.equal(text(await c.decryptBytes(key, c.base64urlToBytes(p.payload))), p.text)
    const e = envelope.unwrap(await c.decryptBytes(key, c.base64urlToBytes(was.envelope.payload)))
    assert.equal(e.meta.filename, was.envelope.filename); assert.equal(text(e.bytes), was.envelope.text)
})

test('derived keys and friendly tokens are the same', async () => {
    for (const p of was.pbkdf2) assert.equal(await c.exportKey(await c.deriveKeyPbkdf2(p.passphrase, p.salt, p.iterations)), p.key)
    for (const t of was.tokens) {
        assert.equal(await friendly.deriveTransferId(t.token), t.transferId)
        const key = await friendly.deriveKey(t.token)
        assert.equal(await c.exportKey(key), t.key)
        assert.equal(text(await c.decryptBytes(key, c.base64urlToBytes(t.payload))), t.text)
    }
    assert.equal(await c.sha256Hex(words.WORDS.join(' ')), was.wordsSha256)
})

test('links that v0.1.1 knew, or did not know, are read the same way', () => {
    for (const f of was.fragments) assert.deepEqual(link.parseFragment(f.input), f.parsed, f.input)
})

test('QR codes are the same SVG, character for character', async () => {
    for (const q of was.qr) {
        assert.equal(await c.sha256Hex(qr.toSvg(q.text, q.options)), q.svgSha256)
        assert.equal(await c.sha256Hex(qr.toDataUrl(q.text, q.options)), q.dataUrlSha256)
    }
})

test('everything v0.1.1 exported is still exported', () => {
    for (const [name, what] of Object.entries(was.exports)) {
        if (Array.isArray(what)) for (const n of what) assert.ok(n in send[name], `${name}.${n}`)
        else assert.equal(typeof send[name], what, name)
    }
})
