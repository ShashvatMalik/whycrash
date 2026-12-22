// Every program in test/same must print exactly what gcc's version prints.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { runC } from '../src/interp.js'

const dir = new URL('./same/', import.meta.url).pathname
const gcc = spawnSync('gcc', ['--version']).status === 0
const tmp = mkdtempSync(join(tmpdir(), 'whycrash-'))
for (const f of readdirSync(dir).filter(f => f.endsWith('.c')))
  test(`${f} prints the same as gcc`, { skip: !gcc && 'gcc is not installed' }, () => {
    const src = join(dir, f), bin = join(tmp, f.slice(0, -2)), inp = src.replace(/c$/, 'in')
    const input = existsSync(inp) ? readFileSync(inp, 'utf8') : ''
    execFileSync('gcc', ['-w', '-o', bin, src, '-lm'])
    const real = spawnSync(bin, { input, encoding: 'latin1' })
    const mine = runC(readFileSync(src, 'utf8'), input)
    assert.equal(mine.error ? `${mine.error.line}: ${mine.error.title}. ${mine.error.why}` : null, null)
    assert.equal(mine.stdout, real.stdout)
    assert.equal(mine.exit, real.status)
  })
