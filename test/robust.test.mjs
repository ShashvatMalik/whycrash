import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { runC } from '../src/interp.js'
import { treeRoots } from '../draw.js'

const warned = src => runC(src).warnings.map(w => w.kind)
const main = body => `int main() { ${body} return 0; }`

test('mistakes that do not crash get a warning', () => {
  assert.deepEqual(warned(main('int n = 4; if (n = 5) printf("x");')), ['assign-in-condition'])
  assert.deepEqual(warned(main('int i; for (i = 0; i < 3; i++); { printf("x"); }')), ['empty-body'])
  assert.deepEqual(warned(main('int a = 7, b = 2; float f = a / b;')), ['int-division'])
  assert.deepEqual(warned(main('int i = 1; printf("%d %d", i, i++);')), ['order'])
  assert.deepEqual(warned(main('int *p = malloc(8);')), ['leak'])
})
test('correct code gets no warning', () => {
  assert.deepEqual(warned(main('int i = 1, a[3] = {0}; a[i] = i + 1; i = i + 1; i += 2; int j = i++; printf("%d %d", a[1], j);')), [])
  assert.deepEqual(warned(main('int c; while ((c = getchar()) != EOF) putchar(c);')), [])
})
test('a program that waits for input says so', () => {
  assert.equal(runC(main('int n; scanf("%d", &n);')).error.kind, 'input')
})
test('every step can be drawn: the steps are complete and in order', () => {
  const { trace } = runC(readFileSync(new URL('./same/tree.c', import.meta.url), 'utf8'))
  assert.ok(trace.length > 100)
  for (const s of trace) for (const f of s.frames) for (const id of f.vars) assert.ok(s.views.some(v => v.id === id))
  const heap = trace.at(-1).views.filter(v => v.kind === 'heap')
  assert.deepEqual(treeRoots(heap).map(([, kids]) => kids.length), [2])
})
test('broken code is explained and never breaks the tool', () => {
  let seed = 11
  const rnd = n => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n
  for (const dir of ['same', 'mistakes']) {
    const at = new URL(`./${dir}/`, import.meta.url)
    for (const f of readdirSync(at).filter(f => f.endsWith('.c'))) {
      const parts = readFileSync(new URL(f, at), 'utf8').match(/#.*|"(?:\\.|[^"\\])*"|\/\/.*|\w+|\s+|[^\w\s]/g)
      for (let k = 0; k < 60; k++) {
        const p = [...parts], i = rnd(p.length)
        const how = rnd(3)
        if (how === 0) p.splice(i, 1)
        else if (how === 1) p[i] = p[rnd(p.length)]
        else [p[i], p[(i + 1) % p.length]] = [p[(i + 1) % p.length], p[i]]
        const src = p.join('')
        try {
          const r = runC(src, '1 2 3\n')
          if (r.error) assert.ok(r.error.title && r.error.why && r.error.fix && r.error.line >= 1, r.error.kind)
        } catch (e) {
          assert.fail(`${f}: ${e.stack?.split('\n').slice(0, 4).join('\n')}\n${src.slice(0, 1500)}`)
        }
      }
    }
  }
})
