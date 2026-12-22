// Turns one recorded step into boxes and arrows.
import { charText } from './src/interp.js'

const el = (cls, text, ...kids) => {
  const n = document.createElement('div')
  if (cls) n.className = cls
  if (text != null) n.textContent = text
  n.append(...kids)
  return n
}
const number = v => (Number.isInteger(v) && Math.abs(v) < 1e15 ? v.toFixed(1) : Number.isFinite(v) ? String(+v.toPrecision(7)) : String(v))

/** Which positions of a long array to show: the start, the end, and the surroundings of anything that matters. */
export function pickCells(len, busy, max = 24) {
  if (len <= max) return [...Array(len).keys()]
  const keep = new Set()
  for (let i = 0; i < 6; i++) keep.add(i)
  keep.add(len - 1)
  for (const b of busy.slice(0, 5)) for (let i = b - 2; i <= b + 2; i++) if (i >= 0 && i < len) keep.add(i)
  return [...keep].sort((a, b) => a - b)
}

export function draw(board, step, before, error) {
  const old = new Map(before?.views.map(v => [v.id, v]))
  const views = new Map(step.views.map(v => [v.id, v]))
  const spots = new Map()
  const arrows = []
  const at = error?.at
  const isChar = t => t.k === 'int' && t.size === 1

  const changed = (view, off) => {
    const a = view.cells.get(off), b = old.get(view.id)?.cells.get(off)
    if (!a || !before || !view.live) return false
    if (!b) return true
    return a.v !== b.v && !(a.v?.o && b.v?.o && a.v.o === b.v.o && a.v.off === b.v.off)
  }
  const wrong = (view, off, size) => at && at.id === view.id && at.index == null && at.off < off + size && at.off + at.size > off

  function value(view, off, t) {
    const c = view.cells.get(off)
    const n = el('v')
    spots.set(`${view.id}:${off}`, n)
    if (wrong(view, off, t.size)) n.classList.add('wrong')
    if (!c || c.t.size !== t.size) {
      if (view.zero && !c) n.textContent = t.k === 'ptr' ? '' : t.k === 'float' ? '0.0' : isChar(t) ? '\\0' : '0'
      else {
        n.classList.add('empty')
        n.textContent = '?'
        n.title = 'Never given a value'
      }
      return n
    }
    if (changed(view, off)) n.classList.add('changed')
    if (c.t.k === 'ptr') {
      if (c.v == null) {
        n.classList.add('null')
        n.title = 'NULL'
      } else if (!c.v.o) n.textContent = String(c.v.off)
      else {
        n.classList.add('dot')
        arrows.push({ from: n, to: c.v.o.id, off: c.v.off, wrong: at && at.id === c.v.o.id && !views.get(c.v.o.id)?.live })
      }
    } else if (c.t.k === 'float') n.textContent = number(c.v)
    else n.textContent = isChar(c.t) ? charText(c.v) : String(c.v)
    return n
  }
  const ghost = (label, title) => el('cell', null, Object.assign(el('v ghost', '✗'), { title }), el('i', label))

  function shape(view, off, t) {
    if (t.k === 'array') {
      const row = t.of.k === 'array' || t.of.k === 'struct'
      const n = el(row ? 'rows' : 'cells')
      const busy = [...view.cells.keys()].filter(k => k >= off && k < off + t.size && changed(view, k)).map(k => Math.floor((k - off) / t.of.size))
      const inside = at && at.id === view.id
      const bad = inside && at.base === off && at.index != null && (at.index < 0 || at.index >= t.len) ? at.index
        : inside && at.base == null && off === 0 && t.size === view.size && (at.off < 0 || at.off >= view.size) ? Math.floor(at.off / t.of.size) : null
      if (inside && bad == null) busy.unshift(Math.floor((at.off - off) / t.of.size))
      if (bad != null && bad < 0) n.append(...(row ? [el('i bad', String(bad))] : []), ghost(row ? '' : String(bad), 'Not part of the array'))
      let last = -1
      for (const k of pickCells(t.len, busy, row ? 8 : 24)) {
        if (k > last + 1) n.append(...(row ? [el('i')] : []), el('more', `${k - last - 1} more`))
        last = k
        const inner = shape(view, off + k * t.of.size, t.of)
        if (row) n.append(el('i', String(k)), inner)
        else n.append(el('cell', null, inner, el('i', String(k))))
      }
      if (bad != null && bad >= 0) {
        if (bad > t.len) n.append(...(row ? [el('i')] : []), el('more', `${bad - t.len} further`))
        if (row) n.append(el('i bad', String(bad)), ghost('', 'Not part of the array'))
        else n.append(ghost(String(bad), 'Not part of the array'))
      }
      return n
    }
    if (t.k === 'struct') {
      const n = el('fields')
      for (const f of t.fields ?? []) n.append(el('name', f.name), shape(view, off + f.off, f.type))
      spots.set(`${view.id}:${off}:whole`, n)
      return n
    }
    return value(view, off, t)
  }
  function object(view) {
    if (!view.type) return el('cells', null, el('cell', null, Object.assign(el('v empty', `${view.size} bytes`), {})))
    // A block for one struct or one number reads better without an index under it.
    const t = view.kind === 'heap' && view.type.k === 'array' && view.type.len === 1 && !(at?.id === view.id && at.off >= view.size) ? view.type.of : view.type
    if (t.k === 'array' && t.len === 0) return el('cells', null, el('cell', null, el('v empty', `${view.size} bytes`)), ...(at?.id === view.id ? [ghost('', 'Too small')] : []))
    return shape(view, 0, t)
  }
  const place = (view, node) => (spots.set(`${view.id}:box`, node), node)

  const space = el('space')
  const stack = el('column'), other = el('column')
  const frames = step.frames
  frames.forEach((f, k) => {
    if (frames.length > 8 && k > 0 && k < frames.length - 5) {
      if (k === 1) stack.append(el('skipped', `${frames.length - 6} more calls`))
      return
    }
    const box = el(k === frames.length - 1 ? 'call top' : 'call')
    const h = document.createElement('h4')
    const s = document.createElement('span')
    s.textContent = ` at line ${f.line}`
    h.append(f.name, s)
    box.append(h)
    const vars = el('vars')
    for (const id of f.vars) {
      const v = views.get(id)
      vars.append(el('name', v.name), place(v, object(v)))
    }
    if (f.vars.length) box.append(vars)
    stack.append(box)
  })
  const heading = t => Object.assign(document.createElement('h3'), { textContent: t })
  const pointed = new Set(step.views.flatMap(v => [...v.cells.values()].filter(c => c.t.k === 'ptr' && c.v?.o).map(c => c.v.o.id)))
  const gone = step.views.filter(v => !v.live)
  const groups = [
    ['Global variables', step.globals.map(id => views.get(id))],
    ['Memory from malloc', step.views.filter(v => v.kind === 'heap' && v.live)],
    ['Text in quotes', step.views.filter(v => v.kind === 'string' && (pointed.has(v.id) || v.id === at?.id))],
    ['Already given back', gone],
  ]
  for (const [title, list] of groups) {
    if (!list.length) continue
    other.append(heading(title))
    const block = v => {
      const b = el(v.live ? 'block' : 'block gone')
      const label = v.kind === 'heap' ? `${v.size} bytes, line ${v.line}` : v.kind === 'string' ? null : v.name
      if (label) b.append(el('name', label))
      b.append(place(v, object(v)))
      return b
    }
    const roots = title === 'Memory from malloc' && treeRoots(list)
    if (roots) {
      const grow = ([v, kids]) => el('tree', null, block(v), ...(kids.length ? [el('kids', null, ...kids.map(grow))] : []))
      other.append(...roots.map(grow))
      continue
    }
    const shown = list.length > 12 ? [...list.slice(0, 4), ...list.slice(-7)] : list
    shown.forEach((v, k) => {
      if (list.length > 12 && k === 4) other.append(el('skipped', `${list.length - 11} more`))
      other.append(block(v))
    })
  }
  space.append(stack)
  if (other.children.length) space.append(other)
  board.replaceChildren(space)
  if (space.scrollWidth > board.clientWidth - 24 && (board.clientWidth < 560 || space.querySelector('.tree'))) space.classList.add('narrow')
  link(space, arrows, spots, views)
  const mark = space.querySelector('.ghost, .wrong, .gone')
  if (mark) {
    const m = mark.getBoundingClientRect(), b = board.getBoundingClientRect()
    if (m.right > b.right || m.left < b.left) board.scrollLeft += m.right - b.right + 40
  }
}

/** If the blocks form a tree (some block leads to two others, and none is reached twice), the nested version of it. */
export function treeRoots(list) {
  if (list.length > 31) return null
  const ids = new Map(list.map(v => [v.id, v])), parent = new Map()
  const kids = v => [...v.cells].sort((a, b) => a[0] - b[0]).map(([, c]) => c.t.k === 'ptr' && c.v?.o && c.v.o.id).filter(id => id !== false && id != null && ids.has(id))
  let wide = false
  for (const v of list) {
    const k = kids(v)
    if (k.length > 1) wide = true
    for (const id of k) {
      if (parent.has(id) || id === v.id) return null
      parent.set(id, v.id)
    }
  }
  const roots = list.filter(v => !parent.has(v.id))
  if (!wide || !roots.length) return null
  let count = 0
  const nest = v => (count++, [v, kids(v).map(id => nest(ids.get(id)))])
  const out = roots.map(nest)
  return count === list.length ? out : null
}

const NS = 'http://www.w3.org/2000/svg'
function link(space, arrows, spots, views) {
  const svg = document.createElementNS(NS, 'svg')
  svg.innerHTML = '<defs><marker id="tip" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1 9 5 1 9" fill="none" stroke="context-stroke" stroke-width="1.8"/></marker></defs>'
  const o = space.getBoundingClientRect()
  const box = n => { const r = n.getBoundingClientRect(); return { l: r.left - o.left, r: r.right - o.left, t: r.top - o.top, b: r.bottom - o.top } }
  for (const a of arrows) {
    const past = views.get(a.to) && a.off >= views.get(a.to).size
    const target = spots.get(`${a.to}:${a.off}:whole`) ?? spots.get(`${a.to}:${a.off}`) ?? spots.get(`${a.to}:box`)
    if (!target) continue
    const f = box(a.from), t = box(target)
    const x1 = (f.l + f.r) / 2, y1 = (f.t + f.b) / 2
    const ty = Math.min(t.t + 16, (t.t + t.b) / 2)
    let d
    const down = a.from.closest('.tree')?.querySelector(':scope > .kids')?.contains(target)
    if (down) d = `M${x1} ${y1}C${x1} ${y1 + 50} ${(t.l + t.r) / 2} ${t.t - 50} ${(t.l + t.r) / 2} ${t.t - 3}`
    else if (t.l > f.r + 24) d = `M${x1} ${y1}C${x1 + 50} ${y1} ${t.l - 40} ${ty} ${t.l - 3} ${ty}`
    else if (past || t.r < f.l - 24) d = `M${x1} ${y1}C${x1 - 40} ${y1} ${t.r + 50} ${ty} ${t.r + 3} ${ty}`
    else if (Math.abs(t.t - f.t) < 30) {
      const m = (t.l + t.r) / 2
      d = `M${x1} ${y1}C${x1} ${f.t - 26} ${m} ${t.t - 26} ${m} ${t.t - 3}`
    } else {
      const side = Math.max(f.r, t.r) + 26 + Math.min(30, Math.abs(t.t - f.t) / 12)
      d = `M${x1} ${y1}C${side} ${y1} ${side} ${ty} ${t.r + 3} ${ty}`
    }
    const p = document.createElementNS(NS, 'path')
    p.setAttribute('d', d)
    p.setAttribute('fill', 'none')
    p.setAttribute('stroke', a.wrong ? 'var(--wrong)' : 'var(--ink)')
    p.setAttribute('stroke-width', a.wrong ? 2.5 : 1.75)
    p.setAttribute('marker-end', 'url(#tip)')
    svg.append(p)
  }
  space.append(svg)
}
