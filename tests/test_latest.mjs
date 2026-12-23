/* test_latest.mjs: /latest/ hands on the newest release, whole, and the manifest there names it.   node tests/test_latest.mjs */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

const ROOT = path.resolve(import.meta.dirname, '..'), out = path.join(mkdtempSync(path.join(tmpdir(), 'latest-')), 'site')
try {
    execFileSync('python3', ['tools/release.py', 'site', '--out', out], { cwd: ROOT })
    const { release } = JSON.parse(readFileSync(path.join(ROOT, 'tools/version.json'), 'utf8')), manifest = JSON.parse(readFileSync(path.join(out, 'latest/manifest.json'), 'utf8'))
    assert.equal(manifest.release, release); assert.equal(manifest.base, `/${release}/`); assert.deepEqual(manifest.entries, JSON.parse(readFileSync(path.join(out, release, 'manifest.json'), 'utf8')).entries)
    const mine = readdirSync(path.join(out, 'latest/send')).sort(); assert.deepEqual(mine, readdirSync(path.join(out, release, 'send')).filter(f => f.endsWith('.js') && /^export\b/m.test(readFileSync(path.join(out, release, 'send', f), 'utf8'))).sort())
    for (const f of mine) {
        const text = readFileSync(path.join(out, 'latest/send', f), 'utf8'); assert.equal(text.trim().split('\n').length, 2, f)
        const a = await import(path.join(out, 'latest/send', f)), b = await import(path.join(out, release, 'send', f)); assert.deepEqual(Object.keys(a), Object.keys(b), f); for (const k of Object.keys(b)) assert.equal(a[k], b[k], `${f} ${k}: the very same thing, not a second copy`)
    }
    const send = await import(path.join(out, 'latest/send/send-api.js')); assert.equal(send.VERSION, release)
    const { payload, keyString } = await send.lockFile({ bytes: new TextEncoder().encode('tulips at nine'), filename: 'note.txt' }), back = await send.openFile(payload, keyString); assert.equal(back.filename, 'note.txt'); assert.equal(new TextDecoder().decode(back.bytes), 'tulips at nine')
    console.log(`latest: PASSED (${mine.length} modules lead to ${release})`)
} finally { rmSync(path.dirname(out), { recursive: true, force: true }) }
