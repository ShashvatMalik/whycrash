import { decode, runC } from './src/interp.js'
import { draw } from './draw.js'
import { EXAMPLES } from './examples.js'

const $ = id => document.getElementById(id)
const code = $('code'), input = $('input'), slider = $('slider')
let result = null, at = 0, stale = false

// ---------- Editor ----------
const WORDS = /(\/\/.*|\/\*[\s\S]*?(?:\*\/|$))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(^[ \t]*#.*|\b(?:int|char|float|double|void|long|short|unsigned|signed|struct|typedef|enum|const|static|if|else|for|while|do|switch|case|default|break|continue|return|sizeof)\b)/gm
const safe = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
function paint() {
  let html = '', last = 0
  for (const m of code.value.matchAll(WORDS)) {
    html += safe(code.value.slice(last, m.index)) + `<span class="${m[1] ? 'c' : m[2] ? 's' : 'k'}">${safe(m[0])}</span>`
    last = m.index + m[0].length
  }
  $('paint').innerHTML = html + safe(code.value.slice(last)) + '\n'
  const lines = code.value.split('\n').length
  $('gutter').textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n') + '\n\n'
  scroll()
}
function scroll() {
  $('paint').scrollTop = $('gutter').scrollTop = code.scrollTop
  $('paint').scrollLeft = code.scrollLeft
  $('marks').style.transform = `translateY(${-code.scrollTop}px)`
}
function mark(now) {
  const rows = []
  const add = (line, cls) => rows.push(Object.assign(document.createElement('div'), { className: cls, style: `top: calc(.75rem + ${line - 1} * var(--lh))` }))
  if (!stale) {
    if (now) add(now, 'now')
    for (const w of result?.warnings ?? []) add(w.line, 'warned')
    if (result?.error) add(result.error.line, 'wrong')
  }
  $('marks').replaceChildren(...rows)
}
function showLine(line) {
  const h = parseFloat(getComputedStyle(code).lineHeight), y = (line - 1) * h
  if (y < code.scrollTop || y > code.scrollTop + code.clientHeight - 2 * h) code.scrollTop = Math.max(0, y - code.clientHeight / 2)
}

// ---------- Results ----------
const say = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text, className: cls ?? '' })
function verdict() {
  const { error, warnings, exit } = result
  const v = $('verdict')
  v.className = error ? 'bad' : ''
  const parts = error
    ? [say('h2', `Line ${error.line}: ${error.title}`), say('p', error.why), say('p', error.fix, 'fix')]
    : [say('h2', warnings.length ? 'It runs, but look at this' : 'It runs to the end without a mistake'), ...(exit ? [say('p', `main gave back ${exit}.`)] : [])]
  if (warnings.length) {
    const list = document.createElement('ul')
    for (const w of warnings.slice(0, 6)) {
      const d = document.createElement('details')
      d.open = !error && warnings.length < 3
      d.append(say('summary', `Line ${w.line}: ${w.title}`), say('p', w.why), say('p', w.fix, 'fix'))
      const li = document.createElement('li')
      li.append(d)
      list.append(li)
    }
    parts.push(list)
  }
  v.replaceChildren(...parts)
}
function show(k) {
  const { trace, error, bytes, cut } = result
  at = Math.max(0, Math.min(k, trace.length - 1))
  const step = trace[at], end = at === trace.length - 1
  slider.value = at
  $('back').disabled = at <= 0
  $('next').disabled = end
  const note = $('note')
  if (!step) {
    note.textContent = 'The program could not start, so there is no memory to show yet.'
    $('board').replaceChildren()
    mark()
    return
  }
  slider.setAttribute('aria-valuetext', `Step ${at + 1} of ${trace.length}, line ${step.line}`)
  const text = step.notes.filter(Boolean).join('; ')
  note.replaceChildren(say('b', `Step ${at + 1} of ${trace.length}${cut ? '+' : ''}, line ${step.line}`), end && error ? '. This is where it goes wrong.' : text ? `: ${text}` : '')
  if (cut && at === cut.at) note.append(`. ${cut.skipped.toLocaleString('en')} steps before this one are left out.`)
  draw($('board'), step, trace[at - 1], end ? error : null)
  mark(end && error ? 0 : step.line)
  showLine(step.line)
  const out = end ? bytes : bytes.slice(0, step.out)
  $('output').replaceChildren(out.length ? decode(out) : say('span', 'Nothing printed yet', 'none'))
}
function run() {
  try {
    result = runC(code.value, input.value)
  } catch (e) {
    console.error(e)
    $('verdict').className = 'bad'
    $('verdict').replaceChildren(say('h2', 'whycrash itself broke on this program'), say('p', 'That is a mistake in this tool and not in your code. Please open an issue on GitHub with your program.'))
    return
  }
  stale = false
  slider.max = Math.max(0, result.trace.length - 1)
  verdict()
  show(result.trace.length - 1)
  if (!result.trace.length) $('output').replaceChildren(say('span', 'Nothing printed yet', 'none'))
}

// ---------- Loading and sharing ----------
const pack = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unpack = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))
async function open(k) {
  const [, file, typed = ''] = EXAMPLES[k]
  const src = await (await fetch(`test/${file}`)).text()
  load(src.replace(/ *\/\/ here:.*$/gm, '').trimEnd(), typed)
}
function load(src, typed) {
  code.value = src
  input.value = typed
  code.scrollTop = code.scrollLeft = 0
  paint()
  run()
}
const pickList = $('example')
pickList.append(new Option('Your own program', ''), ...EXAMPLES.map(([t], k) => new Option(t, k)))
pickList.addEventListener('change', () => {
  history.replaceState(null, '', location.pathname)
  if (pickList.value !== '') open(pickList.value)
  else { code.value = ''; input.value = ''; paint(); stale = true; mark(); code.focus() }
})
$('share').addEventListener('click', async () => {
  history.replaceState(null, '', `#c=${pack(code.value)}${input.value ? `&i=${pack(input.value)}` : ''}`)
  let done = 'Link copied'
  try { await navigator.clipboard.writeText(location.href) } catch { done = 'Link is in the address bar' }
  $('share').textContent = done
  setTimeout(() => ($('share').textContent = 'Copy link'), 2000)
})
const runNow = () => {
  run()
  // On a phone the answer is below the editor.
  if (innerWidth < 960) $('verdict').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}
$('run').addEventListener('click', runNow)
$('back').addEventListener('click', () => show(at - 1))
$('next').addEventListener('click', () => show(at + 1))
slider.addEventListener('input', () => show(Number(slider.value)))
code.addEventListener('scroll', scroll)
code.addEventListener('input', () => { stale = true; pickList.value = ''; paint(); mark() })
code.addEventListener('keydown', e => {
  if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && code.dataset.leave !== '1') {
    e.preventDefault()
    document.execCommand('insertText', false, '    ')
  }
  // Esc lets the next Tab leave the editor, for people who use only the keyboard.
  code.dataset.leave = e.key === 'Escape' ? '1' : ''
})
addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runNow() } })
let wait
addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => result && !stale && show(at), 150) })

const shared = new URLSearchParams(location.hash.slice(1))
let opened = false
if (shared.get('c')) try { load(unpack(shared.get('c')), shared.get('i') ? unpack(shared.get('i')) : ''); opened = true } catch { /* a broken link opens the first example */ }
if (!opened) { pickList.value = '0'; open(0) }
document.fonts?.ready.then(() => result && !stale && show(at))
