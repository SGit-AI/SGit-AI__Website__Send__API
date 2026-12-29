import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomWords } from '../send/send-friendly.js'
import { WORDS } from '../send/send-words.js'

test('randomWords gives n words from the list, six unless told', () => {
    assert.equal(randomWords().length, 6)
    for (const n of [1, 6, 200]) { const w = randomWords(n); assert.equal(w.length, n); assert.ok(w.every(x => WORDS.includes(x))) }
    assert.notDeepEqual(randomWords(), randomWords())
    for (const n of [0, -1, 1.5, '6', NaN, Infinity, 1025]) assert.throws(() => randomWords(n), RangeError)
})

test('no bias: over all 65,536 values of the two random bytes, every word comes up 204 times and 256 values are drawn again', () => {
    const own = Object.getOwnPropertyDescriptor(globalThis.crypto, 'getRandomValues')
    let next = 0
    Object.defineProperty(globalThis.crypto, 'getRandomValues', { configurable: true, value: a => { a[0] = next >> 8 & 255; a[1] = next & 255; next++; return a } })
    const seen = new Map()
    try { for (let i = 0; i < 65280 / 1020; i++) for (const w of randomWords(1020)) seen.set(w, (seen.get(w) ?? 0) + 1) }
    finally { if (own) Object.defineProperty(globalThis.crypto, 'getRandomValues', own); else delete globalThis.crypto.getRandomValues }
    assert.equal(seen.size, WORDS.length)
    assert.ok([...seen.values()].every(n => n === 204))
    assert.equal(next, 65280)
    next = 65279                                                                  // the last one that counts, then the 256 that do not
    Object.defineProperty(globalThis.crypto, 'getRandomValues', { configurable: true, value: a => { const v = next++ & 65535; a[0] = v >> 8; a[1] = v & 255; return a } })
    try { assert.deepEqual(randomWords(2), [WORDS[319], WORDS[0]]) }
    finally { if (own) Object.defineProperty(globalThis.crypto, 'getRandomValues', own); else delete globalThis.crypto.getRandomValues }
    assert.equal(next, 65537)
})
