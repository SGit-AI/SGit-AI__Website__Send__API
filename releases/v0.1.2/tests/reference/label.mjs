/* label.mjs: a working reference for the label in front of a sealed secret (issue 177).
 *
 * A DESIGN FOR REVIEW. Nobody has approved it for security. Do not use it for a real secret.
 *
 *   byte 0       version (high 4 bits) and how it opens (low 4 bits)  \
 *   bytes 1-3    end date: quarter hours since 1970, UTC. 0 = none     } the label, 5 bytes, public, protected
 *   byte 4       most openings. 0 = no limit. Needs a server          /
 *   then         the key (open, 32 bytes) or the salt (passphrase, 16 bytes)
 *   then         IV (12), the sealed text, the tag (16)
 *   last 2       checksum of everything before it (CRC-16, finds damage only)
 *
 * Runs in a browser on https or localhost, and in Node 20 or later. No dependencies.
 */
export const VERSION    = 1
export const TYPES      = Object.freeze({ open: 1, passphrase: 2, person: 3 })
export const ITERATIONS = 600000                                  // fixed by version 1, never read from the label
export const LABEL = 5, KEY = 32, SALT = 16, IV = 12, TAG = 16, CHECK = 2
const QUARTER = 15 * 60 * 1000
const MARK    = 's.'

const fail = (code, message, more = {}) => { throw Object.assign(new Error(message), { code, ...more }) }
const DAMAGED = 'This secret is damaged or incomplete. Copy all of it again, or ask the sender for a new one.'

// ---------- small helpers (the first three are in send-crypto.js already) ----------
const randomBytes = n => globalThis.crypto.getRandomValues(new Uint8Array(n))
const toB64 = b => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }
const fromB64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length } return out }

/** CRC-16/CCITT-FALSE. It finds accidents. It proves nothing about who made or changed the bytes. */
export function checksum(bytes) {
    let c = 0xffff
    for (const b of bytes) { c ^= b << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff }
    return Uint8Array.of(c >> 8, c & 255)
}

/** What both sides do to a typed passphrase. Part of version 1: a change here needs a new version. */
export const tidy = p => String(p ?? '').normalize('NFC').trim().replace(/\s+/g, ' ')

// ---------- the encryption: what send-crypto.js does, plus the label as additional authenticated data ----------
const importKey = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
async function passphraseKey(passphrase, salt) {                  // the same key as deriveKeyPbkdf2(passphrase, bytesToBase64url(salt))
    const enc = new TextEncoder()
    const material = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(toB64(salt)), iterations: ITERATIONS },
        material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

// ---------- seal ----------
/** The bytes of a sealed secret. opens: 'passphrase' (the default) or 'open'. endsAt: a Date, or null for no end. */
export async function seal({ text, template = '', opens = 'passphrase', passphrase, endsAt, now = Date.now() }) {
    if (opens === 'person') fail('ENOTYET', 'Sealing for one person is not possible yet.')
    if (!Object.hasOwn(TYPES, opens)) fail('ETYPE', 'Choose how it opens: open or passphrase.')
    if (typeof text !== 'string') fail('ETEXT', 'The secret has to be text.')
    if (template && !/^[a-z0-9-]{1,32}$/.test(template)) fail('ETEMPLATE', 'A template name is 1 to 32 small letters, digits or hyphens.')
    const phrase = tidy(passphrase)
    if (opens === 'passphrase' && !phrase) fail('EPASSPHRASE', 'Type a passphrase, or switch it off.')
    if (opens === 'open' && phrase) fail('EPASSPHRASE', 'A passphrase was given, but this type does not use one.')

    let end = 0
    if (endsAt !== null) {
        if (!(endsAt instanceof Date) || !(endsAt.getTime() > now)) fail('EDATE', 'Choose an end date in the future.')
        end = Math.ceil(endsAt.getTime() / QUARTER)                // rounded up, so it never ends early
        if (end > 0xffffff) fail('EDATE', 'That end date is too far away.')
    }
    const label  = Uint8Array.of(VERSION << 4 | TYPES[opens], end >> 16, end >> 8 & 255, end & 255, 0)
    const opener = randomBytes(opens === 'open' ? KEY : SALT)
    const key    = opens === 'open' ? await importKey(opener) : await passphraseKey(phrase, opener)
    const enc    = new TextEncoder(), name = enc.encode(template), iv = randomBytes(IV)
    const inside = join(Uint8Array.of(name.length), name, enc.encode(text))
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: label }, key, inside))
    const all    = join(label, opener, iv, sealed)
    return join(all, checksum(all))
}

// ---------- read the label, before anything is opened ----------
/** { version, opens, needs, endsAt, ended }, or an error that says what to do. Nothing here is proven until open() works. */
export function inspect(bytes, { now = Date.now() } = {}) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 1 + CHECK) fail('EDAMAGED', DAMAGED)
    const sum = checksum(bytes.subarray(0, -CHECK))
    if (sum[0] !== bytes.at(-2) || sum[1] !== bytes.at(-1)) fail('EDAMAGED', DAMAGED)
    const version = bytes[0] >> 4, type = bytes[0] & 15
    if (version !== VERSION) fail('EVERSION', 'This secret needs a different version of this page. Load the page again. If that does not help, ask the sender for a new one.', { version })
    const opens = Object.keys(TYPES).find(k => TYPES[k] === type)
    if (!opens) fail('ETYPE', 'This secret opens in a way this page does not know. Load the page again. If that does not help, ask the sender for a new one.', { type })
    if (bytes.length < LABEL + CHECK) fail('EDAMAGED', DAMAGED)
    if (bytes[4]) fail('ESERVER', 'This secret has a limit on how often it opens. This page cannot count that, so it does not open it.', { openings: bytes[4] })
    if (opens !== 'person' && bytes.length < LABEL + (opens === 'open' ? KEY : SALT) + IV + 1 + TAG + CHECK) fail('EDAMAGED', DAMAGED)
    const end = bytes[1] << 16 | bytes[2] << 8 | bytes[3]
    const endsAt = end ? new Date(end * QUARTER) : null
    return { version, opens, needs: { open: 'nothing', passphrase: 'passphrase', person: 'key' }[opens], endsAt, ended: !!endsAt && now >= endsAt.getTime() }
}

// ---------- open ----------
/** { text, template, endsAt }. Checks the end date first, so nobody types a passphrase for nothing. */
export async function open(bytes, { passphrase, now = Date.now() } = {}) {
    const { opens, endsAt, ended } = inspect(bytes, { now })
    if (ended) fail('EENDED', `This secret ended on ${endsAt.toISOString().slice(0, 16).replace('T', ' ')} UTC. Ask the sender for a new one.`, { endsAt })
    if (opens === 'person') fail('ENOTYET', 'This secret was made for one person\'s key. This page cannot open that type yet.')
    const phrase = tidy(passphrase)
    if (opens === 'passphrase' && !phrase) fail('EPASSPHRASE', 'This secret needs a passphrase. Ask the sender for it.')

    const n = LABEL + (opens === 'open' ? KEY : SALT), opener = bytes.slice(LABEL, n)
    const key = opens === 'open' ? await importKey(opener) : await passphraseKey(phrase, opener)
    let inside
    try {
        inside = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(n, n + IV), additionalData: bytes.slice(0, LABEL) }, key, bytes.slice(n + IV, -CHECK)))
    } catch { fail('EOPEN', opens === 'open' ? 'It did not open. It was changed on the way. Ask the sender for a new one.'
        : 'It did not open. Check each word with the sender. If the words are right, it was changed on the way. Ask for a new one.') }
    const len = inside[0]
    if (len > 32 || 1 + len > inside.length) fail('ECONTENT', 'It opened, but this page does not know this kind of content. Load the page again.')
    const read = b => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b)
    try { return { text: read(inside.subarray(1 + len)), template: read(inside.subarray(1, 1 + len)), endsAt } }
    catch { fail('ECONTENT', 'It opened, but it does not hold text that this page can show.') }
}

// ---------- the same bytes as text: for a link, a QR code or a block of text ----------
export const toText = bytes => MARK + toB64(bytes)
export const toLink = (bytes, page) => `${page}#${toText(bytes)}`

/** The bytes back, from a whole link or a block of text. Spaces and line breaks are ignored. */
export function fromText(input) {
    const s = String(input ?? ''), t = s.slice(s.indexOf('#') + 1).replace(/\s+/g, '')
    if (!t.startsWith(MARK)) fail('EMARK', 'This is not a sealed secret.')
    const body = t.slice(MARK.length)
    if (!/^[A-Za-z0-9_-]+$/.test(body) || body.length % 4 === 1) fail('EDAMAGED', DAMAGED)
    return fromB64(body)
}
