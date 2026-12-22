# whycrash

Paste a C program that crashes. See its memory at the moment it broke, and what to change.

**Try it: https://shashvatmalik.github.io/whycrash/**

![A linked list is used after free. The freed node is crossed out in red and the pointer still leads to it.](docs/list.png)

A first C course is full of `Segmentation fault (core dumped)`, which says nothing about the cause. I am a teaching assistant for a first-year course and wanted something to point students to. This page names the mistake, shows the line, draws the memory, and lets you step backwards to where it started.

## What it explains

- an index past the end or below 0, in arrays, matrices and `malloc` blocks
- text that does not fit, or has no `'\0'` at the end
- NULL pointers, and the line where the pointer became NULL
- memory used after `free`, freed twice, or never freed
- a pointer to a local variable of a function that has returned
- recursion that never stops, loops that never end
- `scanf` without `&`, and `%` codes that do not match
- variables without a value, whole-number division, `=` in place of `==`, a stray `;` after `for`

## How it works

It does not compile anything. `src/parser.js` turns C into a tree and `src/interp.js` walks it. Memory is a set of separate objects, and a pointer is an object plus an offset. A real machine only sees an address, so `a[5]` on a 5-element array quietly reads its neighbour. Here the pointer still knows it belongs to `a`, so the tool can say what went wrong.

Every step is recorded, which is why you can go back. `draw.js` turns one step into boxes and arrows. There is no server, no build step and no dependency.

## How I know the answers are right

- 14 ordinary programs (lists, trees, matrices, strings, recursion) must print exactly what gcc's version prints.
- 20 programs with one mistake each must stop on the marked line for the marked reason. gcc's AddressSanitizer or UBSan has to report the same line.
- `test/fuzz.mjs` compares random arithmetic with gcc. It found three bugs that the other tests had missed, such as the type of `c ? int : unsigned`.
- About 2,000 randomly damaged programs must each get an explanation, and never break the tool.

```
node --test
node test/fuzz.mjs 50
```

You need Node 22, and gcc for the comparisons.

## Limits

- It covers first-year C. There is no `goto`, `union`, function pointers, files or threads.
- It stops at 200,000 steps.
- Where C leaves the order of evaluation open, it goes left to right and warns you. gcc may do it differently.
- The fix it suggests is the usual one. It can't know what you meant to write.

I built this with an AI assistant. The tests above are how I check it.

MIT licence. The fonts are Spline Sans and Spline Sans Mono, under the SIL Open Font License.
