// Turns C source into a syntax tree. Covers the C that first-year courses use: no unions, goto or function pointers.

export class CError extends Error {
  constructor(kind, line, title, why, fix) {
    super(title)
    Object.assign(this, { kind, line, title, why, fix })
  }
}
const syntax = (line, title, why, fix) => new CError('syntax', line, title, why, fix)

// ---------- Types ----------
const int = (name, size, signed = true) => ({ k: 'int', name, size, signed })
export const T = {
  void: { k: 'void', name: 'void', size: 0 },
  char: int('char', 1),
  uchar: int('unsigned char', 1, false),
  short: int('short', 2),
  ushort: int('unsigned short', 2, false),
  int: int('int', 4),
  uint: int('unsigned int', 4, false),
  long: int('long', 8),
  ulong: int('unsigned long', 8, false),
  longlong: int('long long', 8),
  ulonglong: int('unsigned long long', 8, false),
  float: { k: 'float', name: 'float', size: 4 },
  double: { k: 'float', name: 'double', size: 8 },
}
export const ptrTo = to => ({ k: 'ptr', to, size: 8, get name() { return typeName(this) } })
export const arrayOf = (of, len) => ({ k: 'array', of, len, size: len == null ? 0 : of.size * len })
export const align = t => (t.k === 'array' ? align(t.of) : t.k === 'struct' ? t.align : t.size || 1)

export function typeName(t) {
  if (t.k === 'ptr') return t.to.k === 'array' ? `${typeName(t.to.of)} (*)[${t.to.len}]` : typeName(t.to) + (t.to.k === 'ptr' ? '*' : ' *')
  if (t.k === 'array') {
    let dims = ''
    while (t.k === 'array') [dims, t] = [dims + `[${t.len ?? ''}]`, t.of]
    return typeName(t) + dims
  }
  return t.name
}

// ---------- Tokens ----------
const KEYWORDS = new Set('auto break case char const continue default do double else enum extern float for if int long register return short signed sizeof static struct switch typedef unsigned void volatile while'.split(' '))
const UNSUPPORTED = new Set(['goto', 'union', 'inline', '_Bool', 'restrict'])
const PUNCT = /^(?:<<=|>>=|\.\.\.|->|\+\+|--|<<|>>|<=|>=|==|!=|&&|\|\||[-+*/%&|^]=|[-+*/%&|^~!<>=?:;,.()[\]{}])/
const ESC = { n: 10, t: 9, r: 13, 0: 0, a: 7, b: 8, f: 12, v: 11, '\\': 92, "'": 39, '"': 34, '?': 63 }

function unescape(s, line) {
  const out = []
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '\\') {
      for (const b of new TextEncoder().encode(String.fromCodePoint(s.codePointAt(i)))) out.push(b)
      if (s.codePointAt(i) > 0xffff) i++
      continue
    }
    const hex = /^x([0-9a-f]+)/i.exec(s.slice(i + 1))
    const oct = /^[0-7]{1,3}/.exec(s.slice(i + 1))
    if (hex) {
      out.push(parseInt(hex[1], 16) & 255)
      i += hex[0].length
    } else if (oct) {
      out.push(parseInt(oct[0], 8) & 255)
      i += oct[0].length
    } else if (s[i + 1] in ESC) out.push(ESC[s[++i]])
    else throw syntax(line, `Unknown escape \\${s[i + 1]}`, 'A backslash inside quotes starts a special character, such as \\n for a new line.', 'Use \\\\ if you want a real backslash.')
  }
  return out
}

/** The values between the brackets of a macro call, as text, and where the call ends. */
function macroArgs(text, from, line, name) {
  const args = ['']
  let depth = 0
  for (let i = text.indexOf('(', from); i < text.length; i++) {
    const c = text[i]
    if (c === '"' || c === "'") {
      let j = i + 1
      while (j < text.length && text[j] !== c) j += text[j] === '\\' ? 2 : 1
      args[args.length - 1] += text.slice(i, j + 1)
      i = j
      continue
    }
    if (c === ')' && --depth === 0) return [args, i + 1]
    if (c === ',' && depth === 1) args.push('')
    else if (depth) args[args.length - 1] += c
    if (c === '(') depth++
  }
  throw syntax(line, `The brackets of ${name} never close`, `${name}( is opened on this line.`, 'Add the missing ).')
}

export function tokenize(src) {
  const defines = new Map()
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  // Simple #define constants are replaced as tokens; #include lines are skipped, since the library is built in.
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*#\s*(\w+)\s*(.*)$/.exec(lines[i])
    if (!m) continue
    if (m[1] === 'define') {
      const d = /^(\w+)(?:\(([\w\s,]*)\))?\s*(.*)$/.exec(m[2])
      if (d && /#/.test(d[3])) throw syntax(i + 1, '# inside a macro is not supported here', 'This tool understands constants such as #define MAX 100 and simple macros such as #define SQ(x) ((x) * (x)).', 'Write the macro as a function to try your code here.')
      if (d) defines.set(d[1], { params: d[2]?.split(',').map(p => p.trim()).filter(Boolean), text: d[3].replace(/\/\/.*|\/\*.*?\*\//g, '').trim(), line: i + 1 })
    } else if (m[1] !== 'include' && m[1] !== 'pragma') throw syntax(i + 1, `#${m[1]} is not supported here`, 'This tool understands #include and simple #define lines.', 'Remove the line to try your code here.')
    lines[i] = ''
  }
  const scan = (text, line, seen) => {
    const out = []
    let i = 0
    while (i < text.length) {
      const c = text[i]
      if (c === '\n') { line++; i++; continue }
      if (/\s/.test(c)) { i++; continue }
      if (text.startsWith('//', i)) { while (i < text.length && text[i] !== '\n') i++; continue }
      if (text.startsWith('/*', i)) {
        const end = text.indexOf('*/', i + 2)
        if (end < 0) throw syntax(line, 'A comment never ends', 'A comment that starts with /* runs until */, and there is no */ after it.', 'Add */ at the end of the comment.')
        line += text.slice(i, end).split('\n').length - 1
        i = end + 2
        continue
      }
      const rest = text.slice(i)
      let m
      if ((m = /^[A-Za-z_]\w*/.exec(rest))) {
        const w = m[0]
        i += w.length
        if (UNSUPPORTED.has(w)) throw syntax(line, `"${w}" is not supported here`, 'This tool covers the C that first-year courses use.', 'Try the part of your program that crashes without it.')
        const macro = !seen.has(w) && defines.get(w)
        if (macro?.params && /^\s*\(/.test(text.slice(i))) {
          const start = line
          const [args, end] = macroArgs(text, i, line, w)
          line += text.slice(i, end).split('\n').length - 1
          i = end
          if (args.length !== macro.params.length && !(macro.params.length === 0 && !args[0].trim())) throw syntax(start, `${w} needs ${macro.params.length} value${macro.params.length === 1 ? '' : 's'}, not ${args.length}`, `Line ${macro.line} defines it that way.`, 'Check the brackets and commas.')
          const values = args.map(a => scan(a, start, seen))
          for (const t of scan(macro.text, start, new Set([...seen, w]))) {
            const k = t.t === 'id' ? macro.params.indexOf(t.v) : -1
            out.push(...(k < 0 ? [t] : values[k]).map(t => ({ ...t, line: start })))
          }
        } else if (macro && !macro.params) out.push(...scan(defines.get(w).text, line, new Set([...seen, w])).map(t => ({ ...t, line })))
        else out.push({ t: KEYWORDS.has(w) ? 'kw' : 'id', v: w, line })
      } else if ((m = /^(?:0[xX][0-9a-fA-F]+|\d+)(?![\d.eE])[uUlL]*|^(?:\d+\.\d*|\.\d+|\d+)(?:[eE][-+]?\d+)?[fFlL]?/.exec(rest))) {
        i += m[0].length
        const isFloat = !/^0[xX]/.test(m[0]) && /[.eE]/.test(m[0])
        if (isFloat) out.push({ t: 'num', float: true, v: parseFloat(m[0]), type: /[fF]$/.test(m[0]) ? T.float : T.double, line })
        else {
          const digits = m[0].replace(/[uUlL]+$/, '')
          const v = /^0[0-7]+$/.test(digits) ? BigInt('0o' + digits.slice(1)) : BigInt(digits)
          const u = /[uU]/.test(m[0].slice(digits.length)), l = /[lL]/.test(m[0].slice(digits.length))
          out.push({ t: 'num', v, type: u ? (l || v > 0xffffffffn ? T.ulong : T.uint) : l || v > 0x7fffffffn ? T.long : T.int, line })
        }
      } else if (c === '"' || c === "'") {
        let j = i + 1
        while (j < text.length && text[j] !== c && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1
        if (text[j] !== c) throw syntax(line, c === '"' ? 'A string never ends' : 'A character never ends', `There is an opening ${c} on this line but no closing ${c}.`, `Add the missing ${c}.`)
        const bytes = unescape(text.slice(i + 1, j), line)
        if (c === '"') out.push({ t: 'str', v: bytes, line })
        else if (bytes.length !== 1) throw syntax(line, `'${text.slice(i + 1, j)}' is not a single character`, 'Single quotes hold exactly one character. Text needs double quotes.', `Write "${text.slice(i + 1, j)}" if you want text.`)
        else out.push({ t: 'num', v: BigInt.asIntN(8, BigInt(bytes[0])), type: T.int, char: true, line })
        i = j + 1
      } else if ((m = PUNCT.exec(rest))) {
        out.push({ t: 'p', v: m[0], line })
        i += m[0].length
      } else throw syntax(line, `"${c}" does not belong here`, /[“”‘’]/.test(c) ? 'These are curly quotes, which often come from copying code out of a document. C only understands straight quotes.' : 'C has no meaning for this character.', /[“”‘’]/.test(c) ? 'Type the quotes again in the editor.' : 'Remove it.')
    }
    return out
  }
  const tokens = scan(lines.join('\n'), 1, new Set())
  tokens.push({ t: 'end', v: 'the end of the file', line: lines.length })
  return tokens
}

// ---------- Parser ----------
const BINARY = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']]
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='])
const TYPE_WORDS = new Set(['void', 'char', 'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned', 'struct', 'enum', 'const', 'volatile', 'static', 'extern', 'register', 'auto'])

export function parse(src) {
  const toks = tokenize(src)
  let i = 0
  const structs = new Map()
  const enums = new Map()
  const typedefs = new Map([['size_t', T.ulong], ['FILE', T.void], ['bool', T.int]])
  const warnings = []
  const peek = (k = 0) => toks[Math.min(i + k, toks.length - 1)]
  const is = (v, k = 0) => (peek(k).t === 'p' || peek(k).t === 'kw') && peek(k).v === v
  const take = v => (is(v) ? toks[i++] : null)
  const show = t => (t.t === 'str' ? 'a string' : t.t === 'end' ? t.v : `"${t.char ? 'a character' : t.v}"`)
  function need(v, after) {
    if (is(v)) return toks[i++]
    const t = peek(), prev = toks[i - 1] ?? t
    if (v === ';') throw syntax(prev.line, 'Missing semicolon', `Line ${prev.line} should end with a semicolon, but the next thing is ${show(t)}${t.line !== prev.line ? ` on line ${t.line}` : ''}.`, `Add ; at the end of line ${prev.line}.`)
    if (v === '}') throw syntax(t.line, 'Missing closing brace }', 'The file ends, but a { is still open.', 'Match every { with a }. Indenting your code makes the missing one easy to see.')
    throw syntax(t.line, `Expected "${v}"${after ? ` ${after}` : ''} but found ${show(t)}`, 'The code does not follow the rules of C at this point.', `Check for a missing "${v}" here or just before.`)
  }
  function ident(what) {
    if (peek().t === 'id') return toks[i++]
    throw syntax(peek().line, `Expected ${what} but found ${show(peek())}`, peek().t === 'kw' ? `"${peek().v}" is a word that C keeps for itself, so it can't be used as a name.` : 'A name belongs here.', 'Check the spelling on this line.')
  }
  const startsType = (k = 0) => (peek(k).t === 'kw' && TYPE_WORDS.has(peek(k).v)) || (peek(k).t === 'id' && typedefs.has(peek(k).v))

  function baseType() {
    const words = []
    let type = null
    for (;;) {
      const t = peek()
      if (t.t === 'kw' && ['const', 'volatile', 'static', 'extern', 'register', 'auto'].includes(t.v)) i++
      else if (is('struct')) type = structType()
      else if (is('enum')) type = enumType()
      else if (t.t === 'kw' && TYPE_WORDS.has(t.v)) words.push(toks[i++].v)
      else if (!type && !words.length && t.t === 'id' && typedefs.has(t.v)) type = typedefs.get(toks[i++].v)
      else break
    }
    if (type) return type
    const u = words.includes('unsigned'), longs = words.filter(w => w === 'long').length
    if (words.includes('void')) return T.void
    if (words.includes('double')) return T.double
    if (words.includes('float')) return T.float
    if (words.includes('char')) return u ? T.uchar : T.char
    if (words.includes('short')) return u ? T.ushort : T.short
    if (longs) return u ? (longs > 1 ? T.ulonglong : T.ulong) : longs > 1 ? T.longlong : T.long
    if (words.length) return u ? T.uint : T.int
    throw syntax(peek().line, `Expected a type but found ${show(peek())}`, 'Every variable needs a type, such as int or char.', 'Check the spelling of the type.')
  }
  function structType() {
    const line = need('struct').line
    const tag = peek().t === 'id' ? toks[i++].v : `(unnamed, line ${line})`
    if (!structs.has(tag)) structs.set(tag, { k: 'struct', tag, name: `struct ${tag}`, fields: null, size: 0, align: 1 })
    const s = structs.get(tag)
    if (take('{')) {
      const fields = []
      let off = 0, al = 1
      while (!is('}')) {
        if (peek().t === 'end') need('}')
        const base = baseType()
        do {
          const d = declarator(base)
          if (d.type.k === 'struct' && !d.type.fields) throw syntax(d.line, `${d.type.name} can't contain itself`, 'A struct inside itself would need endless memory.', `Use a pointer: ${d.type.name} *${d.name};`)
          const a = align(d.type)
          off = Math.ceil(off / a) * a
          fields.push({ name: d.name, type: d.type, off })
          off += d.type.size
          al = Math.max(al, a)
        } while (take(','))
        need(';')
      }
      need('}')
      Object.assign(s, { fields, align: al, size: Math.ceil(off / al) * al })
    }
    return s
  }
  function enumType() {
    need('enum')
    if (peek().t === 'id') i++
    if (take('{')) {
      let v = 0n
      while (!is('}')) {
        const n = ident('a name')
        if (take('=')) v = constant(ternary())
        enums.set(n.v, v++)
        if (!take(',')) break
      }
      need('}')
    }
    return T.int
  }
  /** `*name[3][4]`, `name(int a)`, or no name at all in a cast or a prototype. */
  function declarator(base, nameless = false) {
    let type = base
    while (take('*')) {
      while (take('const') || take('volatile'));
      type = ptrTo(type)
    }
    if (is('(') && is('*', 1)) throw syntax(peek().line, 'Function pointers are not supported here', 'This tool covers the C that first-year courses use.', 'Call the function by its name to try your code here.')
    const name = nameless && peek().t !== 'id' ? { v: null, line: peek().line } : ident('a name')
    if (is('(') && !nameless) return { name: name.v, line: name.line, type, params: params() }
    const dims = []
    while (take('[')) {
      if (is(']')) dims.push(null)
      else dims.push(expr())
      need(']')
    }
    // A constant size becomes part of the type now; a size such as [n] is worked out when the line runs.
    const lens = dims.map(d => (d == null ? null : tryConstant(d)))
    if (dims.length && lens.every((l, k) => l != null || dims[k] == null)) {
      for (let k = dims.length - 1; k >= 0; k--) type = arrayOf(type, lens[k] == null ? null : Number(lens[k]))
      return { name: name.v, line: name.line, type }
    }
    return { name: name.v, line: name.line, type, dims: dims.length ? dims : null }
  }
  function params() {
    need('(')
    const list = []
    if (is('void') && is(')', 1)) i++
    while (!is(')')) {
      const base = baseType()
      const d = declarator(base, true)
      // An array parameter is really a pointer to its first element.
      if (d.type.k === 'array') Object.assign(d, { type: ptrTo(d.type.of), wasArray: true })
      // With variable sizes, such as int a[n][m], the row type is worked out at the call.
      if (d.dims) Object.assign(d, { type: ptrTo(d.type), rowDims: d.dims.slice(1), dims: null, wasArray: true })
      list.push(d)
      if (!take(',')) break
    }
    need(')', 'after the parameters')
    return list
  }
  function tryConstant(e) {
    try { return constant(e) } catch { return null }
  }
  function constant(e) {
    if (e.k === 'num' && typeof e.v === 'bigint') return e.v
    if (e.k === 'unary' && e.op === '-') return -constant(e.a)
    if (e.k === 'sizeof' && e.type) return BigInt(e.type.size)
    if (e.k === 'binary') {
      const a = constant(e.a), b = constant(e.b)
      if (e.op === '+') return a + b
      if (e.op === '-') return a - b
      if (e.op === '*') return a * b
      if (e.op === '/' && b) return a / b
    }
    throw syntax(e.line, 'This has to be a constant', 'The value must be known before the program runs.', 'Use a number or a #define constant.')
  }

  // ----- Expressions -----
  function expr() {
    let e = assignment()
    while (is(',')) e = { k: 'comma', line: toks[i++].line, a: e, b: assignment() }
    return e
  }
  /** i++ next to another use of i: C does not say which one happens first, so the answer changes between compilers. */
  function sameTime(parts, line) {
    const walk = (e, changed, used) => {
      if (!e || typeof e !== 'object' || e.k === 'sizeof') return
      if (e.k === 'id') used.add(e.name)
      if ((e.k === 'pre' || e.k === 'post' || e.k === 'assign') && e.a.k === 'id') changed.add(e.a.name)
      for (const x of [e.a, e.b, e.c, ...(e.args ?? [])]) walk(x, changed, used)
    }
    const seen = parts.map(p => { const c = new Set(), u = new Set(); walk(p, c, u); return [c, u] })
    for (const [k, [changed]] of seen.entries()) for (const name of changed) {
      if (!seen.some(([, used], j) => j !== k && used.has(name)) || warnings.some(w => w.kind === 'order' && w.line === line)) continue
      warnings.push(new CError('order', line, `${name} changes and is used in the same expression`, `C does not say which happens first, so the answer can differ from one compiler to another. This tool goes left to right, and gcc often does not.`, `Change ${name} on a line of its own.`))
    }
  }
  function assignment() {
    const a = ternary()
    if (peek().t === 'p' && ASSIGN.has(peek().v)) {
      const op = toks[i++]
      const b = assignment()
      sameTime([a, b], op.line)
      return { k: 'assign', op: op.v, line: op.line, a, b }
    }
    return a
  }
  function ternary() {
    const c = binary(0)
    if (!is('?')) return c
    const line = toks[i++].line
    const a = expr()
    need(':', 'in the ? : expression')
    return { k: 'cond', line, c, a, b: ternary() }
  }
  function binary(level) {
    if (level === BINARY.length) return unary()
    let a = binary(level + 1)
    while (peek().t === 'p' && BINARY[level].includes(peek().v)) {
      const op = toks[i++]
      const b = binary(level + 1)
      if (level > 1) sameTime([a, b], op.line)
      a = { k: 'binary', op: op.v, line: op.line, a, b }
    }
    return a
  }
  function unary() {
    const t = peek()
    if (t.t === 'p' && ['+', '-', '!', '~', '*', '&'].includes(t.v)) return i++, { k: 'unary', op: t.v, line: t.line, a: unary() }
    if (take('++') || take('--')) return { k: 'pre', op: t.v, line: t.line, a: unary() }
    if (take('sizeof')) {
      if (is('(') && startsType(1)) {
        i++
        const d = declarator(baseType(), true)
        need(')')
        return { k: 'sizeof', line: t.line, type: d.type }
      }
      return { k: 'sizeof', line: t.line, a: unary() }
    }
    if (is('(') && startsType(1)) {
      i++
      const d = declarator(baseType(), true)
      need(')', 'after the type')
      return { k: 'cast', line: t.line, type: d.type, a: unary() }
    }
    return postfix()
  }
  function postfix() {
    let e = primary()
    for (;;) {
      const t = peek()
      if (take('[')) {
        const b = expr()
        need(']', 'after the index')
        e = e.k === 'num' ? { k: 'index', line: t.line, a: b, b: e } : { k: 'index', line: t.line, a: e, b }
      } else if (take('(')) {
        if (e.k !== 'id') throw syntax(t.line, 'Only named functions can be called here', 'Function pointers are not supported.', 'Call the function by its name.')
        const args = []
        while (!is(')')) {
          args.push(assignment())
          if (!take(',')) break
        }
        need(')', 'after the arguments')
        sameTime(args, e.line)
        e = { k: 'call', line: e.line, name: e.name, args }
      } else if (take('.')) e = { k: 'member', line: t.line, a: e, name: ident('a field name').v }
      else if (take('->')) e = { k: 'arrow', line: t.line, a: e, name: ident('a field name').v }
      else if (take('++') || take('--')) e = { k: 'post', op: t.v, line: t.line, a: e }
      else return e
    }
  }
  function primary() {
    const t = toks[i]
    if (t.t === 'num') return i++, { k: 'num', v: t.v, type: t.type, char: t.char, line: t.line }
    if (t.t === 'str') {
      let bytes = []
      while (peek().t === 'str') bytes = bytes.concat(toks[i++].v)
      return { k: 'str', v: [...bytes, 0], line: t.line }
    }
    if (t.t === 'id') {
      i++
      if (enums.has(t.v) && !is('(')) return { k: 'num', v: enums.get(t.v), type: T.int, line: t.line }
      return { k: 'id', name: t.v, line: t.line }
    }
    if (take('(')) {
      const e = expr()
      need(')', 'to close the bracket')
      return e
    }
    throw syntax(t.line, `Expected a value but found ${show(t)}`, 'Something is missing here, such as a number, a variable or a bracket.', 'Look at this line and the one above it.')
  }

  // ----- Statements -----
  function initialiser() {
    if (!is('{')) return assignment()
    const line = toks[i++].line
    const items = []
    while (!is('}')) {
      if (take('.')) {
        const name = ident('a field name').v
        need('=')
        items.push({ field: name, e: initialiser() })
      } else items.push({ e: initialiser() })
      if (take(',')) continue
      if (!is('}') && peek().t !== 'end') throw syntax(peek().line, `Expected a comma but found ${show(peek())}`, 'The values inside { } are separated by commas.', 'Check for a missing comma just before it.')
      break
    }
    need('}')
    return { k: 'list', line, items }
  }
  function declaration() {
    const line = peek().line
    if (peek().v === 'typedef') {
      i++
      const base = baseType()
      do {
        const d = declarator(base)
        typedefs.set(d.name, d.type)
        if (d.type.k === 'struct' && d.type.name.includes('unnamed')) d.type.name = d.name
      } while (take(','))
      need(';')
      return { k: 'decl', line, vars: [] }
    }
    const isStatic = peek().v === 'static'
    const base = baseType()
    const vars = []
    if (!is(';')) {
      do {
        const d = declarator(base)
        if (take('=')) d.init = initialiser()
        if (isStatic) d.isStatic = true
        vars.push(d)
      } while (take(','))
    }
    need(';')
    return { k: 'decl', line, vars }
  }
  function condition(what) {
    need('(', `after ${what}`)
    const c = expr()
    need(')', 'after the condition')
    if (c.k === 'assign' && c.op === '=' && c.b.k === 'num')
      warnings.push(new CError('assign-in-condition', c.line, 'One = sign instead of two', `This does not compare. It stores ${c.b.char ? 'a character' : c.b.v} in the variable, so the condition is always ${Number(c.b.v) ? 'true' : 'false'}.`, 'Use == to compare.'))
    return c
  }
  /** `for (...);` and `if (...);` with the real body left behind them. */
  function body(what) {
    const semi = peek()
    const s = statement()
    if (s.k === 'empty' && (is('{') || what === 'if'))
      warnings.push(new CError('empty-body', semi.line, `A semicolon ends this ${what} too early`, `The ; right after the brackets is the whole body of the ${what}. ${what === 'if' ? 'What comes next always runs, whatever the condition says.' : 'The block below it is not part of the loop.'}`, `Remove the ; at the end of line ${semi.line}.`))
    return s
  }
  function statement() {
    const t = peek()
    if (t.t === 'end') need('}')
    if (is('{')) return block()
    if (take(';')) return { k: 'empty', line: t.line }
    if (take('if')) {
      const c = condition('if')
      const a = body('if')
      return { k: 'if', line: t.line, c, a, b: take('else') ? statement() : null }
    }
    if (take('while')) return { k: 'while', line: t.line, c: condition('while'), body: body('while') }
    if (take('do')) {
      const b = statement()
      need('while', 'after the do block')
      const c = condition('while')
      need(';')
      return { k: 'do', line: t.line, body: b, c }
    }
    if (take('for')) {
      need('(', 'after for')
      const init = startsType() ? declaration() : is(';') ? (i++, null) : simple()
      const c = is(';') ? null : expr()
      need(';')
      const step = is(')') ? null : expr()
      need(')', 'after the for')
      return { k: 'for', line: t.line, init, c, step, body: body('for') }
    }
    if (take('switch')) {
      const c = condition('switch')
      need('{')
      const cases = []
      while (!is('}')) {
        const l = peek().line
        if (take('case')) cases.push({ v: constant(ternary()), body: [], line: l })
        else if (take('default')) cases.push({ v: null, body: [], line: l })
        else {
          if (!cases.length) throw syntax(l, 'Expected "case" inside the switch', 'Every line in a switch belongs to a case.', 'Start with case 1: or default:')
          cases.at(-1).body.push(statement())
          continue
        }
        need(':', 'after the case')
      }
      need('}')
      return { k: 'switch', line: t.line, c, cases }
    }
    if (take('return')) {
      const e = is(';') ? null : expr()
      need(';')
      return { k: 'return', line: t.line, e }
    }
    if (take('break')) return need(';'), { k: 'break', line: t.line }
    if (take('continue')) return need(';'), { k: 'continue', line: t.line }
    if (t.v === 'else') throw syntax(t.line, 'This else has no if', 'An else must come straight after the body of an if.', 'Look for a ; or a } that ends the if too early.')
    if (t.v === 'case' || t.v === 'default') throw syntax(t.line, `"${t.v}" outside a switch`, 'case and default only work inside a switch.', 'Check the braces of your switch.')
    if (startsType() || t.v === 'typedef') return declaration()
    return simple()
  }
  function simple() {
    const line = peek().line
    const e = expr()
    need(';')
    return { k: 'expr', line, e }
  }
  function block() {
    const line = need('{').line
    const list = []
    while (!is('}')) list.push(statement())
    return { k: 'block', line, list, end: need('}').line }
  }

  const globals = []
  const functions = new Map()
  while (peek().t !== 'end') {
    if (peek().v === 'typedef') { declaration(); continue }
    if (!startsType()) throw syntax(peek().line, `${show(peek())} does not belong outside a function`, 'Only functions, variables, structs and #includes can stand outside a function.', is('}') ? 'There is one } too many above this line.' : 'Move it into main, or check for an extra } above it.')
    const isStatic = peek().v === 'static'
    const base = baseType()
    if (take(';')) continue
    const line = peek().line
    const vars = []
    let wasFunction = false
    do {
      const d = declarator(base)
      if (d.params) {
        if (is('{')) {
          if (functions.get(d.name)?.body) throw syntax(d.line, `${d.name} is written twice`, 'A program can have only one function with each name.', 'Remove or rename one of them.')
          functions.set(d.name, { name: d.name, line: d.line, type: d.type, params: d.params, body: block() })
          wasFunction = true
          break
        }
        if (!functions.has(d.name)) functions.set(d.name, { name: d.name, line: d.line, type: d.type, params: d.params, body: null })
        continue
      }
      if (take('=')) d.init = initialiser()
      if (isStatic) d.isStatic = true
      vars.push(d)
    } while (take(','))
    if (!wasFunction) need(';')
    if (vars.length) globals.push({ k: 'decl', line, vars })
  }
  return { globals, functions, warnings }
}
