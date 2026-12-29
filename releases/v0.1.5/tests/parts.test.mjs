/* parts.test.mjs (v0.1.5, Issues__Send #18): a payload over DIRECT_UPLOAD_LIMIT goes up in parts, straight into the storage, and comes
 * back whole. Against the in-memory server, whose "storage" answers each part with its ETag and can be told to fail a part. Made-up bytes only. */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { startServer } from './server.mjs'
import { SendTransfers, DIRECT_UPLOAD_LIMIT, storageAddress } from '../send/send-transfers.js'

const MB = 1024 * 1024, servers = []
const serve = async opts => { const s = await startServer({ partSize: 5 * MB, ...opts }); servers.push(s); return { s, api: new SendTransfers({ endpoint: s.base, accessToken: s.token }), anon: new SendTransfers({ endpoint: s.base }) } }
after(() => Promise.all(servers.map(s => s.close())))
const made = n => crypto.randomBytes(n)

test('a file of 23 MB: five parts, in order, each with its ETag; the access token never reaches the storage; it comes back byte for byte', async () => {
    const { s, api, anon } = await serve(), bytes = made(23 * MB)
    const sent = await api.send({ bytes, filename: 'made-up film.mp4', onProgress: () => {}, revocable: false })
    assert.equal(s.stats.parts, 5); assert.ok(s.log.filter(l => /^PUT \/store\/.* -> 200$/.test(l)).length === 5)
    assert.ok(!s.log.some(l => l.startsWith('REFUSED')), 'no request to the storage carried a credential header')
    assert.ok(!s.log.some(l => l.includes('/api/transfers/upload/')), 'no direct upload')
    const got = await anon.receive({ transferId: sent.transferId, keyString: sent.keyString })
    assert.equal(got.filename, 'made-up film.mp4'); assert.ok(Buffer.from(got.bytes).equals(bytes))
    assert.ok(s.log.some(l => l.startsWith('GET /api/presigned/download-url/')), 'a large payload comes from the storage')
    const small = await api.send({ bytes: made(1000), filename: 'small.txt' }); assert.ok(s.log.some(l => l === `POST /api/transfers/upload/${small.transferId} -> 200`), 'under the limit, as before')
})

test('onBytes counts up to the whole payload; a part that fails twice is tried again and the file is whole', async () => {
    const { s, api, anon } = await serve({ failPart: (n, t) => n === 2 && t <= 2 ? 503 : 0 }), bytes = made(12 * MB), counts = []
    const lockedLen = { n: 0 }
    void bytes
    const created = await api.create({ fileSizeBytes: bytes.length }), payload = made(DIRECT_UPLOAD_LIMIT * 3)
    await api.uploadInParts(created.transfer_id, payload, { onBytes: (n, all) => { counts.push(n); lockedLen.n = all }, pause: 1 })
    await api.complete(created.transfer_id)
    assert.equal(counts.at(-1), payload.length); assert.equal(lockedLen.n, payload.length); assert.ok(counts.every((n, i) => i === 0 || n > counts[i - 1]))
    assert.ok(Buffer.from(await anon.fetchPayload(created.transfer_id)).equals(payload))
    assert.ok(s.log.filter(l => / -> 503$/.test(l)).length >= 2)
})

test('a part that keeps failing ends the upload, and what was put is thrown away (cancel)', async () => {
    const { s, api } = await serve({ failPart: n => n === 3 ? 500 : 0 }), created = await api.create({ fileSizeBytes: 15 * MB })
    await assert.rejects(api.uploadInParts(created.transfer_id, made(15 * MB), { pause: 1, tries: 3 }), e => e.code === 'EHTTP')
    assert.equal(s.stats.cancelled, 1); assert.equal(s.uploads.size, 0)
    await assert.rejects(api.complete(created.transfer_id), e => e.status === 400, 'nothing to complete')
})

test('Cancel: an AbortSignal stops the parts on their way and throws the upload away', async () => {
    const { s, api } = await serve(), created = await api.create({ fileSizeBytes: 30 * MB }), stop = new AbortController()
    const going = api.uploadInParts(created.transfer_id, made(30 * MB), { signal: stop.signal, parallel: 1, onBytes: n => { if (n >= 5 * MB) stop.abort() } })
    await assert.rejects(going, e => e.code === 'ECANCELLED')
    assert.equal(s.stats.cancelled, 1); assert.ok(s.stats.parts < 6, 'it stopped before the end')
})

test('a server without parts answers as one with no S3: the error says so, and nothing is half made', async () => {
    const { api } = await serve({ parts: false }), created = await api.create({ fileSizeBytes: 6 * MB })
    assert.equal((await api.capabilities()).multipart, false)
    await assert.rejects(api.uploadInParts(created.transfer_id, made(6 * MB)), e => e.status === 400)
})

test('the storage refuses any request that carries the access token or an Authorization header, and logs it: so the first test proves the token never got there', async () => {
    const { s, api } = await serve(), created = await api.create({ fileSizeBytes: 6 * MB })
    const { part_urls: [{ upload_url: url }] } = await (await api._call('POST', '/api/presigned/initiate', { auth: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ transfer_id: created.transfer_id, num_parts: 1, file_size_bytes: 6 * MB }) })).json()
    for (const h of [{ 'x-sgraph-access-token': s.token }, { authorization: 'Bearer made-up' }]) {
        const r = await fetch(url, { method: 'PUT', headers: h, body: made(1000) })
        assert.equal(r.status, 400)
    }
    assert.equal(s.log.filter(l => l.startsWith('REFUSED PUT /store/')).length, 2); assert.equal(s.stats.parts, 0)
})

test('storage addresses: https, or plain http on this machine only; anything else is refused before a byte is sent', async () => {
    assert.equal(storageAddress('https://bucket.example/part?x=1'), 'https://bucket.example/part?x=1')
    assert.ok(storageAddress('http://127.0.0.1:9/store/a'))
    for (const bad of ['http://bucket.example/part', 'ftp://bucket.example/p', 'not an address', 'javascript:alert(1)'])
        assert.throws(() => storageAddress(bad), e => e.code === 'EPROTOCOL', bad)
    const sent = []
    const api = new SendTransfers({ endpoint: 'https://api.example', accessToken: 'made-up', fetch: async (url, o) => {
        sent.push(o.method + ' ' + url)
        if (url.endsWith('/api/presigned/initiate')) return new Response(JSON.stringify({ upload_id: 'u', part_size: 5 * MB, part_urls: [{ part_number: 1, upload_url: 'http://bucket.example/p1' }, { part_number: 2, upload_url: 'http://bucket.example/p2' }] }), { status: 200 })
        return new Response('{}', { status: 200 })
    } })
    await assert.rejects(api.uploadInParts('made-up-id', made(6 * MB), { pause: 1 }), e => e.code === 'EPROTOCOL')
    assert.ok(!sent.some(l => l.startsWith('PUT ')), 'no part went to a plain address')
})
