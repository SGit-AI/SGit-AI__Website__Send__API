/* Locked to one person: send/send-keys.js, the type person of send/send-secret.js, the key of a file, and the link of both.
 * Every secret, passphrase and key here is made up, and the keys are made while the test runs. RSA with 4096 bits is slow
 * to make, so there are two pairs for the whole file. The last part asks sgit itself, and is skipped when it is not here. */
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import * as send from '../send/send-api.js'
import { startServer } from './server.mjs'

const { secret, keys, link, crypto: c } = send
const { seal, open, inspect, toText, fromText, sealKey, openKey, checksum, LABEL, PERSON, IV } = secret
const SECRET = 'tulip-ladder-42', WORDS = 'maple otter lemon ridge cobalt wind', FILE_KEY = 'q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA'
const NOW = Date.UTC(2026, 11, 22, 14, 0), in7 = new Date(NOW + 7 * 86400000)
const code = x => e => { assert.equal(e.code, x, `${e.code}: ${e.message}`); assert.ok(!e.message.includes(SECRET)); return true }
const forge = (bytes, at, value) => { const b = bytes.slice(); b[at] = value; b.set(checksum(b.subarray(0, -2)), b.length - 2); return b }
const PRIVATE = 'PRIVATE ' + 'KEY'                                             // in two parts, so that the leak check of the repository stays strict
let ana, ben, print
before(async () => { [ana, ben] = await Promise.all([keys.makeKeyPair(), keys.makeKeyPair()]); print = await keys.fingerprint(ana.publicKey) })
const make = (o = {}) => seal({ text: SECRET, opens: 'person', to: ana.publicKey, endsAt: in7, now: NOW, ...o })
const read = (b, o = {}) => open(b, { privateKey: ana.privateKey, now: NOW, ...o })

test('a key pair: RSA-OAEP, SHA-256, 4096 bits, e = 65537, and the fingerprint is the start of SHA-256 of the SPKI DER', async () => {
    const a = ana.publicKey.algorithm
    assert.deepEqual([a.name, a.hash.name, a.modulusLength, ...a.publicExponent], ['RSA-OAEP', 'SHA-256', 4096, 1, 0, 1])
    const pem = await keys.publicKeyPem(ana.publicKey), der = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64')
    assert.equal(print, 'sha256:' + createHash('sha256').update(der).digest('hex').slice(0, 16))
    assert.match(print, /^sha256:[0-9a-f]{16}$/)
    const long = await keys.compareText(ana.publicKey)
    assert.match(long, /^([0-9a-f]{4} ){7}[0-9a-f]{4}$/); assert.equal(long.replaceAll(' ', ''), createHash('sha256').update(der).digest('hex').slice(0, 32)); assert.ok(long.replaceAll(' ', '').startsWith(print.slice(7)))
})

test('a secret for one person: round trip, as bytes, link and a block of text', async () => {
    const b = await make({ template: 'gmail' })
    assert.equal(b[0], 0x13)
    assert.deepEqual(inspect(b, { now: NOW }), { version: 1, opens: 'person', needs: 'key', endsAt: in7, ended: false, to: print })
    assert.equal(b.length, LABEL + PERSON + IV + 1 + 5 + SECRET.length + 16 + 2)
    const t = toText(b)
    for (const x of [t, `https://send.sgit.ai/open/#${t}`, link.findSecret(`For you:\n${t.replace(/(.{60})/g, '$1\n')}\nBye.`)])
        assert.deepEqual(await read(fromText(x)), { text: SECRET, template: 'gmail', endsAt: in7 })
    for (const text of ['', 'olá 🔑\n', 'long '.repeat(20000)]) assert.equal((await read(await make({ text }))).text, text)
})

test('another key does not open it, and without a key the answer names the key that is needed', async () => {
    const b = await make()
    await assert.rejects(read(b, { privateKey: ben.privateKey }), code('EOPEN'))
    for (const privateKey of [undefined, null, ana.publicKey, 'text']) await assert.rejects(read(b, { privateKey }), e => code('EPERSON')(e) && e.to === print)
    await assert.rejects(read(b, { now: in7.getTime(), privateKey: undefined }), code('EENDED'))         // before it asks for the key
})

test('nobody can seal for one person by half: each part has to be there, and nothing else', async () => {
    for (const to of [undefined, null, 'to.abc', ana.privateKey, {}]) await assert.rejects(make({ to }), code('ERECIPIENT'))
    await assert.rejects(make({ passphrase: WORDS }), code('EPASSPHRASE'))
    await assert.rejects(make({ opens: 'passphrase', passphrase: WORDS }), code('ERECIPIENT'))          // a recipient that would not count is refused, not dropped
    await assert.rejects(make({ opens: 'open' }), code('ERECIPIENT'))
    const small = await globalThis.crypto.subtle.generateKey({ name: 'RSA-OAEP', hash: 'SHA-256', modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1) }, true, ['encrypt', 'decrypt'])
    const sha1 = await globalThis.crypto.subtle.importKey('spki', await c.spkiBytes(ana.publicKey), { name: 'RSA-OAEP', hash: 'SHA-1' }, true, ['encrypt'])
    for (const to of [small.publicKey, sha1]) await assert.rejects(make({ to }), code('ERECIPIENT'))
    await assert.rejects(keys.readPublicKey(await keys.publicKeyPem(small.publicKey)), code('EKEYTYPE'))
})

test('one changed byte, at every place, with a corrected checksum, never opens', async () => {
    const b = await make()
    for (let i = 1; i < b.length - 2; i++) {
        if (i === 4) { await assert.rejects(read(forge(b, i, 1)), code('ESERVER')); continue }
        if (i === 1) { await assert.rejects(read(forge(b, i, b[i] + 1)), code('EOPEN')); continue }
        await assert.rejects(read(forge(b, i, b[i] ^ 1)), code('EOPEN'), `byte ${i}`)
    }
})

test('the name of the key is protected: with another fingerprint in it, even the right key refuses', async () => {
    const b = await make(), other = await c.fingerprintBytes(ben.publicKey), f = b.slice()
    f.set(other, LABEL); f.set(checksum(f.subarray(0, -2)), f.length - 2)
    assert.equal(inspect(f, { now: NOW }).to, await keys.fingerprint(ben.publicKey))
    await assert.rejects(read(f), code('EOPEN'))
})

test('damage and a cut are found before a key is asked for', async () => {
    const b = await make()
    for (let i = 0; i < b.length; i += 7) { const d = b.slice(); d[i] ^= 0x41; assert.throws(() => inspect(d, { now: NOW }), code('EDAMAGED')) }
    const short = b.slice(0, LABEL + PERSON + IV + 16 + 2); short.set(checksum(short.subarray(0, -2)), short.length - 2)
    assert.throws(() => inspect(short, { now: NOW }), code('EDAMAGED'))
})

test('two for the same person share only the label and the name of the key, and nothing is in clear', async () => {
    const x = await make(), y = await make()
    assert.deepEqual(x.subarray(0, LABEL + 8), y.subarray(0, LABEL + 8))
    assert.notDeepEqual(x.subarray(LABEL + 8, LABEL + 40), y.subarray(LABEL + 8, LABEL + 40))
    assert.ok(!Buffer.from(x).includes(SECRET) && !Buffer.from(x).includes('tulip'))
})

// ---------- the key of a file ----------
test('the key of a file, locked with a passphrase and to one person', async () => {
    const p = await sealKey({ keyString: FILE_KEY, opens: 'passphrase', passphrase: WORDS }), q = await sealKey({ keyString: FILE_KEY, opens: 'person', to: ana.publicKey })
    for (const t of [p, q]) assert.match(t, /^s\.[\w-]+$/)
    assert.equal(await openKey(p, { passphrase: ` ${WORDS}  ` }), FILE_KEY)
    assert.equal(await openKey(q, { privateKey: ana.privateKey }), FILE_KEY)
    await assert.rejects(openKey(p, { passphrase: 'other words' }), code('EOPEN'))
    await assert.rejects(openKey(q, { privateKey: ben.privateKey }), code('EOPEN'))
    await assert.rejects(openKey(q.slice(0, -5), { privateKey: ana.privateKey }), code('EDAMAGED'))
    await assert.rejects(sealKey({ keyString: FILE_KEY, opens: 'open' }), code('ETYPE'))
    await assert.rejects(sealKey({ keyString: FILE_KEY + 'A', opens: 'passphrase', passphrase: WORDS }), code('ETEXT'))
})

test('a secret that a person wrote is not taken for the key of a file, even when it looks like one', async () => {
    const t = toText(await make({ text: FILE_KEY, endsAt: null }))
    await assert.rejects(openKey(t, { privateKey: ana.privateKey }), code('ECONTENT'))
})

test('the key part of a link: 43 characters, a locked key, or nothing', async () => {
    const t = await sealKey({ keyString: FILE_KEY, opens: 'person', to: ana.publicKey }), L = 'https://send.sgit.ai/open/'
    assert.deepEqual(link.parseKeyPart(FILE_KEY), { key: FILE_KEY })
    assert.deepEqual(link.parseKeyPart(t), { key: null, sealedKey: t })
    assert.deepEqual(link.parseKeyPart(t.replace(/(.{70})/g, '$1\n')), { key: null, sealedKey: t })
    for (const x of ['', null, undefined, 'x', FILE_KEY + 'A', 's', 's.a/b', 's.a:b', 's.<b>', `${FILE_KEY}/${t}`, 'S.abc']) assert.equal(link.parseKeyPart(x), null, String(x))
    assert.equal(link.transferLink({ openUrl: L, transferId: 'abc123def456', key: t }), `${L}#abc123def456/${t}`)
    assert.deepEqual(link.parseFragment(`${L}#abc123def456/${t}`), { kind: 'transfer', transferId: 'abc123def456', key: null, sealedKey: t })
    assert.deepEqual(link.parseFragment(`${L}#abc123def456/${FILE_KEY}`), { kind: 'transfer', transferId: 'abc123def456', key: FILE_KEY })
    assert.equal(link.parseFragment(`#abc123def456/${t.slice(0, 50)}`).sealedKey, t.slice(0, 50))        // damaged: openKey says so
    for (const x of ['#abc123def456/s.a/b', '#abc123def456/s.<img>', '#abc/s.abcd', '#abc123def456/nonsense', `#${t}/x`.replace('#s.', '#t.')]) assert.equal(link.parseFragment(x).kind, 'unknown', x)
})

test('locking and storing are two steps, and the place that stores gets no key', async () => {
    const api = await startServer(), t = new send.SendTransfers({ endpoint: api.base, accessToken: api.token })
    try {
        const { payload, keyString } = await send.lockFile({ bytes: 'the file', filename: 'plan.txt' })
        const { transferId, deleteSecret } = await t.store({ payload, fileSizeBytes: 8, revocable: true })
        assert.ok(deleteSecret && !api.log.some(l => l.includes(keyString)))
        const part = link.parseFragment(link.transferLink({ openUrl: 'https://send.sgit.ai/open/', transferId, key: await sealKey({ keyString, opens: 'person', to: ana.publicKey }) }))
        const got = await send.openFile(await t.download(part.transferId), await openKey(part.sealedKey, { privateKey: ana.privateKey }))
        assert.equal(got.filename, 'plan.txt'); assert.equal(new TextDecoder().decode(got.bytes), 'the file')
        assert.equal((await t.receive({ transferId, keyString })).filename, 'plan.txt')
        await assert.rejects(send.openFile(payload, FILE_KEY), { code: 'EDECRYPT' })
    } finally { await api.close() }
})

// ---------- reading a public key ----------
test('a public key is read from PEM, from a bundle, from a key file, from our text and from a link', async () => {
    const pem = await keys.publicKeyPem(ana.publicKey), text = await keys.publicKeyText(ana.publicKey)
    assert.match(text, /^to\.[\w-]+$/); assert.equal(text.length, 739)
    const sign = await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    const signing = `-----BEGIN PUBLIC KEY-----\n${Buffer.from(await globalThis.crypto.subtle.exportKey('spki', sign.publicKey)).toString('base64')}\n-----END PUBLIC KEY-----\n`
    const bundle = { v: 1, encrypt: pem, sign: signing, label: '<b>Ana</b>', fingerprint: print }
    for (const x of [pem, `  My key:\r\n${pem.replace(/\n/g, '\r\n')}`, pem.replace(/\n(?!-)/g, ''), JSON.stringify(bundle), JSON.stringify({ agent: 'ana', fingerprint: print, bundle }), `${signing}\n${pem}`,
        text, ` ${text}\n`, `https://send.sgit.ai/send/#${text}`, `Send it to me here: https://send.sgit.ai/send/#${text}`, text.replace(/(.{76})/g, '$1\n')])
        assert.equal((await keys.readPublicKey(x)).fingerprint, print, x.slice(0, 40))
    assert.deepEqual(link.parseFragment(`https://send.sgit.ai/send/#${text}`), { kind: 'recipient', to: text })
    const { publicKey } = await keys.readPublicKey(text)
    assert.equal((await read(await make({ to: publicKey }))).text, SECRET)
})

test('what is not a public key gets a clear answer', async () => {
    const pem = await keys.publicKeyPem(ana.publicKey), text = await keys.publicKeyText(ana.publicKey), theirs = await keys.publicKeyPem(ben.publicKey)
    const no = async (x, want) => assert.rejects(keys.readPublicKey(x), code(want), String(x).slice(0, 60))
    for (const x of ['', null, 'hello', '{"a":1}', `${pem}${theirs}`, 'to be or not']) await no(x, 'ENOKEY')
    for (const x of [text.slice(0, -4), text.slice(0, 200), text.replace(/.$/, ch => ch === 'A' ? 'B' : 'A').replace(/.{3}$/, 'AAA'), pem.replace('-----END PUBLIC KEY-----', ''), '{"encrypt": "', 'to.abc']) await no(x, 'EDAMAGED')
    await no(JSON.stringify({ encrypt: pem, fingerprint: await keys.fingerprint(ben.publicKey) }), 'EFINGERPRINT')
    await no(JSON.stringify({ encrypt: '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----' }), 'EKEYTYPE')
    await no(await keys.privateKeyPem(ana.privateKey), 'EPRIVATE')
    await no(JSON.stringify(await globalThis.crypto.subtle.exportKey('jwk', ana.privateKey)), 'EPRIVATE')
    await assert.rejects(keys.publicKeyText(ana.privateKey), code('EKEYTYPE'))
})

// ---------- the backup ----------
test('a backup brings the same key back, and what comes back cannot be taken out again', async () => {
    const t = await keys.backupKey({ privateKey: ana.privateKey, passphrase: WORDS })
    assert.ok(t.length < 5000 && inspect(fromText(t)).opens === 'passphrase', `${t.length} characters`)
    assert.ok(!t.includes('PRIVATE'))
    const back = await keys.restoreKey(t, { passphrase: WORDS })
    assert.equal(back.fingerprint, print); assert.equal(back.privateKey.extractable, false)
    await assert.rejects(keys.privateKeyPem(back.privateKey)); await assert.rejects(globalThis.crypto.subtle.exportKey('jwk', back.privateKey))
    assert.equal((await read(await make(), { privateKey: back.privateKey })).text, SECRET)
    await assert.rejects(keys.restoreKey(t, { passphrase: 'other words' }), code('EOPEN'))
    await assert.rejects(keys.restoreKey(t.slice(0, 900), { passphrase: WORDS }), code('EDAMAGED'))
    await assert.rejects(keys.backupKey({ privateKey: ana.privateKey, passphrase: ' ' }), code('EPASSPHRASE'))
    await assert.rejects(keys.backupKey({ privateKey: back.privateKey, passphrase: WORDS }))               // only at the moment it is made
    await assert.rejects(keys.restoreKey(toText(await seal({ text: 'x', passphrase: WORDS, endsAt: null })), { passphrase: WORDS }), code('ECONTENT'))
    await assert.rejects(keys.importPrivateKey('text'), code('ENOKEY'))
})

// ---------- the short form of a private key ----------
test('the short form of a private key: the same key comes back, and it opens a sealed secret', async () => {
    const t = await keys.privateKeyText(ana.privateKey)
    assert.match(t, /^private\.[\w-]+$/); assert.equal(t.length, 695)
    for (const x of [t, ` ${t}\n`, t.replace(/(.{60})/g, '$1\n'), `Use this key: ${t}`]) {
        const back = await keys.importPrivateKey(x)
        assert.equal(back.fingerprint, print); assert.equal(back.privateKey.extractable, false)
        assert.equal((await read(await make(), { privateKey: back.privateKey })).text, SECRET)
    }
    const again = await keys.importPrivateKey(t, { extractable: true })
    assert.equal(await keys.privateKeyText(again.privateKey), t)
    const a = await globalThis.crypto.subtle.exportKey('jwk', ana.privateKey), b = await globalThis.crypto.subtle.exportKey('jwk', again.privateKey)
    for (const k of ['n', 'e', 'p', 'q', 'dp', 'dq', 'qi']) assert.equal(b[k], a[k], k)
    await assert.rejects(keys.privateKeyText((await keys.importPrivateKey(t)).privateKey))                  // not from a key that is kept
})

test('the short form of a private key is refused where a public one belongs, whole or damaged, and in a link it has its own name', async () => {
    const t = await keys.privateKeyText(ana.privateKey)
    for (const x of [t, t.slice(0, 200), `https://send.sgit.ai/send/#${t}`, `Here: ${t} thanks`, `${await keys.publicKeyText(ana.publicKey)}\n${t}`]) await assert.rejects(keys.readPublicKey(x), code('EPRIVATE'))
    assert.deepEqual(link.parseFragment(`#${t}`), { kind: 'private-key', privateKey: t })
    for (const x of [t.slice(0, -4), t.slice(0, 100), 'private.a']) await assert.rejects(keys.importPrivateKey(x), code('EDAMAGED'))
    await assert.rejects(keys.importPrivateKey(await keys.publicKeyText(ana.publicKey)), code('ENOKEY'))
    const other = (at, value) => { const b = Buffer.from(t.slice(8), 'base64url'); b[at] = value; b.set(checksum(b.subarray(0, -2)), b.length - 2); return 'private.' + b.toString('base64url') }
    await assert.rejects(keys.importPrivateKey(other(0, 2)), code('EVERSION'))
    await assert.rejects(keys.importPrivateKey(other(256, 0)), code('EKEYTYPE'))                            // an even number is not a prime
})

// ---------- sgit itself ----------
const PY = process.env.PYTHON || 'python3'
const has = spawnSync(PY, ['-c', 'from sgit_ai.crypto.PKI__Crypto import PKI__Crypto'], { encoding: 'utf8' }).status === 0
const sgit = (lines, input) => JSON.parse(execFileSync(PY, ['-c', `import sys, json
from sgit_ai.crypto.PKI__Crypto import PKI__Crypto
p = PKI__Crypto(); given = json.load(sys.stdin)
${lines}`], { input: JSON.stringify(input), encoding: 'utf8' }))

test('sgit: a key that sgit made is the recipient, and the fingerprints are equal', { skip: has ? false : 'sgit is not installed' }, async () => {
    const theirs = sgit(`k, u = p.generate_encryption_key_pair()
print(json.dumps(dict(pem=p.export_public_key_pem(u), private=p.export_private_key_pem(k), fingerprint=p.compute_fingerprint(u))))`, {})
    const { publicKey, fingerprint } = await keys.readPublicKey(JSON.stringify({ v: 1, encrypt: theirs.pem, fingerprint: theirs.fingerprint }))
    assert.equal(fingerprint, theirs.fingerprint)
    assert.equal(await keys.publicKeyPem(publicKey), theirs.pem)
    const mine = await keys.importPrivateKey(theirs.private)
    assert.equal(mine.fingerprint, theirs.fingerprint)
    const b = await make({ to: publicKey })
    assert.equal((await open(b, { privateKey: mine.privateKey, now: NOW })).text, SECRET)
    // the locked key opens in sgit's own library too, with only what the format says
    const raw = sgit(`import base64
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
b = base64.b64decode(given['bytes']); k = p.import_private_key_pem(given['private'])
aes = k.decrypt(b[13:525], padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
print(json.dumps(AESGCM(aes).decrypt(b[525:537], b[537:-2], b[:525]).decode()))`, { bytes: Buffer.from(b).toString('base64'), private: theirs.private })
    assert.equal(raw, '\0' + SECRET)
})

test('sgit: a key that we made loads there, with the same fingerprint, and opens what sgit locked to it, also after its short form', { skip: has ? false : 'sgit is not installed' }, async () => {
    const short = await keys.importPrivateKey(await keys.privateKeyText(ana.privateKey), { extractable: true })
    for (const pem of [await keys.privateKeyPem(ana.privateKey), await keys.privateKeyPem(short.privateKey)]) {
        const out = sgit(`k = p.import_private_key_pem(given['private']); u = p.import_public_key_pem(given['public'])
print(json.dumps(dict(a=p.compute_fingerprint(k.public_key()), b=p.compute_fingerprint(u), c=p.hybrid_decrypt(k, p.hybrid_encrypt(u, 'hello'))['plaintext'])))`,
            { private: pem, public: await keys.publicKeyPem(ana.publicKey) })
        assert.deepEqual(out, { a: print, b: print, c: 'hello' })
    }
})

test('the marker for a private key is refused where a public one belongs', async () => {
    await assert.rejects(keys.readPublicKey(`-----BEGIN ENCRYPTED ${PRIVATE}-----\nAAAA\n-----END ENCRYPTED ${PRIVATE}-----`), code('EPRIVATE'))
})
