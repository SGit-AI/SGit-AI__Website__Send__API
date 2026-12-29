/* What releases v0.1.1 and v0.1.2 made still opens here, and what they answered is still the answer. The values in
 * fixtures/ were written once by those releases themselves, so nothing here loads from another release. */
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
    for (const p of was.pbkdf2) assert.equal(await c.exportKey(await c.deriveKeyPbkdf2(p.passphrase, p.salt, p.iterations, { extractable: true })), p.key)
    for (const t of was.tokens) {
        assert.equal(await friendly.deriveTransferId(t.token), t.transferId)
        const key = await friendly.deriveKey(t.token, { extractable: true })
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

// ---------- v0.1.2 ----------
const two = JSON.parse(fs.readFileSync(new URL('./fixtures/v0.1.2.json', import.meta.url), 'utf8'))

test('every secret v0.1.2 sealed is read and opened as it was', async () => {
    for (const s of two.secrets) {
        const bytes = send.secret.fromText(s.sealed), seen = send.secret.inspect(bytes), endsAt = s.inspected.endsAt && new Date(s.inspected.endsAt)
        assert.deepEqual(seen, { ...s.inspected, endsAt })
        assert.deepEqual(await send.secret.open(bytes, { passphrase: s.passphrase }), { text: s.text, template: s.template, endsAt })
    }
    const key = await c.importKey(two.key)
    for (const l of two.labelled) assert.equal(text(await c.decryptBytes(key, c.base64urlToBytes(l.payload), l.label)), l.text)
})

test('links and blocks of text that v0.1.2 knew, or did not know, are read the same way', () => {
    for (const f of two.fragments) assert.deepEqual(link.parseFragment(f.input), f.parsed, f.input)
    for (const f of two.found) assert.equal(link.findSecret(f.input), f.secret)
})

test('everything v0.1.2 exported is still exported', () => {
    for (const [name, what] of Object.entries(two.exports)) {
        if (Array.isArray(what)) for (const n of what) assert.ok(n in send[name], `${name}.${n}`)
        else assert.equal(typeof send[name], what, name)
    }
})
