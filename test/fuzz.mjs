// Random arithmetic, compared with gcc. Run it with: node test/fuzz.mjs [rounds] [seed]
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { runC } from '../src/interp.js'

let seed = Number(process.argv[3] ?? Date.now() % 1e6)
const first = seed
const rnd = n => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n
const pick = a => a[rnd(a.length)]
const VARS = { c: 'char', s: 'short', i: 'int', u: 'unsigned int', l: 'long', f: 'float', d: 'double', uc: 'unsigned char' }
const WHOLE = ['c', 's', 'i', 'u', 'l', 'uc']
const whole = n => {
  if (n <= 0) return rnd(3) ? pick(WHOLE) : String(rnd(20))
  const a = whole(n - 1 - rnd(2)), b = whole(n - 1 - rnd(2))
  return pick([
    () => `(${a} ${pick(['+', '-', '&', '|', '^', '<', '>', '<=', '>=', '==', '!=', '&&', '||'])} ${b})`,
    () => `(${a} * ${1 + rnd(9)})`,
    () => `(${a} ${pick(['/', '%'])} ${1 + rnd(9)})`,
    () => `(${a} >> ${rnd(5)})`,
    () => `(${pick(['-', '~', '!', '+'])}${a})`,
    () => `(${a} ? ${b} : ${whole(0)})`,
    () => `(${pick(['char', 'short', 'int', 'unsigned int', 'long', 'unsigned char'])})${a}`,
  ])()
}
const real = n => (n <= 0 ? pick(['f', 'd', '0.5', '2.25f', ...WHOLE]) : pick([() => `(${real(n - 1)} ${pick(['+', '-', '*'])} ${real(n - 1)})`, () => `(${real(n - 1)} / ${1 + rnd(9)})`, () => `(${pick(['float', 'double'])})${real(n - 1)}`])())
const rounds = Number(process.argv[2] ?? 5), tmp = mkdtempSync(join(tmpdir(), 'whycrash-'))
let bad = 0, count = 0
for (let r = 0; r < rounds; r++) {
  const lines = ['#include <stdio.h>', 'int main() {']
  for (const [v, t] of Object.entries(VARS)) lines.push(`    ${t} ${v} = ${/float|double/.test(t) ? (rnd(4000) - 2000) / 16 : rnd(2) && !t.startsWith('u') ? -rnd(120) : rnd(120)};`)
  const from = lines.length
  for (let k = 0; k < 200; k++) {
    if (rnd(4)) lines.push(`    l = ${whole(3)}; printf("%ld ", l); ${pick(['c', 's', 'i', 'u', 'uc'])} ${pick(['=', '+=', '-=', '^=', '|='])} (l % 1000); printf("%d %d %d %u %d\\n", c, s, i, u, uc); i %= 1000; l %= 1000;`)
    else lines.push(`    d = ${real(3)}; printf("%f %g %.3e %.0f\\n", d, d, d, d); f = d; printf("%.9g %d\\n", f, d > f); d = d > 1e6 || d < -1e6 ? 1.5 : d; f = d;`)
  }
  lines.push('}')
  const src = lines.join('\n'), c = join(tmp, 'x.c')
  writeFileSync(c, src)
  execFileSync('gcc', ['-w', '-fwrapv', '-o', join(tmp, 'x'), c])
  const a = execFileSync(join(tmp, 'x'), { encoding: 'utf8' }).split('\n'), mine = runC(src), b = mine.stdout.split('\n')
  if (mine.error) { bad++; console.log(`stopped: ${mine.error.title}: ${mine.error.why}\n${lines[mine.error.line - 1]}`); continue }
  count += a.length
  // gcc works out some constants itself and gets -0.0 where the rules of C give 0.0, so the sign of zero is ignored.
  const plain = x => x?.replace(/-(?=0(?:\.0+)?(?:e\+00)?(?: |$))/g, '')
  const at = a.findIndex((x, k) => plain(x) !== plain(b[k]))
  if (at >= 0) {
    bad++
    let seen = 0, l = from
    while (l < lines.length && (seen += (lines[l].match(/\\n/g) ?? []).length) <= at) l++
    console.log(`different:\n  ${lines[l]}\n  gcc  ${a[at]}\n  here ${b[at]}`)
  }
}
console.log(`${count} lines compared, ${bad} of ${rounds} programs differ (seed ${first})`)
process.exit(bad ? 1 : 0)
