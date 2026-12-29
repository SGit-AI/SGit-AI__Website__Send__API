/* memory.test.mjs (v0.1.5, Issues__Send #18): a large file is held fewer times in the page, and what goes over the wire is
 * byte for byte what v0.1.3 sent. The same file, the same key and the same IV go through the old way (wrap, then
 * encryptBytes) and the new one (wrapFile from a Blob, encryptPieces, the parts), and the bytes are compared; the stored
 * payload then opens with the reader that v0.1.3 has (decryptBytes and unwrap, unchanged). Made-up bytes only. */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { startServer } from './server.mjs'
import { SendTransfers, lockFile, openFile, readInOne, LARGEST_PAYLOAD } from '../send/send-transfers.js'
import { encryptBytes, encryptPieces, joinPieces, spanOf, sizeOf, decryptBytes } from '../send/send-crypto.js'
import { wrap, wrapFile, unwrap } from '../send/send-envelope.js'
import { deriveKey } from '../send/send-friendly.js'

const MB = 1024 * 1024, servers = []
after(() => Promise.all(servers.map(s => s.close())))
const made = n => crypto.randomBytes(n)

/** getRandomValues made repeatable for one call of fn: the old and the new way then draw the same IV. */
async function sameRandom(fn) {
    const real = globalThis.crypto.getRandomValues.bind(globalThis.crypto)
    let k = 0
    globalThis.crypto.getRandomValues = a => { for (let i = 0; i < a.length; i++) a[i] = (k++ * 31 + 7) & 0xff; return a }
    try { return await fn() } finally { globalThis.crypto.getRandomValues = real }
}

test('wrapFile from a Blob gives exactly wrap of its bytes, and refuses a file that is not its size', async () => {
    for (const n of [0, 1, 65535, 65536, 3 * MB + 17]) {
        const bytes = made(n), meta = { filename: 'made-up ä.bin' }
        assert.ok(Buffer.from(await wrapFile(meta, new Blob([bytes]))).equals(Buffer.from(wrap(meta, bytes))), `size ${n}`)
    }
    const liar = { size: 10, stream: () => new Blob([made(5)]).stream() }
    await assert.rejects(wrapFile({}, liar), e => e.code === 'EFILE')
})

test('encryptPieces laid end to end is encryptBytes, byte for byte, with the same key and IV; spanOf reads across the pieces', async () => {
    const key = await deriveKey('madeup-words-1234'), plain = made(2 * MB + 3)
    const old = await sameRandom(() => encryptBytes(key, plain)), pieces = await sameRandom(() => encryptPieces(key, plain))
    assert.equal(pieces.length, 2); assert.equal(pieces[0].length, 12)
    assert.ok(Buffer.from(joinPieces(pieces)).equals(Buffer.from(old))); assert.equal(sizeOf(pieces), old.length)
    for (const [a, b] of [[0, 5], [0, 12], [5, 20], [12, 40], [0, old.length], [old.length - 9, old.length], [11, 13]])
        assert.ok(Buffer.from(spanOf(pieces, a, b)).equals(Buffer.from(old.subarray(a, b))), `[${a}, ${b})`)
    assert.ok(Buffer.from(await decryptBytes(key, joinPieces(pieces))).equals(plain))
})

test('a 23 MB file sent the new way (a Blob, in pieces, in parts) is stored byte for byte as the old way makes it, and opens with the v0.1.3 reader', async () => {
    const s = await startServer({ partSize: 5 * MB }); servers.push(s)
    const api = new SendTransfers({ endpoint: s.base, accessToken: s.token }), anon = new SendTransfers({ endpoint: s.base })
    const bytes = made(23 * MB), token = 'madeup-words-4321', filename = 'made-up film.mp4'
    const sent = await sameRandom(() => api.send({ file: new Blob([bytes]), filename, friendlyToken: token }))
    const old = await sameRandom(async () => encryptBytes(await deriveKey(token), wrap({ filename }, bytes)))
    assert.ok(s.stats.parts >= 5, 'in parts'); assert.equal(sent.encryptedBytes, old.length)
    const stored = s.transfers.get(sent.transferId).payload
    assert.ok(Buffer.from(stored).equals(Buffer.from(old)), 'what went over the wire is what v0.1.3 sends')
    const { meta, bytes: back } = unwrap(await decryptBytes(await deriveKey(token), stored))          // the v0.1.3 reader: these two are unchanged
    assert.equal(meta.filename, filename); assert.ok(Buffer.from(back).equals(bytes))
    const got = await anon.receive({ friendlyToken: token }); assert.ok(Buffer.from(got.bytes).equals(bytes))
})

test('lockFile keeps its old answer by default (one Uint8Array), and gives pieces only when asked', async () => {
    const a = await lockFile({ bytes: made(1000), filename: 'a.txt' }); assert.ok(a.payload instanceof Uint8Array)
    const b = await lockFile({ file: new Blob([made(1000)]), filename: 'b.txt', pieces: true }); assert.ok(Array.isArray(b.payload))
    assert.equal((await openFile(joinPieces(b.payload), b.keyString)).filename, 'b.txt')
})

test('readInOne: straight into one buffer of the length the storage said; a body shorter than that is an error, never a short file', async () => {
    const bytes = made(3 * MB + 5)
    assert.ok(Buffer.from(await readInOne(new Response(bytes, { headers: { 'content-length': String(bytes.length) } }))).equals(bytes))
    assert.ok(Buffer.from(await readInOne(new Response(bytes))).equals(bytes), 'without a length, as before')
    await assert.rejects(readInOne(new Response(bytes.subarray(0, 100), { headers: { 'content-length': '200' } })), e => e.code === 'ENETWORK')
    await assert.rejects(readInOne(new Response(bytes.subarray(0, 300), { headers: { 'content-length': '200' } })), e => e.code === 'EPROTOCOL')
})

test('readInOne never sets aside more than it should: a stated length beyond the ceiling is refused before any buffer is made, and a body without one is counted', async () => {
    let pulled = 0
    const endless = () => new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(MB)) } })
    await assert.rejects(readInOne(new Response(endless(), { headers: { 'content-length': String(LARGEST_PAYLOAD + 1) } })), e => e.code === 'EPROTOCOL')
    await assert.rejects(readInOne(new Response(endless(), { headers: { 'content-length': String(50 * MB) } }), 10 * MB), e => e.code === 'EPROTOCOL', 'beyond what the transfer can have')
    assert.ok(pulled <= 2, 'refused before reading')
    pulled = 0
    await assert.rejects(readInOne(new Response(endless()), 5 * MB), e => e.code === 'EPROTOCOL'); assert.ok(pulled <= 7, 'stopped as soon as it passed')
    assert.ok(Buffer.from(await readInOne(new Response(made(3 * MB)), 4 * MB)).length === 3 * MB, 'within it, read as before')
})

test('a server that states a larger download than the transfer it described is refused', async () => {
    const s = await startServer({ partSize: 5 * MB }); servers.push(s)
    const api = new SendTransfers({ endpoint: s.base, accessToken: s.token })
    const sent = await api.send({ file: new Blob([made(6 * MB)]), filename: 'made-up.bin' })
    const anon = new SendTransfers({ endpoint: s.base, fetch: async (url, o) => {
        const r = await fetch(url, o)
        if (!url.includes('/store/')) return r
        return new Response(r.body, { status: 200, headers: { 'content-length': String(500 * MB) } })            // a hostile storage
    } })
    await assert.rejects(anon.fetchPayload(sent.transferId), e => e.code === 'EPROTOCOL')
})
