// The part of the C standard library that first-year programs use.
import { T, ptrTo, typeName } from './parser.js'
import { charText, text } from './interp.js'

const CHARS = ptrTo(T.char)
const VOIDS = ptrTo(T.void)
const int = n => ({ t: T.int, v: BigInt(n) })
const dbl = n => ({ t: T.double, v: n })
const num = v => ({ t: T.int, v })
const F = {}
const add = (name, type, run) => (F[name] = { type, run })

const args = (m, e, n) => {
  if (e.args.length !== n) m.fail('type', `${e.name} needs ${n} value${n === 1 ? '' : 's'}, not ${e.args.length}`, `The line is ${text(e)}.`, 'Check the brackets and commas.')
  const vs = e.args.map(a => m.eval(a))
  m.line = e.line
  return vs
}
const asInt = (m, v) => Number(m.convert(v, T.long).v)
const asPtr = (m, v, e, k) => {
  if (v.t.k !== 'ptr') m.fail('type', `${e.name} needs text here, not ${typeName(v.t)}`, `${text(e.args[k])} is ${m.show(v)}.`, v.t.size === 1 ? 'A single character is not text. Use double quotes, or an array of char.' : 'Pass a char array or text in double quotes.')
  return v
}
const byteAt = (p, i, src) => ({ o: p.v?.o ?? null, off: (p.v?.off ?? 0) + i, t: T.char, e: src, nul: p.v == null ? { name: src ? text(src) : null, line: p.line } : null })
/** The bytes of a C text up to its '\0'. */
function cString(m, v, src, limit = Infinity) {
  const out = []
  for (let i = 0; i < limit; i++) {
    const l = byteAt(v, i, src)
    if (l.o?.live && l.off >= l.o.size) {
      m.point(l.o, l.o.size, 1)
      m.fail('no-terminator', `${text(src)} has no end`, `Text in C ends with a hidden '\\0' character. ${m.nameOf(l.o)} has none in its ${l.o.size} characters, so ${m.current ?? 'the function'} runs on past the end.`, "Leave room for the '\\0': 5 letters need char s[6].")
    }
    const c = m.read(l).v
    if (c === 0n) break
    out.push(Number(c) & 255)
  }
  return out
}
/** Writes text and its '\0', and says how much room was missing if it does not fit. */
function putString(m, dst, src, bytes, start = 0, what) {
  const o = dst.v?.o
  const need = start + bytes.length + 1
  if (o?.live && dst.v.off + need > o.size && o.kind !== 'string') {
    m.point(o, o.size, need + dst.v.off - o.size)
    m.fail('bounds', `The text does not fit in ${m.nameOf(o)}`, `${what} needs ${need} characters: ${need - 1} for the text and 1 for the '\\0' at the end. ${m.nameOf(o)} has room for ${o.size - dst.v.off}.`, 'Make it bigger.')
  }
  ;[...bytes, 0].forEach((b, i) => m.write(byteAt(dst, start + i, src), { v: BigInt.asIntN(8, BigInt(b)) }))
}
const named = (name, type, run) => add(name, type, (m, e) => ((m.current = name), run(m, e)))

// ---------- printf ----------
const INT_CONV = { d: 1, i: 1, u: 1, x: 1, X: 1, o: 1, c: 1 }
function format(m, e, first) {
  const fmtV = asPtr(m, m.eval(e.args[first]), e, first)
  const fmt = String.fromCharCode(...cString(m, fmtV, e.args[first]))
  const vals = e.args.slice(first + 1).map(a => m.eval(a))
  m.line = e.line
  let k = 0
  const out = []
  const push = s => { for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 255) }
  const re = /%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+)?)?(hh|h|ll|l|z|L)?([a-zA-Z%])/g
  let at = 0
  for (let x; (x = re.exec(fmt)); at = re.lastIndex) {
    push(fmt.slice(at, x.index))
    let [spec, flags, width, prec, size = '', conv] = x
    if (conv === '%') { push('%'); continue }
    const next = () => {
      if (k >= vals.length) m.fail('printf', `${e.name} has more % codes than values`, `${text(e.args[first])} asks for more than the ${vals.length} value${vals.length === 1 ? '' : 's'} after it. The missing one prints as garbage.`, 'Add a value for every %, or remove the extra %.')
      return vals[k++]
    }
    if (width === '*') width = String(asInt(m, next()))
    const hasPrec = /\.(\*|\d*)/.test(spec)
    if (prec === '*') prec = String(asInt(m, next()))
    prec = hasPrec ? Number(prec ?? 0) : null
    const v = next(), src = e.args[first + k]
    const wrong = want => {
      const right = v.t.k === 'float' ? '%f' : v.t.k === 'ptr' ? (v.t.to.size === 1 ? '%s' : '%p') : v.t.size === 8 ? (v.t.signed ? '%ld' : '%lu') : '%d'
      m.warn('printf', `${spec} does not match ${text(src)}`, `${spec} prints ${want}, but ${text(src)} is ${typeName(v.t)}. The output is garbage.`, `Use ${right}.`)
      return '?'
    }
    let s
    if (conv in INT_CONV) {
      if (v.t.k !== 'int') s = wrong(conv === 'c' ? 'one character' : 'a whole number')
      else {
        const wide = size === 'l' || size === 'll' || size === 'z'
        if (conv !== 'c' && wide !== (v.t.size === 8)) m.warn('printf', `${spec} does not match ${text(src)}`, `${text(src)} is ${typeName(v.t)}, and ${spec} expects ${wide ? 'a long' : 'an int'}. Big values come out wrong.`, `Use ${v.t.size === 8 ? (v.t.signed ? (v.t.name === 'long long' ? '%lld' : '%ld') : '%lu') : '%d'}.`)
        if (conv === 'c') s = String.fromCharCode(Number(v.v) & 255)
        else {
          const bits = wide ? 64 : size === 'h' ? 16 : size === 'hh' ? 8 : 32
          const signed = conv === 'd' || conv === 'i'
          const n = signed ? BigInt.asIntN(bits, v.v) : BigInt.asUintN(bits, v.v)
          let digits = (n < 0n ? -n : n).toString({ x: 16, X: 16, o: 8 }[conv] ?? 10)
          if (conv === 'X') digits = digits.toUpperCase()
          if (prec != null) digits = prec === 0 && n === 0n ? '' : digits.padStart(prec, '0')
          if (flags.includes('#') && n) digits = { x: '0x', X: '0X', o: '0' }[conv] + digits
          s = (n < 0n ? '-' : signed && flags.includes('+') ? '+' : signed && flags.includes(' ') ? ' ' : '') + digits
        }
      }
    } else if ('fFeEgG'.includes(conv)) {
      if (v.t.k !== 'float') s = wrong('a decimal number')
      else {
        const a = Math.abs(v.v), neg = v.v < 0 || Object.is(v.v, -0)
        if (!Number.isFinite(v.v)) s = Number.isNaN(v.v) ? 'nan' : 'inf'
        else if (/f/i.test(conv)) s = fixed(a, prec ?? 6)
        else if (/e/i.test(conv)) s = scientific(a, prec ?? 6)
        else {
          const p = prec === 0 ? 1 : prec ?? 6
          const x10 = a === 0 ? 0 : Number(scientific(a, p - 1).split('e')[1])
          s = x10 < -4 || x10 >= p ? scientific(a, p - 1) : fixed(a, p - 1 - x10)
          if (!flags.includes('#') && s.includes('.')) s = s.replace(/(\.\d*?)0+(?=e|$)/, '$1').replace(/\.(?=e|$)/, '')
        }
        if (conv < 'a') s = s.toUpperCase()
        s = (neg && !Number.isNaN(v.v) ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '') + s
      }
    } else if (conv === 's') {
      if (v.t.k !== 'ptr') {
        if (v.t.k === 'int') m.fail('printf', `%s needs text, not ${typeName(v.t)}`, `${text(src)} is ${m.show(v)}. %s treats that number as the address of some text and crashes.`, v.t.size === 1 ? 'Use %c for one character.' : 'Use %d for a whole number.')
        s = wrong('text')
      } else s = String.fromCharCode(...cString(m, v, src, prec ?? Infinity))
    } else if (conv === 'p') s = v.t.k === 'ptr' ? (v.v == null ? '(nil)' : '0x' + (v.v.o ? v.v.o.addr + v.v.off : v.v.off).toString(16)) : wrong('an address')
    else m.fail('printf', `${spec} is not a printf code`, 'printf does not know this letter.', 'Common ones are %d, %f, %c and %s.')
    if (width) {
      const zero = flags.includes('0') && !flags.includes('-') && conv !== 's' && conv !== 'c' && !(prec != null && conv in INT_CONV) && Number.isFinite(Number(v.v ?? 0))
      const sign = zero && /^[-+ ]/.test(s) ? s[0] : ''
      s = Number(width) < 0 || flags.includes('-') ? s.padEnd(Math.abs(width)) : zero ? sign + s.slice(sign.length).padStart(width - sign.length, '0') : s.padStart(width)
    }
    push(s)
  }
  push(fmt.slice(at))
  if (k < vals.length) m.warn('printf', `${e.name} has more values than % codes`, `${text(e.args[first + 1 + k])} is never printed, because ${text(e.args[first])} has no % for it.`, 'Add a % code for it.')
  return out
}
/** Exact decimal digits of a double, rounded half to even on its true binary value, as glibc does. */
function fixed(a, digits) {
  if (a === 0) return digits ? '0.' + '0'.repeat(digits) : '0'
  let e = 0
  while (a !== Math.floor(a)) [a, e] = [a * 2, e + 1]
  let n = BigInt(a) * 10n ** BigInt(digits)
  const d = 1n << BigInt(e)
  let q = n / d
  const r = (n % d) * 2n
  if (r > d || (r === d && q & 1n)) q++
  const s = q.toString().padStart(digits + 1, '0')
  return digits ? `${s.slice(0, -digits)}.${s.slice(-digits)}` : s
}
/** 1.234e+05 with exact digits, rounded the same way as fixed(). */
function scientific(a, p) {
  if (a === 0) return `${fixed(0, p)}e+00`
  let e = 0, n = a
  while (n !== Math.floor(n)) [n, e] = [n * 2, e + 1]
  const num = BigInt(n), den = 1n << BigInt(e)
  let x = Math.floor(Math.log10(a)) + 1
  for (;; x--) {
    const shift = p - x
    const top = shift >= 0 ? num * 10n ** BigInt(shift) : num, low = shift >= 0 ? den : den * 10n ** BigInt(-shift)
    let q = top / low
    if (q < 10n ** BigInt(p)) continue
    const r = (top % low) * 2n
    if (r > low || (r === low && q & 1n)) q++
    let s = q.toString()
    if (s.length > p + 1) [s, x] = [s.slice(0, -1), x + 1]
    return `${s[0]}${p ? `.${s.slice(1)}` : ''}e${x < 0 ? '-' : '+'}${String(Math.abs(x)).padStart(2, '0')}`
  }
}
const print = (m, bytes) => {
  for (const b of bytes) m.out.push(b)
  if (m.out.length > 100_000) m.fail('infinite', 'The program prints without end', 'It has printed more than 100,000 characters.', 'Check the condition of the loop around this line.')
  if (bytes.length) m.note(`prints ${JSON.stringify(String.fromCharCode(...bytes.slice(0, 40)))}${bytes.length > 40 ? '...' : ''}`)
  return int(bytes.length)
}
named('printf', T.int, (m, e) => {
  if (!e.args.length) m.fail('type', 'printf needs something to print', 'The brackets are empty.', 'For example: printf("Hello\\n");')
  return print(m, format(m, e, 0))
})
named('fprintf', T.int, (m, e) => {
  const err = e.args[0]?.name === 'stderr'
  const b = format(m, e, 1)
  return err ? int(b.length) : print(m, b)
})
const intoBuffer = (m, e, first, max) => {
  const dst = asPtr(m, m.eval(e.args[0]), e, 0)
  const b = format(m, e, first)
  putString(m, dst, e.args[0], max == null ? b : b.slice(0, Math.max(0, max - 1)), 0, 'This text')
  return int(b.length)
}
named('sprintf', T.int, (m, e) => intoBuffer(m, e, 1))
named('snprintf', T.int, (m, e) => intoBuffer(m, e, 2, asInt(m, m.eval(e.args[1]))))
named('puts', T.int, (m, e) => {
  const [s] = args(m, e, 1)
  return print(m, [...cString(m, asPtr(m, s, e, 0), e.args[0]), 10])
})
named('putchar', T.int, (m, e) => {
  const [c] = args(m, e, 1)
  print(m, [asInt(m, c) & 255])
  return m.convert(c, T.int)
})

// ---------- Input ----------
const more = m => m.inputPos < m.input.length
const waiting = m => m.fail('input', 'The program is waiting for input', 'It wants to read something, and there is nothing left in the Input box.', 'Type what a user would type in the Input box, then run again.')
const skipSpace = m => { while (more(m) && /\s/.test(m.input[m.inputPos])) m.inputPos++ }
named('scanf', T.int, (m, e) => {
  if (!e.args.length) m.fail('type', 'scanf needs a format', 'The brackets are empty.', 'For example: scanf("%d", &n);')
  const fmt = String.fromCharCode(...cString(m, m.eval(e.args[0]), e.args[0]))
  // The most common mistake of all: a forgotten &. Caught before the value itself is looked at.
  for (const a of e.args.slice(1)) {
    const t = m.typeOf(a)
    if (t.k === 'int' || t.k === 'float') m.fail('scanf-address', `scanf needs &${text(a)}, not ${text(a)}`, `scanf has to know where to store what the user types. ${text(a)} is only a value. &${text(a)} is its place in memory.`, `Write scanf(${text(e.args[0])}, &${text(a)});`)
  }
  let k = 1, done = 0
  for (let i = 0; i < fmt.length; i++) {
    const c = fmt[i]
    if (/\s/.test(c)) { skipSpace(m); continue }
    if (c !== '%') {
      if (m.input[m.inputPos] !== c) return int(done)
      m.inputPos++
      continue
    }
    const x = /^%(\*)?(\d+)?(hh|h|ll|l|L)?(\[\^?\]?[^\]]*\]|[a-zA-Z%])/.exec(fmt.slice(i))
    if (!x) m.fail('scanf', 'scanf does not understand this format', `${text(e.args[0])} has a % without a known letter after it.`, 'Common ones are %d, %f, %lf, %c and %s.')
    i += x[0].length - 1
    const [, skip, width = Infinity, size = '', conv] = x
    if (conv !== 'c' && conv[0] !== '[') skipSpace(m)
    if (!more(m)) {
      if (m.input === '' || done === 0 && !m.sawEnd) { if (m.input === '') waiting(m); m.sawEnd = true; return int(-1) }
      return int(done || -1)
    }
    const rest = m.input.slice(m.inputPos)
    const set = conv[0] === '[' ? new RegExp(`^${conv.replace(/\\/g, '\\\\')}+`) : null
    const got = (conv === 'c' ? rest[0] : /[di]/.test(conv) ? /^[-+]?\d+/.exec(rest)?.[0] : conv === 'u' ? /^\d+/.exec(rest)?.[0] : conv === 'x' ? /^(?:0x)?[0-9a-f]+/i.exec(rest)?.[0] : /[feg]/.test(conv) ? /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i.exec(rest)?.[0] : (set ?? /^\S+/).exec(rest)?.[0])?.slice(0, width)
    if (!got) return int(done)
    m.inputPos += got.length
    if (skip) continue
    if (k >= e.args.length) m.fail('scanf', 'scanf has more % codes than places to store them', `${text(e.args[0])} reads more values than you gave it variables.`, 'Add &variable for every %.')
    const src = e.args[k++]
    const p = m.eval(src)
    m.line = e.line
    const where = `scanf stores ${got.length > 20 ? 'the input' : JSON.stringify(got)}`
    if (conv === 's' || set) {
      if (p.t.to?.size !== 1) m.fail('scanf', '%s needs a char array', `${text(src)} is ${typeName(p.t)}.`, 'Use an array such as char name[50];')
      putString(m, p, src, [...new TextEncoder().encode(got)], 0, `The input ${JSON.stringify(got.slice(0, 20))}`)
    } else {
      const want = conv === 'c' ? T.char : /[feg]/.test(conv) ? (size === 'l' ? T.double : T.float) : size[0] === 'l' ? T.long : size === 'h' ? T.short : T.int
      if (p.t.to && (p.t.to.k !== want.k || p.t.to.size !== want.size) && p.t.to.k !== 'void') {
        const right = p.t.to.k === 'float' ? (p.t.to.size === 8 ? '%lf' : '%f') : { 1: ' %c', 2: '%hd', 4: '%d', 8: '%ld' }[p.t.to.size] ?? '%d'
        m.fail('scanf', `${x[0]} does not match ${text(src)}`, `${x[0]} stores ${typeName(want)}, which takes ${want.size} byte${want.size === 1 ? '' : 's'}. ${text(src)} leads to ${typeName(p.t.to)}, which takes ${p.t.to.size}. The value ends up wrong.`, `Use ${right}.`)
      }
      const val = conv === 'c' ? { t: T.char, v: BigInt.asIntN(8, BigInt(got.charCodeAt(0))) } : want.k === 'float' ? { t: want, v: want.size === 4 ? Math.fround(parseFloat(got)) : parseFloat(got) } : { t: want, v: BigInt.asIntN(8 * want.size, conv === 'x' ? BigInt(`0x${got.replace(/^0x/i, '')}`) : BigInt(got.replace('+', ''))) }
      m.write({ o: p.v?.o ?? null, off: p.v?.off ?? 0, t: p.t.to?.k === 'void' ? want : p.t.to, e: { k: 'unary', op: '*', a: src }, nul: p.v == null ? { name: text(src), line: p.line } : null }, val)
      if (conv === 'c' && got === '\n') m.warn('scanf-newline', 'scanf read the Enter key as a character', `%c takes the very next character, and that was the Enter left over from the previous input.`, 'Put a space before it: scanf(" %c", ...).')
    }
    m.note(where)
    done++
  }
  return int(done)
})
named('getchar', T.int, m => {
  if (!more(m)) { if (m.input === '') waiting(m); return int(-1) }
  return int(m.input.charCodeAt(m.inputPos++) & 255)
})
named('fgets', CHARS, (m, e) => {
  const p = asPtr(m, m.eval(e.args[0]), e, 0), n = asInt(m, m.eval(e.args[1]))
  m.line = e.line
  if (!more(m)) { if (m.input === '') waiting(m); return { t: CHARS, v: null } }
  let s = ''
  while (more(m) && s.length < n - 1 && !s.endsWith('\n')) s += m.input[m.inputPos++]
  putString(m, p, e.args[0], [...s].map(c => c.charCodeAt(0) & 255), 0, `Reading up to ${n - 1} characters`)
  return p
})
named('gets', CHARS, m => m.fail('gets', 'gets is not safe', 'gets has no idea how big your array is, so a long line overwrites other memory. It was removed from C in 2011.', 'Use fgets(s, sizeof(s), stdin).'))
named('fflush', T.int, (m, e) => (m.typeOf(e.args[0]), int(0)))

// ---------- Text ----------
named('strlen', T.ulong, (m, e) => {
  const [s] = args(m, e, 1)
  return { t: T.ulong, v: BigInt(cString(m, asPtr(m, s, e, 0), e.args[0]).length) }
})
named('strcpy', CHARS, (m, e) => {
  const [d, s] = args(m, e, 2)
  const b = cString(m, asPtr(m, s, e, 1), e.args[1])
  putString(m, asPtr(m, d, e, 0), e.args[0], b, 0, JSON.stringify(String.fromCharCode(...b.slice(0, 30))))
  m.note(`copies ${JSON.stringify(String.fromCharCode(...b.slice(0, 30)))} into ${text(e.args[0])}`)
  return d
})
named('strncpy', CHARS, (m, e) => {
  const [d, s, n] = args(m, e, 3)
  const b = cString(m, asPtr(m, s, e, 1), e.args[1], asInt(m, n))
  for (let i = 0; i < asInt(m, n); i++) m.write(byteAt(d, i, e.args[0]), { v: BigInt.asIntN(8, BigInt(b[i] ?? 0)) })
  return d
})
named('strcat', CHARS, (m, e) => {
  const [d, s] = args(m, e, 2)
  const a = cString(m, asPtr(m, d, e, 0), e.args[0]), b = cString(m, asPtr(m, s, e, 1), e.args[1])
  putString(m, d, e.args[0], b, a.length, 'The joined text')
  return d
})
const compare = (a, b) => {
  for (let i = 0; i <= Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0) ? -1 : 1
  return 0
}
named('strcmp', T.int, (m, e) => {
  const [a, b] = args(m, e, 2)
  return int(compare(cString(m, asPtr(m, a, e, 0), e.args[0]), cString(m, asPtr(m, b, e, 1), e.args[1])))
})
named('strncmp', T.int, (m, e) => {
  const [a, b, n] = args(m, e, 3)
  return int(compare(cString(m, asPtr(m, a, e, 0), e.args[0], asInt(m, n)), cString(m, asPtr(m, b, e, 1), e.args[1], asInt(m, n))))
})
const found = (p, i) => ({ t: CHARS, v: i < 0 ? null : { o: p.v.o, off: p.v.off + i } })
named('strchr', CHARS, (m, e) => {
  const [s, c] = args(m, e, 2)
  return found(s, [...cString(m, asPtr(m, s, e, 0), e.args[0]), 0].indexOf(asInt(m, c) & 255))
})
named('strstr', CHARS, (m, e) => {
  const [a, b] = args(m, e, 2)
  const s = v => String.fromCharCode(...v)
  return found(a, s(cString(m, asPtr(m, a, e, 0), e.args[0])).indexOf(s(cString(m, asPtr(m, b, e, 1), e.args[1]))))
})
named('memset', VOIDS, (m, e) => {
  const [p, c, n] = args(m, e, 3)
  if (p.v?.o) p.v.o.view = null
  for (let i = 0; i < asInt(m, n); i++) m.write({ ...byteAt(p, i, e.args[0]), t: T.uchar }, { v: BigInt(asInt(m, c) & 255) })
  return p
})
const copyBytes = (m, e) => {
  const [d, s, n] = args(m, e, 3)
  const len = asInt(m, n), from = asPtr(m, s, e, 1), to = asPtr(m, d, e, 0)
  if (len <= 0) return d
  // Look at the last byte of both sides first, so a copy that is too long is reported before anything changes.
  m.check(byteAt(from, len - 1, e.args[1]), 'read')
  m.check(byteAt(to, len - 1, e.args[0]), 'change')
  const cells = [...from.v.o.cells].filter(([k, c]) => k >= from.v.off && k + c.t.size <= from.v.off + len)
  for (const [k, c] of cells) m.write({ o: to.v.o, off: to.v.off + k - from.v.off, t: c.t, e: e.args[0] }, { v: c.v })
  m.note(`copies ${len} bytes`)
  return d
}
named('memcpy', VOIDS, copyBytes)
named('memmove', VOIDS, copyBytes)
named('atoi', T.int, (m, e) => {
  const [s] = args(m, e, 1)
  return m.convert({ t: T.long, v: BigInt(/^\s*([-+]?\d+)/.exec(String.fromCharCode(...cString(m, asPtr(m, s, e, 0), e.args[0])))?.[1].replace('+', '') ?? 0) }, T.int)
})
named('atof', T.double, (m, e) => {
  const [s] = args(m, e, 1)
  return dbl(parseFloat(String.fromCharCode(...cString(m, asPtr(m, s, e, 0), e.args[0]))) || 0)
})
for (const [name, re] of Object.entries({ isdigit: /\d/, isalpha: /[a-z]/i, isalnum: /[a-z\d]/i, isupper: /[A-Z]/, islower: /[a-z]/, isspace: /[ \t\n\r\f\v]/, ispunct: /[!-/:-@[-`{-~]/ }))
  named(name, T.int, (m, e) => int(re.test(String.fromCharCode(asInt(m, args(m, e, 1)[0]) & 255)) ? 1 : 0))
named('toupper', T.int, (m, e) => { const c = asInt(m, args(m, e, 1)[0]); return int(c >= 97 && c <= 122 ? c - 32 : c) })
named('tolower', T.int, (m, e) => { const c = asInt(m, args(m, e, 1)[0]); return int(c >= 65 && c <= 90 ? c + 32 : c) })

// ---------- Memory ----------
const reserve = (m, e, size, zero) => {
  if (size < 0 || size > 1e9) m.fail('type', `${e.name} was asked for ${size} bytes`, 'That is far too much, and often means the size went below zero.', 'Check the number you pass.')
  if (size === 0) m.warn('malloc-size', `${e.name} was asked for 0 bytes`, 'There is no room for anything in it.', 'Check the number you pass.')
  m.note(`reserves ${size} bytes on the heap`)
  return { t: VOIDS, v: { o: m.alloc('heap', e.name, null, size, zero), off: 0 } }
}
named('malloc', VOIDS, (m, e) => reserve(m, e, asInt(m, args(m, e, 1)[0]), false))
named('calloc', VOIDS, (m, e) => { const [n, s] = args(m, e, 2); return reserve(m, e, asInt(m, n) * asInt(m, s), true) })
const owned = (m, p, e) => {
  const o = p.v?.o
  const src = text(e.args[0])
  if (!o) m.fail('bad-free', `${src} did not come from malloc`, `${e.name} only works on memory from malloc, calloc or realloc.`, 'Remove this line.')
  m.point(o, p.v.off, 1)
  if (o.kind !== 'heap') m.fail('bad-free', `${o.name} can't be freed`, `${src} points to ${m.place(p.v)}, which did not come from malloc. C cleans up normal variables by itself.`, 'Remove this free.')
  if (!o.live) m.fail('double-free', 'This memory is freed twice', `${src} points to ${m.nameOf(o)}, and line ${o.deadLine} already freed it.`, `Free each block once. Setting ${src} = NULL after the first free makes a second one harmless.`)
  if (p.v.off) m.fail('bad-free', `${src} no longer points to the start`, `free needs the exact address that malloc gave, and ${src} has moved ${p.v.off} bytes since then.`, 'Keep the first address in another pointer and free that one.')
  m.at = null
  return o
}
named('free', T.void, (m, e) => {
  const [p] = args(m, e, 1)
  if (p.t.k !== 'ptr') m.fail('bad-free', `${text(e.args[0])} is not a pointer`, 'free needs the address that malloc gave.', 'Pass the pointer itself, without a *.')
  if (p.v == null) return
  const o = owned(m, p, e)
  m.kill(o, 'free')
  m.note(`gives back ${o.size} bytes`)
})
named('realloc', VOIDS, (m, e) => {
  const [p, n] = args(m, e, 2)
  const r = reserve(m, e, asInt(m, n), false)
  if (p.v == null) return r
  const o = owned(m, p, e), q = r.v.o
  for (const [k, c] of o.cells) if (k + c.t.size <= q.size) q.cells.set(k, c)
  if (o.type?.k === 'array') q.type = { ...o.type, len: Math.floor(q.size / o.type.of.size), size: q.size }
  m.kill(o, 'free')
  return r
})

// ---------- Maths and the rest ----------
for (const [name, fn] of Object.entries({ sqrt: Math.sqrt, fabs: Math.abs, floor: Math.floor, ceil: Math.ceil, sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan, asin: Math.asin, acos: Math.acos, exp: Math.exp, log: Math.log, log10: Math.log10, log2: Math.log2, cbrt: Math.cbrt, trunc: Math.trunc, round: x => Math.sign(x) * Math.round(Math.abs(x)) }))
  named(name, T.double, (m, e) => dbl(fn(m.convert(args(m, e, 1)[0], T.double).v)))
for (const [name, fn] of Object.entries({ pow: Math.pow, fmod: (a, b) => a % b, fmax: Math.max, fmin: Math.min, atan2: Math.atan2 }))
  named(name, T.double, (m, e) => { const [a, b] = args(m, e, 2); return dbl(fn(m.convert(a, T.double).v, m.convert(b, T.double).v)) })
named('abs', T.int, (m, e) => { const v = m.convert(args(m, e, 1)[0], T.int); return num(v.v < 0n ? BigInt.asIntN(32, -v.v) : v.v) })
named('labs', T.long, (m, e) => { const v = m.convert(args(m, e, 1)[0], T.long); return { t: T.long, v: v.v < 0n ? BigInt.asIntN(64, -v.v) : v.v } })
named('srand', T.void, (m, e) => { m.seed = asInt(m, args(m, e, 1)[0]) >>> 0 })
named('rand', T.int, m => {
  m.seed = (Math.imul(m.seed ?? 1, 1103515245) + 12345) >>> 0
  return int((m.seed >>> 1) & 0x7fffffff)
})
named('time', T.long, m => ({ t: T.long, v: BigInt(Math.floor(Date.now() / 1000)) }))
named('exit', T.void, (m, e) => { throw { exit: asInt(m, args(m, e, 1)[0]) & 255 } })
named('assert', T.void, (m, e) => {
  if (!m.truthy(m.eval(e.args[0]))) m.fail('assert', 'An assert failed', `assert(${text(e.args[0])}) says this must be true, and it is false.`, 'Work out why it is false at this point.')
})

const int64 = (t, v) => ({ t, v })
export const library = {
  functions: F,
  constants: Object.assign(Object.create(null), {
    NULL: { t: VOIDS, v: null }, EOF: int(-1), true: int(1), false: int(0), stdin: { t: VOIDS, v: null }, stdout: { t: VOIDS, v: null }, stderr: { t: VOIDS, v: null },
    INT_MAX: int(2147483647), INT_MIN: int(-2147483648), CHAR_MAX: int(127), CHAR_MIN: int(-128), UINT_MAX: int64(T.uint, 4294967295n), RAND_MAX: int(2147483647),
    LONG_MAX: int64(T.long, 2n ** 63n - 1n), LONG_MIN: int64(T.long, -(2n ** 63n)), LLONG_MAX: int64(T.longlong, 2n ** 63n - 1n), LLONG_MIN: int64(T.longlong, -(2n ** 63n)),
    M_PI: dbl(Math.PI), M_E: dbl(Math.E), DBL_MAX: dbl(Number.MAX_VALUE), FLT_MAX: { t: T.float, v: 3.4028234663852886e38 }, EXIT_SUCCESS: int(0), EXIT_FAILURE: int(1),
  }),
}
export { charText }
