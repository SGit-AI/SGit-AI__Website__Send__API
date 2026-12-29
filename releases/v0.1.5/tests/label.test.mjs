/* The optional label of encryptBytes and decryptBytes: additional authenticated data. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as c from '../send/send-crypto.js'

const refused = e => e.code === 'EDECRYPT'

test('a payload with a label opens only with exactly that label', async () => {
    const key = await c.generateKey(), label = Uint8Array.of(0x12, 1, 2, 3, 0)
    const p = await c.encryptBytes(key, 'secret', label)
    assert.equal(p.length, 6 + c.OVERHEAD)                                        // the label is not in the payload
    assert.equal(new TextDecoder().decode(await c.decryptBytes(key, p, label)), 'secret')
    for (let i = 0; i < label.length; i++) { const l = label.slice(); l[i] ^= 1; await assert.rejects(c.decryptBytes(key, p, l), refused) }
    for (const l of [label.subarray(0, 4), Uint8Array.of(...label, 0), null, undefined, '']) await assert.rejects(c.decryptBytes(key, p, l), refused)
})

test('a payload without a label does not open with one', async () => {
    const key = await c.generateKey(), p = await c.encryptBytes(key, 'secret')
    await assert.rejects(c.decryptBytes(key, p, 'a label'), refused)
    assert.equal(new TextDecoder().decode(await c.decryptBytes(key, p, null)), 'secret')
})

test('it is standard AES-GCM additional data: Web Crypto alone opens it, and the other way round', async () => {
    const key = await c.generateKey(), label = new TextEncoder().encode('olá'), subtle = globalThis.crypto.subtle
    const p = await c.encryptBytes(key, 'secret', 'olá')                          // a string label is its UTF-8 bytes
    const plain = await subtle.decrypt({ name: 'AES-GCM', iv: p.slice(0, 12), additionalData: label }, key, p.slice(12))
    assert.equal(new TextDecoder().decode(plain), 'secret')
    const iv = c.randomBytes(12), sealed = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: label }, key, Uint8Array.of(7)))
    assert.deepEqual(await c.decryptBytes(key, Uint8Array.of(...iv, ...sealed), label), Uint8Array.of(7))
})

test('a label of the wrong type is a TypeError on both sides, never ignored', async () => {
    const key = await c.generateKey(), p = await c.encryptBytes(key, 'x')
    for (const l of [5, 0, false, {}, [1]]) { await assert.rejects(c.encryptBytes(key, 'x', l), TypeError); await assert.rejects(c.decryptBytes(key, p, l), TypeError) }
})
