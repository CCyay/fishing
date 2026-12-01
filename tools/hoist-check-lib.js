// uvue <script setup> 顶层项的切分 + 依赖分析（hoist-fix.js / pure-funcs.js / split-funcs.js 共用）
//   analyze(file) → { text, code, codeStart, items, refsOf(idx), lineCount(idx), segRange(idx), toks }
//   items[i] = { kind: function|const|let|var|type|import|stmt, name, from, to（记号下标）, text（这一项的源码，不含上方注释） }
const fs = require('fs')
function analyze(file) {
  const src = fs.readFileSync(file, 'utf8')
  const text = src.split('\r\n').join('\n')
  const m = text.match(/(<script[^>]*>)([\s\S]*?)(<\/script>)/)
  const codeStart = m.index + m[1].length
  const code = m[2]
  const toks = []
  let i = 0, depth = 0
  const n = code.length
  const tplStack = []
  function push(t, v, a, b) { toks.push({ t, v, a, b, depth }) }
  while (i < n) {
    const c = code[i]
    if (c === '/' && code[i + 1] === '/') { while (i < n && code[i] !== '\n') i++; continue }
    if (c === '/' && code[i + 1] === '*') { i += 2; while (i < n && !(code[i] === '*' && code[i + 1] === '/')) i++; i += 2; continue }
    if (c === '\'' || c === '"') { const q = c, a = i; i++; while (i < n && code[i] !== q) { if (code[i] === '\\') i++; i++ } i++; push('s', '', a, i); continue }
    if (c === '`') {
      const a = i; i++
      let opened = false
      while (i < n && code[i] !== '`') {
        if (code[i] === '\\') { i += 2; continue }
        if (code[i] === '$' && code[i + 1] === '{') { tplStack.push(depth); push('p', '{', i, i + 2); i += 2; depth++; opened = true; break }
        i++
      }
      if (!opened) { i++; push('s', '', a, i) }
      continue
    }
    if (c === '}' && tplStack.length && tplStack[tplStack.length - 1] === depth - 1) {
      tplStack.pop(); depth--; push('p', '}', i, i + 1); i++
      let opened = false
      while (i < n && code[i] !== '`') { if (code[i] === '\\') { i += 2; continue } if (code[i] === '$' && code[i + 1] === '{') { tplStack.push(depth); push('p', '{', i, i + 2); i += 2; depth++; opened = true; break } i++ }
      if (!opened) i++
      continue
    }
    if (/[A-Za-z_$]/.test(c)) { let j = i; while (j < n && /[\w$]/.test(code[j])) j++; push('id', code.slice(i, j), i, j); i = j; continue }
    if (/[0-9]/.test(c)) { let j = i; while (j < n && /[\w.]/.test(code[j])) j++; push('num', '', i, j); i = j; continue }
    if (c === '{' || c === '(' || c === '[') { push('p', c, i, i + 1); depth++; i++; continue }
    if (c === '}' || c === ')' || c === ']') { depth--; push('p', c, i, i + 1); i++; continue }
    if (/\s/.test(c)) { i++; continue }
    push('p', c, i, i + 1); i++
  }
  for (let k = 0; k < toks.length; k++) toks[k].prevDot = k > 0 && toks[k - 1].t === 'p' && toks[k - 1].v === '.'
  const LIFE = /^(onLoad|onShow|onHide|onUnload|onReady|onMounted|onUnmounted|onBeforeUnmount|onBackPress|watch|watchEffect|onPageScroll|defineExpose|onResize)$/
  const items = []
  let cur = null
  for (let k = 0; k < toks.length; k++) {
    const tk = toks[k]
    const isDecl = tk.depth === 0 && tk.t === 'id' && (tk.v === 'function' || tk.v === 'const' || tk.v === 'let' || tk.v === 'var' || tk.v === 'import' || (tk.v === 'type' && toks[k + 1] && toks[k + 1].t === 'id' && toks[k + 2] && toks[k + 2].v === '='))
    const isLife = !isDecl && tk.depth === 0 && tk.t === 'id' && LIFE.test(tk.v) && !(toks[k - 1] && toks[k - 1].v === '=') && toks[k + 1] && toks[k + 1].v === '('
    if (isDecl || isLife) {
      const nm = isDecl && tk.v !== 'import' && toks[k + 1] && toks[k + 1].t === 'id' ? toks[k + 1].v : null
      cur = { kind: isLife ? 'stmt' : tk.v, name: nm, from: k, to: k }
      items.push(cur)
    }
    if (cur) cur.to = k
  }
  const lines = code.split('\n')
  const lineStart = []
  { let p = 0; for (const l of lines) { lineStart.push(p); p += l.length + 1 } }
  function lineOf(pos) { let lo = 0, hi = lineStart.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStart[mid] <= pos) lo = mid; else hi = mid - 1 } return lo }
  for (const it of items) it.text = code.slice(toks[it.from].a, toks[it.to].b)
  const declAt = new Map()
  items.forEach(function (it, idx) { if (it.name && !declAt.has(it.name)) declAt.set(it.name, idx) })
  const refCache = new Map()
  function refsOf(idx) {
    if (refCache.has(idx)) return refCache.get(idx)
    const it = items[idx]
    const out = new Set()
    for (let k = it.from; k <= it.to; k++) {
      const tk = toks[k]
      if (tk.t !== 'id' || tk.prevDot || k === it.from + 1) continue
      const d = declAt.get(tk.v)
      if (d === undefined || d === idx || items[d].kind === 'import') continue
      const nx = toks[k + 1], pv = toks[k - 1]
      if (nx && nx.v === ':' && pv && (pv.v === '{' || pv.v === ',')) continue
      out.add(d)
    }
    const arr = [...out]
    refCache.set(idx, arr)
    return arr
  }
  // 段：这一项连同上方紧挨着的注释 / 空行
  function segStartLine(idx) {
    let ln = lineOf(toks[items[idx].from].a)
    const prevEnd = idx > 0 ? lineOf(toks[items[idx - 1].to].b - 1) : -1
    while (ln - 1 > prevEnd && /^\s*(\/\/.*)?$/.test(lines[ln - 1])) ln--
    while (ln < lineOf(toks[items[idx].from].a) && /^\s*$/.test(lines[ln])) ln++
    return ln
  }
  const segStart = items.map(function (_, k) { return segStartLine(k) })
  function segRange(idx) {
    const a = lineStart[segStart[idx]]
    const b = idx + 1 < items.length ? lineStart[segStart[idx + 1]] : code.length
    return { a, b }
  }
  function lineCount(idx) { const r = segRange(idx); return code.slice(r.a, r.b).split('\n').length - 1 }
  return { src, text, code, codeStart, items, refsOf, lineCount, segRange, toks, lineOf }
}
module.exports = { analyze }
