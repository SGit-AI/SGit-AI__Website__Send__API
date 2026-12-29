/* send-transfers.js, api.send.sgit.ai v0.1.5
 *
 * The transfer client: one encrypted payload, uploaded once, handed over as one link. It speaks to the SG/Send
 * transfer API (https://send.sgraph.ai, or any host that serves the same routes, including the in-memory server in
 * tests/server.mjs) exactly as sgit.ai/api/transfers.html documents it:
 *
 *   POST /api/transfers/create                token    -> { transfer_id }
 *   POST /api/transfers/upload/{id}           token    raw bytes, application/octet-stream
 *   POST /api/transfers/complete/{id}         token    nothing is downloadable before this
 *   GET  /api/transfers/info/{id}             public
 *   GET  /api/transfers/download/{id}         public   the bytes; 410 once expired or exhausted
 *   GET  /api/transfers/download-base64/{id}  public   the same bytes in JSON, for a JSON-only client
 *   DELETE /api/transfers/delete/{id}         token + x-sgraph-transfer-delete-auth
 *   GET  /api/info/health, /api/info/version  public   the server's own health and version
 *
 * Over DIRECT_UPLOAD_LIMIT the payload goes up in parts, straight into the storage (v0.1.5, Issues__Send #18):
 *
 *   POST /api/presigned/initiate              token    { transfer_id, num_parts: 0, file_size_bytes } -> { upload_id, part_urls, part_size }
 *   PUT  <part_url>                           none     one part of the payload; the storage answers with its ETag
 *   POST /api/presigned/complete              token    { transfer_id, upload_id, parts: [{ part_number, etag }] }
 *   POST /api/presigned/cancel/{id}/{upload}  token    what was put is thrown away
 *   GET  /api/presigned/download-url/{id}     public   -> { download_url }, for a payload that the direct download cannot carry
 *
 * Two secrets that must never be confused: the access token authorises *you* to upload and goes in a header, never
 * a URL; the decryption key lets *anyone* read and goes in the link's fragment, never to the server. This module
 * never logs either. The high-level send() and receive() do the whole job: envelope, encrypt, create, upload,
 * complete; download, decrypt, unwrap.
 */
import { generateKey, exportKey, importKey, encryptBytes, encryptPieces, joinPieces, spanOf, sizeOf, decryptBytes, sha256Hex, toBytes, bytesToBase64url, base64urlToBytes } from './send-crypto.js'
import { wrap, wrapFile, unwrap } from './send-envelope.js'
import { deriveKey as friendlyKey, deriveTransferId as friendlyId, isFriendlyToken } from './send-friendly.js'

export const DIRECT_UPLOAD_LIMIT = 4 * 1024 * 1024                              // the working limit for a direct upload; larger goes up in parts
export const TOKEN_HEADER        = 'x-sgraph-access-token'
export const DELETE_HEADER       = 'x-sgraph-transfer-delete-auth'

export class TransferError extends Error {
    constructor(code, message, status, detail) { super(message); this.code = code; this.status = status; this.detail = detail }
}

const codeFor = (status) => status === 401 ? 'EAUTH' : status === 403 ? 'EFORBIDDEN' : status === 404 ? 'ENOTFOUND'
                          : status === 410 ? 'EGONE' : status === 413 ? 'ETOOLARGE' : 'EHTTP'

/** The name and the file in one envelope, encrypted under a fresh key. Nothing is sent and nothing is stored: what comes
 *  back, { payload, keyString }, can be kept anywhere. With a friendly token the key comes from it, and keyString is null.
 *  file: a Blob or File instead of bytes, read straight into the envelope (the page then never holds the file twice).
 *  pieces: true gives the payload as [IV, ciphertext] (see encryptPieces), the same bytes without a third whole copy. */
export async function lockFile({ bytes, file = null, filename = '', friendlyToken = null, meta = {}, pieces = false, onProgress = () => {} }) {
    if (friendlyToken && !isFriendlyToken(friendlyToken)) throw new TransferError('ETOKEN', 'not a friendly token (word-word-1234)')
    const key = friendlyToken ? await friendlyKey(friendlyToken) : await generateKey()
    let plain = file ? await wrapFile({ filename, ...meta }, file) : wrap({ filename, ...meta }, bytes)
    onProgress('encrypt')
    const payload = await (pieces ? encryptPieces : encryptBytes)(key, plain); plain = null
    return { payload, keyString: friendlyToken ? null : await exportKey(key) }
}

/** The file back from its locked bytes, wherever they came from: { filename, meta, bytes, enveloped }. key: the 43 characters, or a CryptoKey. */
export async function openFile(payload, key) {
    const { meta, bytes, enveloped } = unwrap(await decryptBytes(typeof key === 'string' ? await importKey(key, ['decrypt']) : key, payload))
    return { filename: meta.filename || '', meta, bytes, enveloped }
}

/** The most bytes that a download is read into, whatever a server says: a wrong or hostile server cannot make the page
 *  set aside more than this. Twice the largest file the site offers (100 MB), with room for the envelope and the lock. */
export const LARGEST_PAYLOAD = 200 * 1024 * 1024 + 65536

/** A response's body as one Uint8Array, never more than most bytes (EPROTOCOL beyond, checked before any buffer is made).
 *  With a Content-Length it is read straight into one buffer of that size, so a large payload is not held twice
 *  (arrayBuffer() keeps the pieces and the whole); without one it is read in pieces and counted. A short body is ENETWORK. */
export async function readInOne(res, most = LARGEST_PAYLOAD) {
    most = Math.min(most, LARGEST_PAYLOAD)
    const n = Number(res.headers.get('content-length')), enc = res.headers.get('content-encoding'), plain = !enc || enc === 'identity'
    const tooMuch = () => new TransferError('EPROTOCOL', `the storage would send more than the ${most} bytes this transfer can have`)
    if (plain && n > most) { res.body?.cancel?.().catch?.(() => {}); throw tooMuch() }
    if (!res.body) { const b = new Uint8Array(await res.arrayBuffer()); if (b.length > most) throw tooMuch(); return b }
    const reader = res.body.getReader()
    if (plain && n > 0) {
        const out = new Uint8Array(n); let at = 0
        for (;;) {
            const { done, value } = await reader.read(); if (done) break
            if (at + value.length > n) { reader.cancel(); throw new TransferError('EPROTOCOL', 'the storage sent more bytes than it said') }
            out.set(value, at); at += value.length
        }
        if (at !== n) throw new TransferError('ENETWORK', `the download ended at ${at} of ${n} bytes`, 0)
        return out
    }
    const chunks = []; let total = 0
    for (;;) {
        const { done, value } = await reader.read(); if (done) break
        total += value.length; if (total > most) { reader.cancel(); throw tooMuch() }
        chunks.push(value)
    }
    return joinPieces(chunks)
}

/** An address for the storage, as the server gives it: https only, except a plain http address on this machine (a local test server).
 *  So a wrong server cannot send the page's bytes to a plain address. Returns the URL, or throws EPROTOCOL. */
export function storageAddress(url) {
    let u; try { u = new URL(url) } catch { throw new TransferError('EPROTOCOL', 'the server gave an address for the storage that is not one') }
    const local = u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
    if (u.protocol !== 'https:' && !local) throw new TransferError('EPROTOCOL', `the storage address has to be https, and this one is ${u.protocol}`)
    return u.href
}

export class SendTransfers {

    constructor({ endpoint, accessToken = '', fetch: f } = {}) {
        if (!endpoint) throw new TypeError('SendTransfers: endpoint is required, for example https://send.sgraph.ai')
        this.endpoint    = String(endpoint).replace(/\/+$/, '')
        this.accessToken = accessToken || ''
        this._fetch      = f || ((...a) => globalThis.fetch(...a))
    }

    _auth() {
        const t = this.accessToken
        if (!t) return {}
        if (!/^[a-z0-9_-]+$/i.test(t)) throw new TransferError('EAUTH', 'the access token has characters a header cannot carry')
        return { [TOKEN_HEADER]: t }
    }

    async _call(method, path, { headers = {}, body, auth = false } = {}) {
        let res
        try { res = await this._fetch(this.endpoint + path, { method, mode: 'cors', headers: { ...(auth ? this._auth() : {}), ...headers }, body }) }
        catch (e) { throw new TransferError('ENETWORK', `could not reach ${this.endpoint}: ${e.message}`, 0, e) }
        if (!res.ok) {
            let detail = ''
            try { detail = await res.text() } catch (e) { /* none */ }
            const html = /^\s*</.test(detail)
            throw new TransferError(html ? 'EEDGE' : codeFor(res.status),
                html ? `the edge answered ${res.status} with an HTML page; the status cannot be trusted` : `${method} ${path} -> ${res.status}`,
                res.status, html ? '' : detail.slice(0, 300))
        }
        return res
    }

    // --- the three calls, and the public reads ------------------------------------------------------------------

    async create({ fileSizeBytes = 0, contentTypeHint = 'application/octet-stream', transferId = null, maxDownloads = 0, autoDelete = true, expiresAt = 0, deleteAuthHash = null } = {}) {
        const body = { file_size_bytes: fileSizeBytes, content_type_hint: contentTypeHint, max_downloads: maxDownloads, auto_delete: autoDelete, expires_at: expiresAt }
        if (transferId)     body.transfer_id      = transferId
        if (deleteAuthHash) body.delete_auth_hash = deleteAuthHash
        const res = await this._call('POST', '/api/transfers/create', { auth: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        return res.json()
    }

    async upload(transferId, bytes) {
        const b = toBytes(bytes)
        if (b.length > DIRECT_UPLOAD_LIMIT) throw new TransferError('ETOOLARGE', `a direct upload is kept under ${DIRECT_UPLOAD_LIMIT} bytes; this payload is ${b.length}. Use uploadInParts`)
        const res = await this._call('POST', `/api/transfers/upload/${encodeURIComponent(transferId)}`, { auth: true, headers: { 'content-type': 'application/octet-stream' }, body: b })
        return res.json()
    }

    // --- in parts, for a payload over DIRECT_UPLOAD_LIMIT ---------------------------------------------------------

    async capabilities() {
        const res = await this._call('GET', '/api/presigned/capabilities')
        return res.json()
    }

    /**
     * Put a payload that is already locked into the storage in parts, and end the upload. The access token goes only to
     * the endpoint; a part goes to the address that the endpoint gave, with no header of ours. Gives { uploadId, parts }.
     *   onBytes(sent, all)   after every part that the storage took
     *   signal               an AbortSignal: Cancel. What was put is then thrown away (cancelParts)
     *   parallel             parts on their way at the same time
     *   tries                for each part; between two tries the pause doubles, and while the browser says it is offline it waits for 'online'
     */
    async uploadInParts(transferId, bytes, { onBytes = () => {}, signal = null, parallel = 3, tries = 3, pause = 500 } = {}) {
        const b = Array.isArray(bytes) ? bytes : toBytes(bytes), total = sizeOf(b)          // bytes, or pieces laid end to end (encryptPieces)
        const init = await (await this._call('POST', '/api/presigned/initiate', { auth: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ transfer_id: transferId, num_parts: 0, file_size_bytes: total }) })).json()
        const { upload_id: uploadId, part_urls: urls, part_size: size } = init
        if (!uploadId || !Array.isArray(urls) || !urls.length || !(size > 0) || urls.length !== Math.ceil(total / size)) throw new TransferError('EPROTOCOL', 'the server did not give the parts of an upload')
        const tags = new Array(urls.length), stop = () => { if (signal?.aborted) throw new TransferError('ECANCELLED', 'stopped') }
        let next = 0, sent = 0
        const one = async i => {
            const { part_number: n, upload_url: url } = urls[i]; storageAddress(url)
            const part = spanOf(b, i * size, Math.min(total, (i + 1) * size))
            for (let t = 1; ; t++) {
                stop()
                try {
                    let res
                    try { res = await this._fetch(url, { method: 'PUT', body: part, ...(signal ? { signal } : {}) }) }
                    catch (e) { throw new TransferError(signal?.aborted ? 'ECANCELLED' : 'ENETWORK', `part ${n} did not reach the storage: ${e.message}`, 0) }
                    if (!res.ok) throw new TransferError(codeFor(res.status), `part ${n} -> ${res.status}`, res.status)
                    const etag = res.headers.get('etag'); if (!etag) throw new TransferError('EPROTOCOL', 'the storage gave no ETag; it must expose it to this page')
                    tags[i] = { part_number: n, etag }; sent += part.length; onBytes(sent, total); return
                } catch (e) {
                    if (signal?.aborted || t >= tries || ['EPROTOCOL', 'EAUTH', 'EFORBIDDEN'].includes(e.code)) throw e
                    if (globalThis.navigator?.onLine === false) await new Promise(ok => { globalThis.addEventListener?.('online', ok, { once: true }); signal?.addEventListener('abort', ok, { once: true }) })
                    else await new Promise(ok => setTimeout(ok, pause * 2 ** (t - 1)))
                }
            }
        }
        try { await Promise.all(Array.from({ length: Math.min(parallel, urls.length) }, async () => { while (next < urls.length) await one(next++) })) }
        catch (e) { await this.cancelParts(transferId, uploadId).catch(() => {}); throw e }
        stop()
        await this._call('POST', '/api/presigned/complete', { auth: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ transfer_id: transferId, upload_id: uploadId, parts: tags }) })
        return { uploadId, parts: tags.length }
    }

    async cancelParts(transferId, uploadId) {
        const res = await this._call('POST', `/api/presigned/cancel/${encodeURIComponent(transferId)}/${encodeURIComponent(uploadId)}`, { auth: true })
        return res.json()
    }

    /** A payload that the direct download cannot carry comes from the storage, at an address that the server gives and that lives for a short time. */
    async downloadInOne(transferId, { most = LARGEST_PAYLOAD } = {}) {
        const { download_url: url } = await (await this._call('GET', `/api/presigned/download-url/${encodeURIComponent(transferId)}`)).json()
        if (!url) throw new TransferError('EPROTOCOL', 'the server gave no address for the download')
        storageAddress(url)
        let res; try { res = await this._fetch(url, { method: 'GET' }) } catch (e) { throw new TransferError('ENETWORK', `the storage could not be reached: ${e.message}`, 0) }
        if (!res.ok) throw new TransferError(codeFor(res.status), `the storage answered ${res.status}`, res.status)
        return readInOne(res, most)
    }

    /** The payload, by the way that fits its size (info first): direct, or from the storage. */
    async fetchPayload(transferId) {
        const i = await this.info(transferId), size = Math.max(Number(i.encrypted_size) || 0, Number(i.file_size_bytes) || 0)
        return size > DIRECT_UPLOAD_LIMIT ? this.downloadInOne(transferId, { most: size + 65536 }) : this.download(transferId)          // the envelope and the lock add far less than 64 KB
    }

    async complete(transferId) {
        const res = await this._call('POST', `/api/transfers/complete/${encodeURIComponent(transferId)}`, { auth: true })
        return res.json()
    }

    async info(transferId) {
        const res = await this._call('GET', `/api/transfers/info/${encodeURIComponent(transferId)}`)
        return res.json()
    }

    async download(transferId) {
        const res = await this._call('GET', `/api/transfers/download/${encodeURIComponent(transferId)}`)
        return new Uint8Array(await res.arrayBuffer())
    }

    async downloadBase64(transferId) {
        const res = await this._call('GET', `/api/transfers/download-base64/${encodeURIComponent(transferId)}`)
        return res.json()
    }

    async remove(transferId, deleteSecret) {
        const res = await this._call('DELETE', `/api/transfers/delete/${encodeURIComponent(transferId)}`, { auth: true, headers: { [DELETE_HEADER]: deleteSecret } })
        return res.json()
    }

    /** The server's health, at the route the hosted service serves (measured 20 October 2026: /api/info/health; /api/health is a 404 there). */
    async health() {
        const res = await this._call('GET', '/api/info/health')
        return res.json()
    }

    async version() {
        const res = await this._call('GET', '/api/info/version')
        return res.json()
    }

    // --- the whole job ------------------------------------------------------------------------------------------

    /**
     * Encrypt and upload one file. Returns { transferId, keyString, friendlyToken, encryptedBytes, deleteSecret }.
     *   bytes, filename          the file; the name goes inside the envelope, never to the server
     *   friendlyToken            use a friendly token instead of a random key (the id and the key derive from it)
     *   maxDownloads, expiresAt  0 means unlimited / never; expiresAt is milliseconds since the epoch
     *   revocable                true makes a delete secret, kept by the caller, so the transfer can be deleted later
     *   onProgress               (step) => {} with 'wrap' | 'encrypt' | 'create' | 'upload' | 'complete'
     */
    async send({ bytes, file = null, filename = '', contentTypeHint = 'application/octet-stream', friendlyToken = null, maxDownloads = 0, expiresAt = 0, revocable = false, meta = {}, onProgress = () => {}, onBytes = () => {}, signal = null } = {}) {
        onProgress('wrap')
        const size = file ? file.size : toBytes(bytes).length
        const { payload, keyString } = await lockFile({ bytes, file, filename, friendlyToken, meta, onProgress, pieces: size > DIRECT_UPLOAD_LIMIT - 4096 })
        const stored = await this.store({ payload, fileSizeBytes: size, contentTypeHint, friendlyToken, maxDownloads, expiresAt, revocable, onProgress, onBytes, signal })
        return { transferId: stored.transferId, keyString, friendlyToken: friendlyToken || null, encryptedBytes: sizeOf(payload), deleteSecret: stored.deleteSecret }
    }

    /**
     * Store bytes that are already locked, see lockFile. The key is not asked for, so it cannot be sent by accident.
     * Returns { transferId, deleteSecret }. friendlyToken: the id then comes from the token.
     */
    async store({ payload, fileSizeBytes = 0, contentTypeHint = 'application/octet-stream', friendlyToken = null, maxDownloads = 0, expiresAt = 0, revocable = false, onProgress = () => {}, onBytes = () => {}, signal = null } = {}) {
        const transferId = friendlyToken ? await friendlyId(friendlyToken) : null
        let deleteSecret = null, deleteAuthHash = null
        if (revocable) {
            deleteSecret   = bytesToBase64url(globalThis.crypto.getRandomValues(new Uint8Array(24)))
            deleteAuthHash = await sha256Hex(deleteSecret)
        }
        onProgress('create')
        const created = await this.create({ fileSizeBytes, contentTypeHint, transferId, maxDownloads, expiresAt, deleteAuthHash })
        const id = created.transfer_id
        if (!id) throw new TransferError('EPROTOCOL', 'create returned no transfer_id')
        onProgress('upload')
        if (sizeOf(payload) > DIRECT_UPLOAD_LIMIT) await this.uploadInParts(id, payload, { onBytes, signal })
        else await this.upload(id, joinPieces(payload))
        onProgress('complete')
        await this.complete(id)
        return { transferId: id, deleteSecret }
    }

    /** Download and decrypt one transfer from { transferId, key } or { friendlyToken }. Returns { filename, meta, bytes, enveloped }. */
    async receive({ transferId = null, keyString = null, friendlyToken = null, onProgress = () => {} } = {}) {
        let key, id = transferId
        if (friendlyToken) { key = await friendlyKey(friendlyToken); id = await friendlyId(friendlyToken) }
        else {
            if (!keyString) throw new TransferError('EKEY', 'this link carries no key; paste the key that travelled separately')
            key = await importKey(keyString, ['decrypt'])
        }
        onProgress('download')
        const payload = await this.fetchPayload(id)
        onProgress('decrypt')
        return { transferId: id, ...await openFile(payload, key) }
    }
}

export { base64urlToBytes }
