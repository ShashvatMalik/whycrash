// Each program in test/mistakes has one mistake, marked with "// here: kind". The tool must stop at that line for that
// reason. gcc's own checker (AddressSanitizer) has to agree that something goes wrong on the same line.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { runC } from '../src/interp.js'

const dir = new URL('./mistakes/', import.meta.url).pathname
const gcc = spawnSync('gcc', ['--version']).status === 0
const tmp = mkdtempSync(join(tmpdir(), 'whycrash-'))
for (const f of readdirSync(dir).filter(f => f.endsWith('.c'))) {
  const src = readFileSync(join(dir, f), 'utf8'), inp = join(dir, f.replace(/c$/, 'in'))
  const input = existsSync(inp) ? readFileSync(inp, 'utf8') : ''
  const line = src.split('\n').findIndex(l => l.includes('// here:')) + 1
  const kind = /\/\/ here: (\S+)/.exec(src)[1]
  test(`${f} is explained`, () => {
    const { error } = runC(src, input)
    assert.deepEqual([error?.kind, error?.line], [kind, line], error?.title)
  })
  test(`${f} really goes wrong on line ${line}`, { skip: !gcc && 'gcc is not installed' }, () => {
    const bin = join(tmp, f.slice(0, -2))
    const built = spawnSync('gcc', ['-w', '-g', '-O0', '-fsanitize=address,undefined', '-fno-sanitize-recover', '-o', bin, join(dir, f)], { encoding: 'utf8' })
    assert.equal(built.status, 0, built.stderr)
    const real = spawnSync(bin, { input, encoding: 'utf8', env: { ...process.env, UBSAN_OPTIONS: 'print_stacktrace=1', ASAN_OPTIONS: 'detect_stack_use_after_return=1:detect_leaks=0' } })
    assert.notEqual(real.status, 0)
    const where = [...real.stderr.matchAll(new RegExp(`${f.replace('.', '\\.')}:(\\d+)`, 'g'))].map(m => Number(m[1]))
    assert.ok(where.includes(line), `gcc points at ${where.join(', ') || 'nothing'}\n${real.stderr.slice(0, 600)}`)
  })
}
