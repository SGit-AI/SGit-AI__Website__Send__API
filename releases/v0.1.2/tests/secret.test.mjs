/* A sealed secret, send/send-secret.js. Every secret and passphrase here is made up.
 * The first part is the test file of the reference (issue 177), run against this release. The second part checks this
 * release and the reference against each other, and finding a secret in a link or in a block of text. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seal, open, inspect, toText, toLink, fromText, checksum, LABEL, KEY, SALT, IV } from '../send/send-secret.js'
import * as send from '../send/send-api.js'
import * as reference from './reference/label.mjs'
import { parseFragment, findSecret } from '../send/send-link.js'

const NOW = Date.UTC(2026, 11, 22, 14, 0), DAY = 86400000
const WORDS = 'maple otter lemon ridge cobalt wind', SECRET = 'tulip-ladder-42'
const in7 = new Date(NOW + 7 * DAY)
const make = (o = {}) => seal({ text: SECRET, passphrase: WORDS, endsAt: in7, now: NOW, ...o })
const makeOpen = (o = {}) => make({ opens: 'open', passphrase: undefined, ...o })
const read = (b, o = {}) => open(b, { passphrase: WORDS, now: NOW, ...o })
// Two fixed examples, the ones in README.md, so that another program can be checked against them.
const FIXED_OPEN = 's.ER5-OACYAlT4qQLh6vfCrVAF0yXrCTX8u_LzYR-58Ct5xGu5dkHMer5BfSCGa1HL8VbayPHy6WppAbSG34oxwKD4ypdMdoCahFg-BJldOl5k31o'
const FIXED_PASS = 's.Eh5-OACGIPWOo99othTJS4BxTFwkNkvo2Eom9AMquSm68vtFIgiZoRL4PaGOFgEie-26ZoVKrhSvQAMAfcGBxYB0PA'
const code = c => e => { assert.equal(e.code, c, `${e.code}: ${e.message}`); assert.ok(!e.message.includes(SECRET)); return true }
/** An attacker's change: the checksum is made right again, so only the encryption can notice. */
const forge = (bytes, at, value) => { const b = bytes.slice(); b[at] = value; b.set(checksum(b.subarray(0, -2)), b.length - 2); return b }
const has = (hay, needle) => Buffer.from(hay).includes(Buffer.from(needle))

test('the checksum matches the published check value of CRC-16/CCITT-FALSE', () => {
    assert.deepEqual(checksum(new TextEncoder().encode('123456789')), Uint8Array.of(0x29, 0xb1))
})

test('round trip, passphrase, as bytes, link and a block of text with line breaks', async () => {
    const b = await make({ template: 'gmail' })
    assert.deepEqual([...b.subarray(0, LABEL)], [0x12, 0x1e, 0x7e, 0x38, 0])
    assert.deepEqual(inspect(b, { now: NOW }), { version: 1, opens: 'passphrase', needs: 'passphrase', endsAt: in7, ended: false })
    for (const t of [toLink(b, 'https://send.sgit.ai/secret/'), toText(b), toText(b).replace(/(.{30})/g, '$1\r\n')])
        assert.deepEqual(await read(fromText(t)), { text: SECRET, template: 'gmail', endsAt: in7 })
    assert.equal((await read(b, { passphrase: '  maple  otter lemon\nridge cobalt wind ' })).text, SECRET)
})

test('round trip, open: asks for nothing', async () => {
    const b = await makeOpen()
    assert.equal(inspect(b, { now: NOW }).needs, 'nothing')
    assert.deepEqual(await open(b, { now: NOW }), { text: SECRET, template: '', endsAt: in7 })
})

test('a wrong or missing passphrase never gives a secret', async () => {
    const b = await make()
    await assert.rejects(read(b, { passphrase: 'maple otter lemon bridge cobalt wind' }), code('EOPEN'))
    await assert.rejects(read(b, { passphrase: '' }), code('EPASSPHRASE'))
})

test('forgetting the passphrase never makes an open secret by accident', async () => {
    await assert.rejects(make({ passphrase: '  ' }), code('EPASSPHRASE'))
    await assert.rejects(make({ opens: 'open' }), code('EPASSPHRASE'))
})

test('a changed type does not open, in both directions, with a corrected checksum', async () => {
    await assert.rejects(open(forge(await make({ text: 'x'.repeat(50) }), 0, 0x11), { now: NOW }), code('EOPEN'))
    await assert.rejects(read(forge(await makeOpen(), 0, 0x12)), code('EOPEN'))
})

test('the label itself is protected: same key, same place, another label', async () => {
    // Every byte after the label is untouched, so the key and IV are right and only the label differs.
    for (const at of [1, 2, 3]) {
        const b = await makeOpen()
        await assert.rejects(open(forge(b, at, b[at] + 1), { now: NOW }), code('EOPEN'))
    }
})

test('a changed end date does not open, with a corrected checksum', async () => {
    const b = await make(), later = forge(b, 2, b[2] + 1)
    assert.ok(inspect(later, { now: NOW }).endsAt > in7)
    await assert.rejects(read(later), code('EOPEN'))
    let none = b; for (const at of [1, 2, 3]) none = forge(none, at, 0)
    assert.equal(inspect(none, { now: NOW }).endsAt, null)
    await assert.rejects(read(none), code('EOPEN'))
})

test('the end date: opens just before, refuses at the moment itself, rounds up to a quarter hour', async () => {
    const b = await make(), end = in7.getTime()
    assert.equal((await read(b, { now: end - 1 })).text, SECRET)
    await assert.rejects(read(b, { now: end, passphrase: undefined }), code('EENDED'))   // before it asks for the passphrase
    assert.equal(inspect(b, { now: end }).ended, true)
    const odd = await makeOpen({ endsAt: new Date(NOW + 3600001) })
    assert.equal(inspect(odd, { now: NOW }).endsAt.toISOString(), '2026-12-22T15:15:00.000Z')
    await assert.rejects(make({ endsAt: new Date(NOW) }), code('EDATE'))
    await assert.rejects(make({ endsAt: undefined }), code('EDATE'))
    assert.equal((await open(await makeOpen({ endsAt: null }), { now: NOW + 9999 * DAY })).endsAt, null)
})

test('one damaged byte, at every place, is called damage before a passphrase is asked for', async () => {
    for (const b of [await make(), await makeOpen()])
        for (let i = 0; i < b.length; i++) { const d = b.slice(); d[i] ^= 0x41; assert.throws(() => inspect(d, { now: NOW }), code('EDAMAGED')) }
})

test('one changed byte after the label, with a corrected checksum, never opens', async () => {
    const b = await makeOpen()
    for (let i = LABEL; i < b.length - 2; i++) await assert.rejects(open(forge(b, i, b[i] ^ 1), { now: NOW }), code('EOPEN'))
    const p = await make()
    for (const i of [LABEL, LABEL + SALT, LABEL + SALT + IV, p.length - 3]) await assert.rejects(read(forge(p, i, p[i] ^ 1)), code('EOPEN'))
})

test('the two fixed examples open', async () => {
    assert.equal((await open(fromText(FIXED_OPEN), { now: NOW })).text, SECRET)
    assert.equal((await read(fromText(FIXED_PASS))).text, SECRET)
})

test('a cut link is damage, and other text is not a secret', async () => {
    const t = FIXED_OPEN                          // fixed, because a 2 byte checksum misses 1 random cut in 65,536
    for (let n = 3; n < t.length; n++) assert.throws(() => inspect(fromText(t.slice(0, n)), { now: NOW }), code('EDAMAGED'))
    for (const x of ['', 'hello', '#abc123def456', 'https://send.sgit.ai/open/#river-cloud-3847']) assert.throws(() => fromText(x), code('EMARK'))
})

test('an unknown type, a newer version and a limit on openings are refused, not guessed', async () => {
    const b = await make()
    for (const t of [0, 4, 15]) assert.throws(() => inspect(forge(b, 0, 0x10 | t), { now: NOW }), code('ETYPE'))
    for (const v of [0, 2, 15]) assert.throws(() => inspect(forge(b, 0, v << 4 | 2), { now: NOW }), code('EVERSION'))
    await assert.rejects(read(forge(b, 4, 1)), code('ESERVER'))
})

test('for one person: the page knows what it needs, and refuses politely', async () => {
    const b = forge(await make(), 0, 0x13)
    assert.equal(inspect(b, { now: NOW }).needs, 'key')
    await assert.rejects(read(b), code('ENOTYET'))
    await assert.rejects(make({ opens: 'person' }), code('ENOTYET'))
})

test('an empty text, other alphabets and a long text come back whole', async () => {
    for (const text of ['', '\ufeffolá 🔑 пароль\n', 'long text, '.repeat(10000)])
        for (const b of [await make({ text }), await makeOpen({ text })]) assert.equal((await read(fromText(toText(b)))).text, text)
})

test('the secret, the template and the passphrase are never in clear in the bytes', async () => {
    for (const b of [await make({ template: 'gmail' }), await makeOpen({ template: 'gmail' })])
        for (const s of [SECRET, 'gmail', WORDS, 'tulip', 'maple']) { assert.ok(!has(b, s)); assert.ok(!toText(b).includes(Buffer.from(s).toString('base64url').slice(0, 6))) }
})

test('two seals of the same secret share only the label', async () => {
    const a = await makeOpen(), b = await makeOpen()
    assert.deepEqual(a.subarray(0, LABEL), b.subarray(0, LABEL))
    assert.notDeepEqual(a.subarray(LABEL, LABEL + KEY), b.subarray(LABEL, LABEL + KEY))
    assert.notDeepEqual(a.subarray(LABEL + KEY, LABEL + KEY + IV), b.subarray(LABEL + KEY, LABEL + KEY + IV))
})

// ---------- this release and the reference ----------
/** Runs f with counted numbers in place of random ones, so that two programs can be compared byte for byte. */
async function counted(f) {
    let n = 0
    Object.defineProperty(globalThis.crypto, 'getRandomValues', { configurable: true, value: a => { for (let i = 0; i < a.length; i++) a[i] = n++ * 37 + 11 & 255; return a } })
    try { return await f() } finally { delete globalThis.crypto.getRandomValues }
}
const CASES = [
    { opens: 'passphrase', passphrase: WORDS }, { opens: 'open', passphrase: undefined },
    { opens: 'passphrase', passphrase: ' cafe\u0301  otter ', template: 'gmail', endsAt: null }, { opens: 'open', passphrase: undefined, template: 'gmail', text: '' },
    { opens: 'passphrase', passphrase: WORDS, text: 'olá 🔑 '.repeat(300) }]

test('with the same random numbers, this release and the reference make the same bytes', async () => {
    for (const o of CASES) {
        const all = { text: SECRET, endsAt: in7, now: NOW, ...o }
        const mine = await counted(() => seal(all)), theirs = await counted(() => reference.seal(all))
        assert.deepEqual(mine, theirs)
        assert.equal(toText(mine), reference.toText(theirs))
    }
})

test('this release and the reference open each other\'s secrets', async () => {
    for (const o of CASES) {
        const all = { text: SECRET, endsAt: in7, now: NOW, ...o }, how = { passphrase: o.passphrase, now: NOW }
        const want = { text: all.text, template: o.template ?? '', endsAt: all.endsAt }
        assert.deepEqual(await open(fromText(reference.toText(await reference.seal(all))), how), want)
        assert.deepEqual(await reference.open(reference.fromText(toText(await seal(all))), how), want)
    }
})

test('they refuse the same things with the same code and the same words', async () => {
    const b = await make(), o = await makeOpen(), told = f => f().then(() => 'opened', e => [e.code, e.message])
    const bad = [forge(b, 1, b[1] + 1), forge(b, 0, 0x13), forge(b, 0, 0x22), forge(b, 0, 0x14), forge(b, 4, 1), b.slice(0, 40), o.slice(0, 2), new Uint8Array(0), forge(o, 60, o[60] ^ 1), 'text', null]
    for (const x of bad) assert.deepEqual(await told(() => read(x)), await told(() => reference.open(x, { passphrase: WORDS, now: NOW })))
    for (const how of [{ passphrase: '' }, { passphrase: 'wrong' }, { passphrase: WORDS, now: in7.getTime() }]) assert.deepEqual(await told(() => open(b, { now: NOW, ...how })), await told(() => reference.open(b, { now: NOW, ...how })))
    for (const how of [{ opens: 'person' }, { opens: 'toString' }, { text: 5 }, { template: 'No' }, { passphrase: '' }, { endsAt: new Date(0) }, { endsAt: new Date(NOW * 100) }]) assert.deepEqual(await told(() => make(how)), await told(() => reference.seal({ text: SECRET, passphrase: WORDS, endsAt: in7, now: NOW, ...how })))
})

test('it is all there from the one import', async () => {
    const b = await send.secret.seal({ text: SECRET, passphrase: send.friendly.randomWords(6).join(' '), endsAt: null })
    assert.equal(send.link.findSecret(`see ${send.secret.toText(b)}`), send.secret.toText(b))
    assert.equal(send.secret.inspect(b).version, send.secret.FORMAT_VERSION)
})

// ---------- in a link, and in a block of text ----------
test('parseFragment knows a sealed secret, whole or damaged', () => {
    for (const t of [FIXED_OPEN, FIXED_PASS]) for (const x of ['#' + t, `https://send.sgit.ai/secret/#${t}`, `#${t}|ignored`, `# ${t.slice(0, 40)}\n${t.slice(40)}`]) assert.deepEqual(parseFragment(x), { kind: 'secret', sealed: t })
    assert.deepEqual(parseFragment('#' + FIXED_OPEN.slice(0, 50)), { kind: 'secret', sealed: FIXED_OPEN.slice(0, 50) })
    assert.throws(() => inspect(fromText(parseFragment('#s.').sealed)), code('EDAMAGED'))
    assert.equal(parseFragment('#s.pass:ab12cd34').kind, 'vault-key')               // as in v0.1.1: a vault passphrase may start this way
})

test('findSecret takes it out of a block, whatever is around it', () => {
    const lines = FIXED_PASS.replace(/(.{30})/g, '$1\r\n'), link = `https://send.sgit.ai/secret/#${FIXED_PASS}`
    const block = ['A sealed secret for you. This is a trial.', 'You also need a passphrase. Ask the sender for it.', '1. Go to https://send.sgit.ai/secret/', '2. Paste all of this text.', '', FIXED_PASS].join('\n')
    for (const x of [FIXED_PASS, `  ${FIXED_PASS}\n`, link, block, lines, `Two words.\n${lines}\nThanks, and good bye. More words.`, `<${link}>`, `(${link}).`, `"${FIXED_PASS}",`, `${FIXED_PASS} thanks`, `${block}\n\nKind regards\nA friend`])
        assert.equal(findSecret(x), FIXED_PASS, x)
})

test('findSecret takes the last whole one, and says nothing when there is none', () => {
    assert.equal(findSecret(`${FIXED_PASS}\n${FIXED_OPEN}`), FIXED_OPEN)
    assert.equal(findSecret(`${FIXED_OPEN}\n${FIXED_PASS}\n${FIXED_OPEN.slice(0, 60)}`), FIXED_PASS)
    for (const x of ['', null, undefined, 'hello', 'Some words. And more words.', 's.', 'secrets.txt', '#river-cloud-3847']) assert.equal(findSecret(x), null)
})

test('findSecret gives a damaged one back, so that the page can say so', () => {
    for (const x of [FIXED_PASS.slice(0, 60), `Here: ${FIXED_PASS.slice(0, 61)}`, FIXED_PASS.slice(0, 40) + '*' + FIXED_PASS.slice(41), 's.A']) assert.throws(() => inspect(fromText(findSecret(x))), code('EDAMAGED'))
})

test('findSecret stays quick on a very long text', () => {
    const start = Date.now()
    for (const x of ['s.a '.repeat(100000), 's.' + 'ab '.repeat(200000), 's.'.repeat(200000)]) findSecret(x)
    assert.ok(Date.now() - start < 5000)
})
