/* The QR drawing without a string of SVG. tests/browser.html compares the element with toSvg in a real page. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as qr from '../send/send-qr.js'

const LINK = 'https://send.sgit.ai/open/#abc123def456/' + 'A'.repeat(43)
/** Just enough of a document to write down what is built. It has no innerHTML, so using it would fail. */
const document = { createElementNS: (ns, name) => ({ ns, name, attributes: {}, children: [], textContent: '', setAttribute(k, v) { this.attributes[k] = v }, appendChild(e) { this.children.push(e) } }) }
const escape = s => s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
const write = (e, top = true) => { const a = Object.entries(e.attributes).map(([k, v]) => ` ${k}="${escape(v)}"`).join(''), inside = e.children.map(x => write(x, false)).join('') + escape(e.textContent)
    return `<${e.name}${top ? ` xmlns="${e.ns}"` : ''}${a}${inside ? `>${inside}</${e.name}>` : '/>'}` }

test('toElement builds exactly the drawing toSvg writes', () => {
    for (const o of [{}, { margin: 4, dark: '#000', light: '#fff', size: 300, ecc: 'L', title: 'a <b> & "c"' }]) assert.equal(write(qr.toElement(LINK, { ...o, document })), qr.toSvg(LINK, o))
})

test('drawing gives the same as numbers and a path: each dark module once, in its place', () => {
    for (const margin of [0, 2, 4]) {
        const m = qr.modules(LINK), d = qr.drawing(LINK, { margin }), dark = new Set([...d.path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map(x => `${x[2] - margin},${x[1] - margin}`))
        assert.equal(d.size, m.size + 2 * margin)
        for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) assert.equal(dark.has(`${r},${c}`), m.dark(r, c))
        assert.match(d.path, /^(M\d+ \d+h1v1h-1z)+$/)
    }
})

test('without a page it says what it needs', () => {
    assert.throws(() => qr.toElement('x'), TypeError)
})
