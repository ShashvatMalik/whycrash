// Runs the syntax tree one statement at a time. Memory is a set of separate objects (variables, malloc blocks, strings),
// and a pointer is an object plus an offset. That is what lets the tool say exactly which mistake was made, where a real
// computer only reports "Segmentation fault" or carries on with garbage.
import { CError, T, arrayOf, parse, ptrTo, typeName } from './parser.js'
import { library } from './library.js'

const MAX_STEPS = 200_000
const MAX_DEPTH = 700
const KEEP_FIRST = 400
const KEEP_LAST = 1200

export const isNum = t => t.k === 'int' || t.k === 'float'
const isPtr = t => t.k === 'ptr'
const plural = (n, w) => `${n} ${w}${Number(n) === 1 ? '' : 's'}`
const OP_TEXT = { '++': 'adds 1 to', '--': 'takes 1 from' }

/** An expression as the student wrote it, for messages. */
export function text(e) {
  switch (e.k) {
    case 'num': return e.char ? `'${charText(e.v)}'` : String(e.v)
    case 'str': return JSON.stringify(String.fromCharCode(...e.v.slice(0, -1)))
    case 'id': return e.name
    case 'index': return `${text(e.a)}[${text(e.b)}]`
    case 'member': return `${text(e.a)}.${e.name}`
    case 'arrow': return `${text(e.a)}->${e.name}`
    case 'unary': return e.op + (e.a.k === 'binary' ? `(${text(e.a)})` : text(e.a))
    case 'binary': return `${text(e.a)} ${e.op} ${text(e.b)}`
    case 'assign': return `${text(e.a)} ${e.op} ${text(e.b)}`
    case 'pre': return e.op + text(e.a)
    case 'post': return text(e.a) + e.op
    case 'call': return `${e.name}(${e.args.map(text).join(', ')})`
    case 'cast': return `(${typeName(e.type)})${text(e.a)}`
    case 'sizeof': return `sizeof(${e.type ? typeName(e.type) : text(e.a)})`
    case 'cond': return `${text(e.c)} ? ${text(e.a)} : ${text(e.b)}`
    default: return '...'
  }
}
export function charText(v) {
  const n = Number(v) & 255
  return { 0: '\\0', 10: '\\n', 9: '\\t', 13: '\\r', 39: "\\'", 92: '\\\\' }[n] ?? (n < 32 || n > 126 ? '\\x' + n.toString(16).padStart(2, '0') : String.fromCharCode(n))
}

export class Machine {
  constructor(src, input = '') {
    const { globals, functions, warnings } = parse(src)
    Object.assign(this, { functions, globalDecls: globals, warnings, input, inputPos: 0 })
    this.out = []
    this.objects = []
    this.frames = []
    this.globals = new Map()
    this.strings = new Map()
    this.steps = 0
    this.trace = []
    this.tail = []
    this.notes = []
    this.line = 0
    this.loops = new Map()
    this.addr = { stack: 0x7ffd4000, heap: 0x5581c2a0, global: 0x404040 }
  }

  // ---------- Messages ----------
  fail(kind, title, why, fix, line = this.line) {
    throw Object.assign(new CError(kind, line, title, why, fix), { at: this.at })
  }
  /** Remembers which bytes a message is about, so the drawing can mark them. */
  point(o, off, size, oob) {
    this.at = o ? { o, off, size, base: oob?.base, index: oob?.index } : null
  }
  warn(kind, title, why, fix, line = this.line) {
    if (!this.warnings.some(w => w.kind === kind && w.line === line)) this.warnings.push(new CError(kind, line, title, why, fix))
  }
  note(s) {
    if (this.notes.length < 4) this.notes.push(s)
  }

  // ---------- Memory ----------
  alloc(kind, name, type, size = type.size, zero = false) {
    const area = kind === 'heap' ? 'heap' : kind === 'local' || kind === 'param' ? 'stack' : 'global'
    const addr = Math.ceil(this.addr[area] / 16) * 16
    this.addr[area] = addr + size + 8
    const o = { id: this.objects.length, kind, name, type, size, zero, live: true, line: this.line, fn: this.frames.at(-1)?.fn.name, addr, cells: new Map(), view: null }
    this.objects.push(o)
    return o
  }
  nameOf(o) {
    if (o.kind === 'heap') return `the memory from ${o.name} on line ${o.line}`
    return o.kind === 'string' ? `the text ${o.name}` : o.name
  }
  /** Where a pointer points, in words: `a[2]`, `x`, `the memory from malloc on line 4`. */
  place(p) {
    if (p == null) return 'NULL'
    if (!p.o) return `address ${p.off}`
    let { type } = p.o
    if (p.o.kind === 'heap' || p.o.kind === 'string') return this.nameOf(p.o) + (p.off ? `, ${plural(p.off, 'byte')} in` : '')
    let s = p.o.name, off = p.off
    if (off < 0 || off >= p.o.size) return `${off === p.o.size ? 'just past the end' : 'outside'} of ${s}`
    for (;;) {
      if (type.k === 'array') [s, off, type] = [`${s}[${Math.floor(off / type.of.size)}]`, off % type.of.size, type.of]
      else if (type.k === 'struct') {
        const f = type.fields.findLast(f => f.off <= off)
        ;[s, off, type] = [`${s}.${f.name}`, off - f.off, f.type]
      } else return s
      if (off === 0 && type.k === 'struct') return s
    }
  }
  /** Stops the program if these bytes may not be used. `how` is "read" or "change". */
  check(l, how) {
    const { o, off, t, e } = l
    const src = e ? text(e) : 'this'
    this.point(o, off, t.size, l.oob)
    if (l.nul) {
      const since = l.nul.line ? ` ${l.nul.name} has been NULL since line ${l.nul.line}.` : ''
      const malloced = l.nul.name && l.nul.line ? '' : ''
      this.fail('null', `${l.nul.name ?? 'This pointer'} is NULL`, `${src} follows a pointer that points to nothing, so there is nothing to ${how}.${since}${malloced}`, `Give ${l.nul.name ?? 'the pointer'} a real address first, or check it: if (${l.nul.name ?? 'p'} != NULL).`)
    }
    if (!o) this.fail('wild', 'This pointer holds a number, not an address', `${src} uses ${off} as if it were an address in memory. Your program does not own that place.`, 'Set the pointer with & or malloc, not with a number.')
    if (!o.live) {
      if (o.kind === 'heap') this.fail('use-after-free', 'This memory was already freed', `${src} uses ${this.nameOf(o)}, but line ${o.deadLine} gave that memory back with free.`, e?.k === 'arrow' && isPtr(t) ? `Copy ${src} into another pointer before the free, and use that copy afterwards.` : 'Move the free to after the last use.')
      this.fail('dangling', `${o.name} no longer exists`, o.fn && !this.frames.some(f => f.fn.name === o.fn) || o.deadBy === 'return'
        ? `${src} uses ${o.name}, a variable that belonged to the function ${o.fn}. When ${o.fn} returned, its variables disappeared, and this pointer was left pointing at nothing useful.`
        : `${src} uses ${o.name}, which stopped existing when its { } block ended on line ${o.deadLine}.`, 'Create the memory with malloc inside the function, or let the caller pass in the variable to fill.')
    }
    if (l.oob) {
      const { index, len, name, rows } = l.oob
      this.fail('bounds', `Index ${index} is outside ${name}`, `${name} has ${plural(len, rows ? 'row' : 'element')}, numbered ${len === 1 ? '0' : `0 to ${len - 1}`}. ${src} asks for number ${index}${index === len ? ', one past the end' : ''}.`, this.boundsFix(e, index, len))
    }
    const size = t.size
    if (off < 0 || off + size > o.size) {
      const count = o.type?.k === 'array' ? o.type.len : null
      const idx = t.size ? Math.floor(off / t.size) : 0
      if (o.kind === 'heap') this.fail('bounds', `This goes past the memory you asked for`, `${o.name} on line ${o.line} reserved ${plural(o.size, 'byte')}${t.size > 1 && o.size >= t.size ? `, room for ${plural(Math.floor(o.size / t.size), typeName(t))}` : ''}. ${src} ${how === 'read' ? 'reads' : 'writes'} ${off < 0 ? 'before the start' : `at position ${idx}`}, which is outside it.`, off < 0 ? 'Check the index: it went below 0.' : `Reserve more room, or stop the loop earlier. Remember to multiply by the size: malloc(n * sizeof(${typeName(t)})).`)
      if (count == null) this.fail('bounds', `${src} goes outside ${this.nameOf(o)}`, `${this.nameOf(o)} is a single ${o.type ? typeName(o.type) : 'value'} of ${plural(o.size, 'byte')}, and this ${how === 'read' ? 'reads' : 'writes'} next to it.`, 'Check where the pointer starts and how far it moves.')
      this.fail('bounds', `${src} goes ${off < 0 ? 'before the start' : 'past the end'} of ${this.nameOf(o)}`, `${this.nameOf(o)} has ${plural(count, 'element')}, numbered 0 to ${count - 1}. The pointer has moved to position ${Math.floor(off / (o.type.of.size || 1))}.`, 'Check where the pointer starts and when the loop stops.')
    }
    if (how === 'change' && o.kind === 'string') this.fail('string-literal', "Text in double quotes can't be changed", `${o.name} is stored in read-only memory, and the pointer leads straight to it.`, `Make your own copy as an array: char s[] = ${o.name};`)
    this.at = null
  }
  boundsFix(e, index, len) {
    const loop = this.frames.at(-1)?.loops.at(-1)
    if (index === len && loop?.c?.k === 'binary' && loop.c.op === '<=') return `The loop on line ${loop.line} runs while ${text(loop.c)}. Use < instead of <=.`
    if (index < 0) return 'Make sure the index never goes below 0.'
    return `Stop at ${len - 1}, or make the array bigger.`
  }
  cellAt(o, off, t) {
    const c = o.cells.get(off)
    if (c && c.t.size === t.size) return c
    // A different view of the same bytes, such as looking at an int through a char pointer.
    const bytes = []
    for (let k = 0; k < t.size; k++) {
      let b = null
      for (let s = off + k; s > off + k - 8 && b == null; s--) {
        const d = o.cells.get(s)
        if (d && s + d.t.size > off + k && d.t.k === 'int') b = (BigInt.asUintN(64, d.v) >> BigInt(8 * (off + k - s))) & 255n
      }
      if (b == null && !o.zero) return null
      bytes.push(b ?? 0n)
    }
    const raw = bytes.reduceRight((a, b) => (a << 8n) | b, 0n)
    if (t.k === 'ptr') return raw === 0n ? { t, v: null } : null
    if (t.k === 'float') return raw === 0n ? { t, v: 0 } : null
    return { t, v: t.signed ? BigInt.asIntN(8 * t.size, raw) : raw }
  }
  read(l) {
    const { o, off, t } = l
    if (t.k === 'array') {
      if (l.nul || !o) this.check(l, 'read')
      return { t: ptrTo(t.of), v: { o, off }, from: l }
    }
    this.check(l, 'read')
    if (t.k === 'struct') {
      const cells = []
      for (const [k, c] of o.cells) if (k >= off && k < off + t.size) cells.push([k - off, c])
      return { t, v: { cells, zero: o.zero } }
    }
    const c = this.cellAt(o, off, t)
    if (!c) this.uninitialised(l)
    return { t, v: c.v, line: c.line }
  }
  uninitialised(l) {
    const { o, off, e, t } = l
    const src = e ? text(e) : this.place({ o, off })
    this.point(o, off, t.size)
    if (o.kind === 'heap') this.fail('uninitialised', `${src} was never given a value`, `malloc on line ${o.line} only reserves memory. Whatever happened to be there before is still there, so reading it gives garbage.`, 'Store a value first, or use calloc, which fills the memory with zeros.')
    const whole = this.place({ o, off })
    const charArray = o.type.k === 'array' && o.type.of.size === 1
    this.fail('uninitialised', `${src} was never given a value`, `${o.name} was created on line ${o.line}, but nothing was stored in ${whole === o.name ? 'it' : whole} before this line reads it. In C it then holds garbage.${charArray ? " If this is text, the '\\0' that marks its end is probably missing." : ''}`, o.type.k === 'array' ? (charArray ? "Leave room for the '\\0' and store it at the end of the text." : `Fill the array first. int a[5] = {0}; sets every element to 0.`) : `Give it a starting value, such as ${typeName(o.type)} ${o.name} = ${o.type.k === 'ptr' ? 'NULL' : '0'};`)
  }
  write(l, val) {
    this.check(l, 'change')
    const { o, off, t } = l
    o.view = null
    if (t.k === 'struct') {
      for (const k of [...o.cells.keys()]) if (k >= off && k < off + t.size) o.cells.delete(k)
      for (const [k, c] of val.v.cells) o.cells.set(off + k, { ...c, line: this.line })
      if (val.v.zero && !o.zero) this.zeroFill(o, off, t)
      return
    }
    // Keep the untouched bytes of a wider value that this one lands inside.
    for (let s = off - 7; s < off + t.size; s++) {
      const c = o.cells.get(s)
      if (!c || s === off || s + c.t.size <= off) continue
      o.cells.delete(s)
      if (c.t.k !== 'int') continue
      for (let k = 0; k < c.t.size; k++) o.cells.set(s + k, { t: T.uchar, v: (BigInt.asUintN(64, c.v) >> BigInt(8 * k)) & 255n, line: c.line })
    }
    const old = o.cells.get(off)
    if (old && old.t.size > t.size && old.t.k === 'int') for (let k = t.size; k < old.t.size; k++) o.cells.set(off + k, { t: T.uchar, v: (BigInt.asUintN(64, old.v) >> BigInt(8 * k)) & 255n, line: old.line })
    o.cells.set(off, { t, v: val.v, line: this.line })
  }
  zeroFill(o, off, t) {
    if (t.k === 'array') for (let k = 0; k < t.len; k++) this.zeroFill(o, off + k * t.of.size, t.of)
    else if (t.k === 'struct') for (const f of t.fields) this.zeroFill(o, off + f.off, f.type)
    else if (!o.cells.has(off)) o.cells.set(off, { t, v: t.k === 'ptr' ? null : t.k === 'float' ? 0 : 0n, line: this.line })
  }
  string(bytes) {
    const key = bytes.join()
    if (!this.strings.has(key)) {
      const shown = bytes.slice(0, -1)
      const o = this.alloc('string', JSON.stringify(new TextDecoder().decode(new Uint8Array(shown))), arrayOf(T.char, bytes.length))
      bytes.forEach((b, i) => o.cells.set(i, { t: T.char, v: BigInt.asIntN(8, BigInt(b)), line: this.line }))
      this.strings.set(key, o)
    }
    return this.strings.get(key)
  }

  // ---------- Values ----------
  convert(val, t, what) {
    if (t.k === 'void') return { t, v: null }
    if (t.k === 'struct') {
      if (val.t !== t) this.fail('type', `This needs a ${typeName(t)}`, `The value is ${typeName(val.t)}.`, 'Check the types on both sides.')
      return val
    }
    if (t.k === 'int') {
      if (val.t.k === 'int') return { t, v: t.signed ? BigInt.asIntN(8 * t.size, val.v) : BigInt.asUintN(8 * t.size, val.v) }
      if (val.t.k === 'float') {
        const n = Number.isFinite(val.v) ? BigInt(Math.trunc(val.v)) : -(1n << BigInt(8 * t.size - 1))
        return { t, v: t.signed ? BigInt.asIntN(8 * t.size, n) : BigInt.asUintN(8 * t.size, n) }
      }
      if (isPtr(val.t)) {
        if (what === 'store') this.fail('type', 'An address does not fit in a number variable', `This stores a pointer (${typeName(val.t)}) in ${typeName(t)}.`, val.t.to.size === 1 && t.size === 1 ? "For one character use single quotes: 'a', not \"a\"." : 'Use * to get the value it points to, or make the variable a pointer.')
        return { t, v: BigInt.asIntN(64, BigInt(val.v == null ? 0 : val.v.o ? val.v.o.addr + val.v.off : val.v.off)) }
      }
    }
    if (t.k === 'float' && isNum(val.t)) return { t, v: t.size === 4 ? Math.fround(Number(val.v)) : Number(val.v) }
    if (isPtr(t)) {
      if (isPtr(val.t)) {
        const o = val.v?.o
        // malloc gives plain bytes; the first typed pointer to them says what they hold.
        if (o && o.kind === 'heap' && !o.type && t.to.size > 0) {
          if (o.size % t.to.size) this.warn('malloc-size', `${plural(o.size, 'byte')} is not a whole number of ${typeName(t.to)}s`, `malloc counts bytes, and one ${typeName(t.to)} takes ${t.to.size} bytes. This block has room for ${Math.floor(o.size / t.to.size)}.`, `Multiply by the size: malloc(n * sizeof(${typeName(t.to)})).`, o.line)
          o.type = arrayOf(t.to, Math.floor(o.size / t.to.size))
          o.view = null
        }
        return { t, v: val.v, line: val.line, from: val.from }
      }
      if (val.t.k === 'int') return { t, v: val.v === 0n ? null : { o: null, off: Number(val.v) } }
    }
    if (val.t.k === 'void') this.fail('type', 'This function gives nothing back', 'A void function has no result to use.', 'Change its return type and add a return, or call it on a line of its own.')
    this.fail('type', `${typeName(val.t)} can't become ${typeName(t)}`, 'These two types do not mix.', 'Check the types on both sides.')
  }
  promote(v) {
    return v.t.k === 'int' && v.t.size < 4 ? this.convert(v, T.int) : v
  }
  common(a, b) {
    if (a.k === 'float' || b.k === 'float') return a === T.double || b === T.double || a.k !== b.k && (a.k === 'float' ? a : b) === T.double ? T.double : T.float
    if (a.size !== b.size) return a.size > b.size ? a : b
    return a.signed ? b : a
  }
  truthy(v) {
    if (isPtr(v.t)) return v.v != null
    if (v.t.k === 'float') return v.v !== 0
    if (v.t.k === 'int') return v.v !== 0n
    this.fail('type', 'This is not a yes-or-no value', `A condition needs a number or a pointer, and this is ${typeName(v.t)}.`, 'Compare something here.')
  }
  /** A value as the student would write it. */
  show(v) {
    if (v.t.k === 'int') return v.t.size === 1 ? `'${charText(v.v)}'` : String(v.v)
    if (v.t.k === 'float') return Number.isInteger(v.v) && Math.abs(v.v) < 1e15 ? v.v.toFixed(1) : String(+v.v.toPrecision(7))
    if (isPtr(v.t)) return v.v == null ? 'NULL' : `the address of ${this.place(v.v)}`
    return typeName(v.t)
  }

  // ---------- Expressions ----------
  lookup(name) {
    const f = this.frames.at(-1)
    for (let k = (f?.scopes.length ?? 0) - 1; k >= 0; k--) if (f.scopes[k].has(name)) return f.scopes[k].get(name)
    return this.globals.get(name)
  }
  /** The place an expression names: object, offset and type. */
  lvalue(e) {
    this.line = e.line
    if (e.k === 'id') {
      const o = this.lookup(e.name)
      if (!o) this.fail('undeclared', `${e.name} does not exist here`, this.functions.has(e.name) ? `${e.name} is a function. To run it, write ${e.name}().` : `There is no variable called ${e.name} at this point. A variable only exists inside the { } where it was created, and only after that line.`, `Check the spelling, or create it first, for example int ${e.name} = 0;`)
      return { o, off: 0, t: o.type, e }
    }
    if (e.k === 'unary' && e.op === '*') return this.follow(this.eval(e.a), 0, e, e.a)
    if (e.k === 'index') {
      const array = this.isPlace(e.a) ? this.lvalue(e.a) : null
      const i = this.eval(e.b)
      this.line = e.line
      if (i.t.k !== 'int') this.fail('type', 'An index must be a whole number', `${text(e.b)} is ${typeName(i.t)}.`, 'Use an int for the index.')
      const index = Number(i.v)
      if (array?.t.k === 'array') {
        const l = { o: array.o, off: array.off + index * array.t.of.size, t: array.t.of, e, nul: array.nul, oob: array.oob }
        if (array.t.len != null && (index < 0 || index >= array.t.len)) l.oob ??= { index, len: array.t.len, name: text(e.a), base: array.off, rows: array.t.of.k === 'array' }
        return l
      }
      return this.follow(array ? this.read(array) : this.eval(e.a), index, e, e.a)
    }
    if (e.k === 'member' || e.k === 'arrow') {
      const s = e.k === 'arrow' ? this.follow(this.eval(e.a), 0, e, e.a) : this.isPlace(e.a) ? this.lvalue(e.a) : this.temporary(this.eval(e.a))
      this.line = e.line
      if (s.t.k !== 'struct') this.fail('type', `${text(e.a)} is not a struct`, `${e.k === 'arrow' ? '->' : 'The dot'} picks a field of a struct${s.t.k === 'ptr' ? `, but ${text(e.a)} is a pointer` : ''}.`, s.t.k === 'ptr' ? `Use ${text(e.a)}->${e.name}.` : 'Check the variable.')
      const f = s.t.fields?.find(f => f.name === e.name)
      if (!f) this.fail('type', `${typeName(s.t)} has no field ${e.name}`, `Its fields are ${s.t.fields?.map(f => f.name).join(', ') ?? 'not defined'}.`, 'Check the spelling.')
      return { ...s, off: s.off + f.off, t: f.type, e }
    }
    if (e.k === 'str') return { o: this.string(e.v), off: 0, t: arrayOf(T.char, e.v.length), e }
    this.fail('type', `${text(e)} can't be changed`, 'Only a variable, an array element or a field can stand on the left of = or after &.', 'Store the result in a variable first.')
  }
  isPlace(e) {
    return ['id', 'index', 'member', 'arrow', 'str'].includes(e.k) || (e.k === 'unary' && e.op === '*')
  }
  temporary(v) {
    const o = this.alloc('local', 'the result', v.t)
    o.hidden = true
    for (const [k, c] of v.v.cells) o.cells.set(k, c)
    o.zero = v.v.zero
    return { o, off: 0, t: v.t }
  }
  follow(p, index, e, from) {
    this.line = e.line
    if (!isPtr(p.t)) this.fail('type', `${text(from)} is not a pointer`, `${e.k === 'index' ? 'Square brackets need' : e.k === 'arrow' ? '-> needs' : '* needs'} an array or a pointer, and ${text(from)} is ${typeName(p.t)}.`, e.k === 'arrow' ? `Use ${text(from)}.${e.name}` : `Did you mean ${text(from)} without the ${e.k === 'index' ? 'brackets' : '*'}?`)
    if (p.t.to.k === 'void') this.fail('type', 'A void * must get a type first', 'The computer does not know how many bytes to read.', 'Convert it, for example int *p = q;')
    if (p.t.to.k === 'struct' && !p.t.to.fields) this.fail('type', `${typeName(p.t.to)} is never defined`, 'The program uses this struct but never says what is inside it.', 'Add its definition above this line.')
    if (p.v == null) return { o: null, off: 0, t: p.t.to, e, nul: { name: text(from), line: p.line } }
    return { o: p.v.o, off: p.v.off + index * p.t.to.size, t: p.t.to, e }
  }

  eval(e) {
    this.line = e.line
    switch (e.k) {
      case 'num': return { t: e.type, v: e.v }
      case 'id': {
        const c = library.constants[e.name]
        if (c && !this.lookup(e.name)) return c
        return this.read(this.lvalue(e))
      }
      case 'str': case 'index': case 'member': case 'arrow': return this.read(this.lvalue(e))
      case 'comma': return this.eval(e.a), this.eval(e.b)
      case 'cond': {
        const v = this.eval(this.truthy(this.eval(e.c)) ? e.a : e.b), t = this.typeOf(e)
        return isNum(v.t) && isNum(t) ? this.convert(v, t) : v
      }
      case 'cast': return this.convert(this.eval(e.a), e.type)
      case 'sizeof': return this.sizeof(e)
      case 'call': return this.call(e)
      case 'assign': return this.assign(e)
      case 'pre': case 'post': {
        const l = this.lvalue(e.a)
        const old = this.read(l)
        const now = this.convert(this.arith(e.op[0], old, { t: T.int, v: 1n }, e), l.t)
        this.write(l, now)
        this.note(`${OP_TEXT[e.op]} ${text(e.a)}, now ${this.show(now)}`)
        return e.k === 'pre' ? now : old
      }
      case 'unary': return this.unary(e)
      case 'binary': {
        if (e.op === '&&' || e.op === '||') {
          const a = this.truthy(this.eval(e.a))
          const r = e.op === '&&' ? a && this.truthy(this.eval(e.b)) : a || this.truthy(this.eval(e.b))
          return { t: T.int, v: r ? 1n : 0n }
        }
        const a = this.eval(e.a), b = this.eval(e.b)
        this.line = e.line
        return this.arith(e.op, a, b, e)
      }
    }
    throw new Error(`eval ${e.k}`)
  }
  unary(e) {
    if (e.op === '&') {
      const l = this.lvalue(e.a)
      if (l.oob && l.oob.index === l.oob.len) return { t: ptrTo(l.t), v: { o: l.o, off: l.off } }
      if (l.nul || l.oob) this.check(l, 'read')
      return { t: ptrTo(l.t), v: { o: l.o, off: l.off } }
    }
    if (e.op === '*') return this.read(this.lvalue(e))
    const a = this.promote(this.eval(e.a))
    if (e.op === '!') return { t: T.int, v: this.truthy(a) ? 0n : 1n }
    if (!isNum(a.t)) this.fail('type', `${e.op} does not work on ${typeName(a.t)}`, 'It needs a number.', 'Check the expression.')
    if (e.op === '+') return a
    if (e.op === '-') return a.t.k === 'float' ? { t: a.t, v: -a.v } : this.fit(-a.v, a.t, e)
    if (a.t.k !== 'int') this.fail('type', '~ needs a whole number', `This is ${typeName(a.t)}.`, 'Use an int.')
    return this.fit(~a.v, a.t, e)
  }
  /** Keeps a whole number inside its type and warns when a signed one does not fit. */
  fit(v, t, e) {
    const w = t.signed ? BigInt.asIntN(8 * t.size, v) : BigInt.asUintN(8 * t.size, v)
    if (t.signed && w !== v) {
      const max = (1n << BigInt(8 * t.size - 1)) - 1n
      this.warn('overflow', `This number is too big for ${typeName(t)}`, `${text(e)} should be ${v}, but the largest ${typeName(t)} is ${max}. The result came out as ${w}.`, t.size === 4 ? 'Use long long for big whole numbers.' : 'Use double, or keep the numbers smaller.')
    }
    return { t, v: w }
  }
  arith(op, a, b, e) {
    if (a.t.k === 'struct' || b.t.k === 'struct') this.fail('type', `Structs can't be used with ${op}`, 'C can copy a struct with =, but it can\'t add or compare whole structs.', 'Work with one field at a time.')
    if (a.t.k === 'void' || b.t.k === 'void') this.convert({ t: T.void }, T.int)
    if (isPtr(a.t) || isPtr(b.t)) return this.pointerArith(op, a, b, e)
    const compare = ['<', '>', '<=', '>=', '==', '!='].includes(op)
    if (op === '<<' || op === '>>') {
      ;[a, b] = [this.promote(a), this.promote(b)]
      if (a.t.k !== 'int' || b.t.k !== 'int') this.fail('type', `${op} needs whole numbers`, 'Shifting moves bits.', 'Use ints.')
      if (b.v < 0n || b.v >= 8 * a.t.size) this.warn('shift', 'This shift is too large', `Shifting ${typeName(a.t)} by ${b.v} has no defined result.`, `Shift by 0 to ${8 * a.t.size - 1}.`)
      const n = b.v & BigInt(8 * a.t.size - 1)
      return op === '<<' ? { t: a.t, v: a.t.signed ? BigInt.asIntN(8 * a.t.size, a.v << n) : BigInt.asUintN(8 * a.t.size, a.v << n) } : { t: a.t, v: a.v >> n }
    }
    const t = this.common(this.promote(a).t, this.promote(b).t)
    const x = this.convert(a, t).v, y = this.convert(b, t).v
    if (compare) {
      const r = { '<': x < y, '>': x > y, '<=': x <= y, '>=': x >= y, '==': x === y, '!=': x !== y }[op]
      return { t: T.int, v: r ? 1n : 0n }
    }
    if (t.k === 'float') {
      const r = { '+': x + y, '-': x - y, '*': x * y, '/': x / y }[op]
      if (r === undefined) this.fail('type', `${op} needs whole numbers`, `One side is ${typeName(t)}.`, op === '%' ? 'Use fmod from math.h for decimals.' : 'Use ints.')
      return { t, v: t.size === 4 ? Math.fround(r) : r }
    }
    if ((op === '/' || op === '%') && y === 0n) {
      const by = e.k === 'assign' ? e.b : e.b ?? e
      this.fail('divide', 'Dividing by zero', `${text(by)} is 0 here, and a whole number can't be divided by 0. The program stops with "Floating point exception".`, `Check it first: if (${text(by)} != 0).`)
    }
    const r = { '+': () => x + y, '-': () => x - y, '*': () => x * y, '/': () => x / y, '%': () => x % y, '&': () => x & y, '|': () => x | y, '^': () => x ^ y }[op]()
    const res = this.fit(r, t, e)
    if (op === '/' && x % y !== 0n) res.lost = { x, y }
    return res
  }
  pointerArith(op, a, b, e) {
    if ((op === '+' || op === '-') && isPtr(a.t) && b.t.k === 'int') return this.moved(a, op === '+' ? b.v : -b.v)
    if (op === '+' && isPtr(b.t) && a.t.k === 'int') return this.moved(b, a.v)
    const addr = p => (p.v == null ? 0 : p.v.o ? p.v.o.addr + p.v.off : p.v.off)
    if (op === '-' && isPtr(a.t) && isPtr(b.t)) {
      if (a.v?.o !== b.v?.o) this.fail('type', 'These pointers are not in the same array', 'Subtracting pointers counts the elements between them, which only makes sense inside one array.', 'Check both pointers.')
      return { t: T.long, v: BigInt(Math.trunc((addr(a) - addr(b)) / (a.t.to.size || 1))) }
    }
    if (['==', '!=', '<', '>', '<=', '>='].includes(op)) {
      const text2 = [e.a, e.b].some(n => n?.k === 'str')
      if (text2 && (op === '==' || op === '!=')) this.warn('string-compare', `${op} does not compare text`, `${text(e)} compares where the two texts are stored, not their letters. Two equal texts in different places count as different.`, `Use strcmp: if (strcmp(${text(e.a)}, ${text(e.b)}) ${op} 0). Add #include <string.h>.`)
      const [p, q] = [a, b].map(v => (isPtr(v.t) ? addr(v) : Number(v.v)))
      const r = { '==': p === q, '!=': p !== q, '<': p < q, '>': p > q, '<=': p <= q, '>=': p >= q }[op]
      return { t: T.int, v: r ? 1n : 0n }
    }
    this.fail('type', `${op} does not work on pointers`, `${text(e)} uses an address as if it were a number.`, 'Put a * in front of the pointer to use the value it points to.')
  }
  moved(p, n) {
    if (p.v == null) return n === 0n ? p : { t: p.t, v: { o: null, off: Number(n) * p.t.to.size } }
    return { t: p.t, v: { o: p.v.o, off: p.v.off + Number(n) * (p.t.to.size || 1) } }
  }
  assign(e) {
    const l = this.lvalue(e.a)
    if (l.t.k === 'array') this.fail('type', `An array can't be set with =`, `${text(e.a)} is an array. C only allows = with an array on the line that creates it.`, l.t.of.size === 1 ? `Copy text with strcpy(${text(e.a)}, ...);` : 'Copy the elements one by one in a loop.')
    let v
    if (e.op === '=') v = this.eval(e.b)
    else {
      const old = this.read(l), b = this.eval(e.b)
      this.line = e.line
      v = this.arith(e.op.slice(0, -1), old, b, e)
    }
    this.line = e.line
    this.lostFraction(v, l.t, e.op === '=' ? e.b : e)
    const val = this.convert(v, l.t, 'store')
    this.write(l, val)
    this.note(`${text(e.a)} is now ${this.show(val)}`)
    return val
  }
  lostFraction(v, t, e) {
    if (v.lost && t.k === 'float') this.warn('int-division', 'This division drops the part after the decimal point', `${v.lost.x} / ${v.lost.y} divides two whole numbers, so C gives ${v.v}, not ${+(Number(v.lost.x) / Number(v.lost.y)).toFixed(4)}. It only becomes ${typeName(t)} afterwards.`, `Convert one side first: (${typeName(t)})${e.k === 'binary' ? `${text(e.a)} / ${text(e.b)}` : text(e)}`)
  }
  sizeof(e) {
    const t = e.type ?? this.typeOf(e.a)
    if (e.a?.k === 'id' && this.lookup(e.a.name)?.wasArray)
      this.warn('sizeof-param', `sizeof does not see the whole array here`, `${e.a.name} is an array parameter. A function only receives the address of the first element, so sizeof(${e.a.name}) is 8, the size of a pointer.`, 'Pass the length as another parameter.')
    return { t: T.ulong, v: BigInt(t.size || 1) }
  }
  /** The type of an expression without running it. */
  typeOf(e) {
    switch (e.k) {
      case 'num': return e.type
      case 'str': return arrayOf(T.char, e.v.length)
      case 'id': return this.lookup(e.name)?.type ?? library.constants[e.name]?.t ?? this.lvalue(e).t
      case 'cast': return e.type
      case 'sizeof': return T.ulong
      case 'assign': case 'pre': case 'post': return this.typeOf(e.a)
      case 'comma': return this.typeOf(e.b)
      case 'cond': {
        const [a, b] = [e.a, e.b].map(x => this.typeOf(x))
        return isNum(a) && isNum(b) ? this.common(a.size < 4 ? T.int : a, b.size < 4 ? T.int : b) : a
      }
      case 'call': return this.functions.get(e.name)?.type ?? library.functions[e.name]?.type ?? T.int
      case 'index': { const t = this.typeOf(e.a); return t.of ?? t.to ?? T.int }
      case 'member': case 'arrow': {
        const t = this.typeOf(e.a)
        return (e.k === 'arrow' ? t.to ?? t.of : t)?.fields?.find(f => f.name === e.name)?.type ?? T.int
      }
      case 'unary': {
        const t = this.typeOf(e.a)
        if (e.op === '&') return ptrTo(t)
        if (e.op === '*') return t.of ?? t.to ?? T.int
        return e.op === '!' || t.size < 4 ? T.int : t
      }
      case 'binary': {
        if (['&&', '||', '==', '!=', '<', '>', '<=', '>='].includes(e.op)) return T.int
        const [a, b] = [e.a, e.b].map(x => this.typeOf(x)).map(t => (t.k === 'array' ? ptrTo(t.of) : t.size < 4 ? T.int : t))
        return isPtr(a) ? (isPtr(b) ? T.long : a) : isPtr(b) ? b : this.common(a, b)
      }
    }
    return T.int
  }

  // ---------- Calls ----------
  call(e) {
    const f = this.functions.get(e.name)
    if (!f?.body) {
      const lib = library.functions[e.name]
      if (lib) return lib.run(this, e) ?? { t: T.void, v: null }
      const near = [...this.functions.keys(), ...Object.keys(library.functions)].find(n => n.toLowerCase() === e.name.toLowerCase() || close(n, e.name))
      this.fail('undeclared', f ? `${e.name} has no body` : `There is no function called ${e.name}`, f ? `${e.name} is announced on line ${f.line}, but its code is missing.` : `Your program calls ${e.name}, but it is not written anywhere, and it is not one of the library functions this tool knows.`, near && !f ? `Did you mean ${near}?` : 'Write the function, or check the spelling.')
    }
    if (e.args.length !== f.params.length) this.fail('type', `${e.name} needs ${plural(f.params.length, 'value')}, not ${e.args.length}`, `It is written on line ${f.line} as ${e.name}(${f.params.map(p => `${typeName(p.type)} ${p.name}`).join(', ')}).`, `Pass exactly ${plural(f.params.length, 'value')}.`)
    const args = e.args.map((a, k) => this.eval(a))
    this.line = e.line
    return this.enter(f, args, e)
  }
  enter(f, args, e) {
    if (this.frames.length >= MAX_DEPTH) this.tooDeep(f)
    const callLine = this.line
    const frame = { fn: f, scopes: [new Map()], loops: [], line: f.line, callLine }
    this.frames.push(frame)
    f.params.forEach((p, k) => {
      if (!p.name) return
      this.line = f.line
      let type = p.type
      if (p.rowDims?.length) type = ptrTo(p.rowDims.reduceRight((t, d) => arrayOf(t, Number(this.eval(d).v)), p.type.to))
      const o = this.alloc('param', p.name, type)
      o.wasArray = p.wasArray
      const v = this.convert(args[k], type, 'store')
      this.line = callLine
      this.write({ o, off: 0, t: type }, v)
      frame.scopes[0].set(p.name, o)
    })
    if (e) this.record(f.line, [`${f.name} starts, called from line ${callLine}`])
    const r = this.exec(f.body)
    this.line = r?.line ?? f.body.end
    for (const s of frame.scopes) for (const o of s.values()) this.kill(o, 'return')
    this.frames.pop()
    if (f.type.k === 'void') return { t: T.void, v: null }
    if (!r?.ret) {
      if (f.name === 'main') return { t: T.int, v: 0n }
      return { t: f.type, get v() { throw new CError('no-return', f.body.end, `${f.name} ends without a return`, `${f.name} should give back ${typeName(f.type)}, but this time it reached its closing } without a return. The caller then gets garbage.`, 'Make sure every path through the function ends with a return.') } }
    }
    return r.ret
  }
  tooDeep(f) {
    this.fail('recursion', `${f.name} keeps calling itself`, `${this.frames.length} calls are open at the same time and none of them has finished. Each one needs its own memory, and on a real computer that memory soon runs out: "Segmentation fault".`, `Add a case where ${f.name} returns without calling itself, and check that every call gets closer to it.`)
  }
  kill(o, by) {
    if (o.keep) return
    Object.assign(o, { live: false, deadLine: this.line, deadBy: by, view: null })
  }

  // ---------- Statements ----------
  step() {
    if (++this.steps > MAX_STEPS) {
      const [loop] = [...this.loops].sort((a, b) => b[1] - a[1])[0] ?? []
      this.fail('infinite', 'This loop never seems to end', `The loop on line ${loop?.line ?? this.line} has run ${(this.loops.get(loop) ?? 0).toLocaleString('en')} times, and ${loop?.c ? `${text(loop.c)} is still true` : 'nothing stops it'}.`, 'Check that something inside the loop changes the condition.', loop?.line)
    }
  }
  /** Remembers what memory looks like now, for stepping through the run later. */
  record(line, extra, at) {
    const notes = extra ?? this.notes
    this.notes = []
    const frame = this.frames.at(-1)
    if (frame) frame.line = line
    const views = []
    const see = o => views.push((o.view ??= { id: o.id, kind: o.kind, name: o.name, type: o.type, size: o.size, zero: o.zero, live: o.live, line: o.line, cells: new Map(o.cells) }))
    for (const o of this.globals.values()) see(o)
    const frames = this.frames.map(f => ({ name: f.fn.name, line: f.line, vars: f.scopes.flatMap(s => [...s.values()]).map(o => (see(o), o.id)) }))
    for (const o of this.objects) if ((o.kind === 'heap' && o.live) || o.kind === 'string') see(o)
    if (at?.o && !at.o.live) see(at.o)
    const s = { n: this.steps, line, notes, frames, globals: [...this.globals.values()].map(o => o.id), views, out: this.out.length }
    if (this.trace.length < KEEP_FIRST) this.trace.push(s)
    else {
      this.tail.push(s)
      if (this.tail.length > 2 * KEEP_LAST) this.tail.splice(0, KEEP_LAST)
    }
  }
  exec(s) {
    this.line = s.line
    switch (s.k) {
      case 'block': {
        const f = this.frames.at(-1)
        f.scopes.push(new Map())
        for (const x of s.list) {
          const r = this.exec(x)
          if (r) return this.leave(f, r, s)
        }
        return this.leave(f, undefined, s)
      }
      case 'empty': return
      case 'decl':
        this.step()
        for (const d of s.vars) this.declare(d, this.frames.at(-1).scopes.at(-1), 'local')
        if (s.vars.length) this.record(s.line)
        return
      case 'expr':
        this.step()
        this.eval(s.e)
        this.record(s.line)
        return
      case 'return': {
        this.step()
        const f = this.frames.at(-1).fn
        if (s.e && f.type.k === 'void') this.fail('type', `${f.name} is void, so it can't return a value`, 'void means the function gives nothing back.', `Change void to the right type on line ${f.line}, or write return; alone.`)
        const v = s.e ? this.convert(this.eval(s.e), f.type, 'store') : null
        this.line = s.line
        this.record(s.line, [...this.notes, v ? `${f.name} gives back ${this.show(v)}` : `${f.name} returns`])
        return { ret: v, line: s.line }
      }
      case 'break': case 'continue': return this.step(), s.k
      case 'if': {
        const yes = this.test(s.c, 'if')
        return yes ? this.exec(s.a) : s.b ? this.exec(s.b) : undefined
      }
      case 'while': return this.loop(s, () => this.test(s.c, 'loop'))
      case 'do': return this.loop(s, first => first || this.test(s.c, 'loop'))
      case 'for': {
        const f = this.frames.at(-1)
        f.scopes.push(new Map())
        if (s.init) this.exec(s.init)
        const r = this.loop(s, () => !s.c || this.test(s.c, 'loop'), () => s.step && (this.step(), this.eval(s.step), this.record(s.line)))
        return this.leave(f, r, s)
      }
      case 'switch': return this.choose(s)
    }
  }
  leave(f, r, s) {
    const line = this.line
    this.line = s.end ?? line
    for (const o of f.scopes.pop().values()) this.kill(o, r?.ret !== undefined ? 'return' : 'scope')
    this.line = line
    return r
  }
  test(c, what) {
    this.step()
    const yes = this.truthy(this.eval(c))
    this.line = c.line
    this.record(c.line, [...this.notes, `${text(c)} is ${yes ? 'true' : 'false'}${what === 'loop' ? (yes ? ', so the loop runs' : ', so the loop ends') : ''}`])
    return yes
  }
  loop(s, again, after) {
    const f = this.frames.at(-1)
    f.loops.push(s)
    try {
      for (let first = true; again(first); first = false) {
        this.loops.set(s, (this.loops.get(s) ?? 0) + 1)
        this.step()
        const r = this.exec(s.body)
        if (r === 'break') return
        if (r?.line) return r
        this.line = s.line
        after?.()
      }
    } finally {
      f.loops.pop()
    }
  }
  choose(s) {
    this.step()
    const v = this.eval(s.c)
    if (v.t.k !== 'int') this.fail('type', 'switch needs a whole number', `${text(s.c)} is ${typeName(v.t)}.`, v.t.k === 'ptr' ? 'To compare text, use if with strcmp.' : 'Use if and else for decimals.')
    this.record(s.line, [`${text(s.c)} is ${this.show(v)}`])
    let k = s.cases.findIndex(c => c.v === v.v)
    if (k < 0) k = s.cases.findIndex(c => c.v == null)
    if (k < 0) return
    const f = this.frames.at(-1)
    f.scopes.push(new Map())
    for (const c of s.cases.slice(k)) {
      for (const x of c.body) {
        const r = this.exec(x)
        if (r) return this.leave(f, r === 'break' ? undefined : r, s)
      }
    }
    return this.leave(f, undefined, s)
  }
  declare(d, scope, kind) {
    this.line = d.line
    if (scope.has(d.name)) this.fail('undeclared', `${d.name} is created twice`, `There is already a variable called ${d.name} in the same { } block.`, 'Use another name, or drop the type to reuse the first one.')
    if (d.isStatic && d.object) return scope.set(d.name, d.object)
    let type = d.type
    if (d.dims) {
      const lens = d.dims.map(x => {
        const n = this.eval(x)
        if (n.t.k !== 'int' || n.v <= 0n) this.fail('type', `${d.name} would have ${this.show(n)} elements`, `${text(x)} is ${this.show(n)} on this line, and an array needs at least one element.`, `Set ${text(x)} before you create the array.`)
        return Number(n.v)
      })
      type = lens.reduceRight((t, n) => arrayOf(t, n), type)
    }
    if (type.k === 'void') this.fail('type', `${d.name} can't be void`, 'void means "no value", so a variable can\'t have that type.', 'Choose a type such as int.')
    if (type.k === 'struct' && !type.fields) this.fail('type', `${typeName(type)} is never defined`, 'The program uses this struct but never says what is inside it.', 'Add its definition above this line.')
    if (type.k === 'array' && type.len == null) {
      if (!d.init) this.fail('type', `${d.name} needs a size`, 'The computer has to know how much memory to reserve.', `Write the size: ${typeName(type.of)} ${d.name}[10];`)
      type = arrayOf(type.of, d.init.k === 'str' ? d.init.v.length : d.init.k === 'list' ? d.init.items.length : 1)
    }
    if (type.size > 8e6) this.fail('type', `${d.name} is too big`, `It needs ${(type.size / 1e6).toFixed(0)} MB, and a program usually has about 8 MB for the variables inside functions.`, 'Use malloc for big arrays.')
    const fixed = kind === 'global' || d.isStatic
    const o = this.alloc(fixed ? 'global' : kind, d.name, type, type.size, fixed)
    if (fixed) [d.object, o.keep] = [o, true]
    scope.set(d.name, o)
    if (d.init) {
      this.initialise({ o, off: 0, t: type, e: { k: 'id', name: d.name } }, d.init)
      if (type.k !== 'array' && type.k !== 'struct') this.note(`${d.name} starts as ${this.show({ t: type, v: o.cells.get(0).v })}`)
      else this.note(`${d.name} is created`)
    } else this.note(fixed ? `${d.name} starts as 0` : `${d.name} is created without a value`)
  }
  initialise(l, init) {
    if (l.t.k === 'array') {
      if (init.k === 'str' && l.t.of.size === 1) {
        if (init.v.length - 1 > l.t.len) this.fail('bounds', 'The text does not fit', `${text(init)} needs ${plural(init.v.length, 'character')} with the '\\0' at the end, and ${text(l.e)} has room for ${l.t.len}.`, `Write char ${text(l.e)}[] = ...; and C picks the right size.`)
        for (let k = 0; k < l.t.len; k++) this.write({ o: l.o, off: l.off + k, t: l.t.of }, { v: BigInt.asIntN(8, BigInt(init.v[k] ?? 0)) })
        return
      }
      if (init.k !== 'list') this.fail('type', `An array needs a list in { }`, `${text(l.e)} is an array.`, `For example: = {1, 2, 3};`)
      if (init.items.length > l.t.len) this.fail('bounds', 'Too many values for this array', `${text(l.e)} has room for ${l.t.len}, and the list has ${init.items.length}.`, 'Make the array bigger or remove some values.')
      init.items.forEach((it, k) => this.initialise({ o: l.o, off: l.off + k * l.t.of.size, t: l.t.of, e: l.e }, it.e))
      return this.zeroFill(l.o, l.off, l.t)
    }
    if (l.t.k === 'struct' && init.k === 'list') {
      let k = 0
      for (const it of init.items) {
        const f = it.field ? l.t.fields.find(f => f.name === it.field) : l.t.fields[k]
        if (!f) this.fail('type', it.field ? `${typeName(l.t)} has no field ${it.field}` : 'Too many values for this struct', `Its fields are ${l.t.fields.map(f => f.name).join(', ')}.`, 'Check the list.')
        this.initialise({ o: l.o, off: l.off + f.off, t: f.type, e: l.e }, it.e)
        k = l.t.fields.indexOf(f) + 1
      }
      return this.zeroFill(l.o, l.off, l.t)
    }
    const v = this.eval(init.k === 'list' ? init.items[0].e : init)
    this.line = init.line
    this.lostFraction(v, l.t, init)
    this.write(l, this.convert(v, l.t, 'store'))
  }

  // ---------- Running ----------
  run() {
    let error = null, exit = 0
    try {
      for (const g of this.globalDecls) for (const d of g.vars) this.declare(d, this.globals, 'global')
      this.notes = []
      const main = this.functions.get('main')
      if (!main?.body) this.fail('undeclared', 'There is no main function', 'Every C program starts at main, and this one has none.', 'Add int main(void) { ... return 0; }', 1)
      const r = this.enter(main, main.params.map(p => ({ t: p.type, v: isPtr(p.type) ? null : 1n })), null)
      exit = Number(BigInt.asUintN(8, r.v ?? 0n))
      this.leaks()
    } catch (e) {
      if (e?.exit !== undefined) exit = e.exit
      else if (e instanceof CError) error = e
      else if (e instanceof RangeError && /stack/i.test(e.message)) {
        try { this.tooDeep(this.frames.at(-1).fn) } catch (x) { error = x }
      } else throw e
    }
    if (error && this.frames.length) this.record(error.line, [error.title], error.at)
    if (error) error.at = error.at && { id: error.at.o.id, off: error.at.off, size: error.at.size, base: error.at.base, index: error.at.index }
    const cut = this.steps && this.tail.length ? this.tail[0].n - this.trace.at(-1).n : 0
    return { ok: !error, error, exit, warnings: this.warnings, stdout: decode(this.out), bytes: this.out, trace: [...this.trace, ...this.tail], cut: cut > 1 ? { at: this.trace.length, skipped: cut } : null }
  }
  leaks() {
    const left = this.objects.filter(o => o.kind === 'heap' && o.live)
    if (!left.length) return
    const bytes = left.reduce((n, o) => n + o.size, 0)
    const lines = [...new Set(left.map(o => o.line))]
    this.warn('leak', `${plural(bytes, 'byte')} never freed`, `The program ended while memory from line ${lines.slice(0, 3).join(', ')} was still reserved. A short program gets away with it, but one that runs for days slowly fills up the computer.`, 'Call free once for every malloc, when you no longer need the memory.', lines[0])
  }
}
const close = (a, b) => {
  if (Math.abs(a.length - b.length) > 1 || a.length < 4) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
}
export const decode = bytes => new TextDecoder().decode(new Uint8Array(bytes))

/** Parses and runs a program. Never throws for a mistake in the student's code. */
export function runC(src, input = '') {
  try {
    return new Machine(src, input).run()
  } catch (e) {
    if (e instanceof CError) return { ok: false, error: e, exit: 1, warnings: [], stdout: '', bytes: [], trace: [], cut: null }
    throw e
  }
}
