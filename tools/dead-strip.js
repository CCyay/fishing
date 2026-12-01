// 清已删技能的死分支（2026-11-24 工程债第 5 项）。只动两种「一定进不去 / 一定为假」的形状：
//   A. if (…条件…) { … }，条件是纯 && 链（顶层没有 ||），其中有一项是 hasTrigger(x, SK_已删)（前面不是 !）→ 整块删
//      （块后面紧跟 else 的不动 —— 那要把 else 分支提上来，留给人看；前面是 else 的连 else 一起删）
//   B. || 链里单独一项 hasTrigger(x, SK_已删)（前后都是 || / 括号 / 逗号 / 分号）→ 删这一项
// 其余用到已删 SK 的地方只列出来（三元、取反、模板、函数参数…），不改。
//   node tools/dead-strip.js <文件> [--write]
// SK_已删 = draw-skills.uts 里 skillIndexOf 指向的 key 不在 DRAW_SKILLS（值是 −1）
const fs = require('fs')
const path = require('path')
const file = process.argv[2]
const WRITE = process.argv.includes('--write')
const DIR = path.join(__dirname, '..', 'pages', 'examples', 'blackjack')
const ds = fs.readFileSync(path.join(DIR, 'draw-skills.uts'), 'utf8')
const dsA = ds.indexOf('export const DRAW_SKILLS')
const dsB = Math.min(ds.indexOf('export const DEAD_SKILLS', dsA), ds.indexOf('export const SPECIAL_SKILLS', dsA))
const live = new Set([...ds.slice(dsA, dsB).replace(/\/\/[^\n]*/g, '').matchAll(/key: '([a-z0-9]+)'/g)].map(function (m) { return m[1] }))
const DEAD = new Set([...ds.matchAll(/export const (SK_[A-Z0-9_]+) : number = skillIndexOf\('([a-z0-9]+)'\)/g)].filter(function (m) { return !live.has(m[2]) }).map(function (m) { return m[1] }))

const src = fs.readFileSync(file, 'utf8')
const EOL = src.includes('\r\n') ? '\r\n' : '\n'
const text = src.split('\r\n').join('\n')
const isPage = file.endsWith('.uvue')
const sm = isPage ? text.match(/(<script[^>]*>)([\s\S]*?)(<\/script>)/) : null
const codeStart = isPage ? sm.index + sm[1].length : 0
const code = isPage ? sm[2] : text
// 词法（只要 id / 标点 / 字符串跳过，带偏移和括号层）
const toks = []
{
  let i = 0
  const n = code.length
  while (i < n) {
    const c = code[i]
    if (c === '/' && code[i + 1] === '/') { while (i < n && code[i] !== '\n') i++; continue }
    if (c === '/' && code[i + 1] === '*') { i += 2; while (i < n && !(code[i] === '*' && code[i + 1] === '/')) i++; i += 2; continue }
    if (c === '\'' || c === '"' || c === '`') { const q = c, a = i; i++; while (i < n && code[i] !== q) { if (code[i] === '\\') i++; i++ } i++; toks.push({ t: 's', v: '', a, b: i }); continue }
    if (/[A-Za-z_$]/.test(c)) { let j = i; while (j < n && /[\w$]/.test(code[j])) j++; toks.push({ t: 'id', v: code.slice(i, j), a: i, b: j }); i = j; continue }
    if (/[0-9]/.test(c)) { let j = i; while (j < n && /[\w.]/.test(code[j])) j++; toks.push({ t: 'n', v: '', a: i, b: j }); i = j; continue }
    if (/\s/.test(c)) { i++; continue }
    const two = code.slice(i, i + 2)
    if (two === '&&' || two === '||') { toks.push({ t: 'p', v: two, a: i, b: i + 2 }); i += 2; continue }
    toks.push({ t: 'p', v: c, a: i, b: i + 1 }); i++
  }
}
function match(k) { // 从开括号找配对的闭括号
  const open = toks[k].v, close = open === '(' ? ')' : open === '{' ? '}' : ']'
  let d = 0
  for (let q = k; q < toks.length; q++) { if (toks[q].v === open) d++; else if (toks[q].v === close) { d--; if (d === 0) return q } }
  return -1
}
// hasTrigger(x, SK_已删) 调用：返回 [起, 止] 记号下标
function deadCallAt(k) {
  if (toks[k].v !== 'hasTrigger' || !toks[k + 1] || toks[k + 1].v !== '(') return null
  const e = match(k + 1)
  for (let q = k + 2; q < e; q++) if (toks[q].t === 'id' && DEAD.has(toks[q].v)) return [k, e]
  return null
}
const edits = [] // {a, b, s, why}
const handled = new Set() // 被 A / B 处理掉的 SK 记号下标
// ---- A ----
for (let k = 0; k < toks.length; k++) {
  if (toks[k].v !== 'if' || !toks[k + 1] || toks[k + 1].v !== '(') continue
  const ce = match(k + 1)
  // 条件：顶层没有 ||，有一项是死调用
  let topOr = false, deadHit = false
  let d = 0
  for (let q = k + 2; q < ce; q++) {
    const v = toks[q].v
    if (v === '(' || v === '[' || v === '{') d++
    else if (v === ')' || v === ']' || v === '}') d--
    else if (d === 0 && v === '||') topOr = true
    else if (d === 0 && v === '?') topOr = true
    if (d === 0 && toks[q].v === 'hasTrigger' && deadCallAt(q) && toks[q - 1].v !== '!') deadHit = true
  }
  if (topOr || !deadHit) continue
  if (!toks[ce + 1] || toks[ce + 1].v !== '{') continue
  const be = match(ce + 1)
  if (toks[be + 1] && toks[be + 1].v === 'else') continue
  let from = k
  if (toks[k - 1] && toks[k - 1].v === 'else') from = k - 1
  // 删整行：从这一行行首（含前面的空白）到块结束那一行的换行
  let a = code.lastIndexOf('\n', toks[from].a - 1) + 1
  if (code.slice(a, toks[from].a).trim() !== '') a = toks[from].a
  let b = code.indexOf('\n', toks[be].b)
  b = b < 0 ? toks[be].b : (code.slice(toks[be].b, b).trim() === '' ? b + 1 : toks[be].b)
  edits.push({ a, b, s: '', why: 'A ' + (code.slice(toks[k].a, toks[ce].b).replace(/\s+/g, ' ').slice(0, 90)) })
  for (let q = k; q <= be; q++) handled.add(q)
  k = be
}
// ---- B ----
for (let k = 0; k < toks.length; k++) {
  if (handled.has(k)) continue
  const dc = deadCallAt(k)
  if (!dc) continue
  const [s, e] = dc
  const pv = toks[s - 1], nx = toks[e + 1]
  const okEnd = function (t) { return t && (t.v === ')' || t.v === ',' || t.v === ';' || t.v === '||' || t.v === ']' || t.v === '{') }
  if (pv && pv.v === '||' && okEnd(nx)) {
    edits.push({ a: pv.a, b: toks[e].b, s: '', why: 'B ||' + code.slice(toks[s].a, toks[e].b) })
    for (let q = s - 1; q <= e; q++) handled.add(q)
  } else if (nx && nx.v === '||' && pv && (pv.v === '(' || pv.v === '||' || pv.v === ',' || pv.v === '=' || pv.v === 'return')) {
    // 前一项：删「这一项 ||」
    edits.push({ a: toks[s].a, b: toks[e + 2] ? toks[e + 2].a : nx.b, s: '', why: 'B ' + code.slice(toks[s].a, toks[e].b) + ' ||' })
    for (let q = s; q <= e + 1; q++) handled.add(q)
  }
}
// ---- 剩下的：列出来 ----
const left = []
for (let k = 0; k < toks.length; k++) {
  if (toks[k].t !== 'id' || !DEAD.has(toks[k].v) || handled.has(k)) continue
  const ln = code.slice(0, toks[k].a).split('\n').length + (isPage ? text.slice(0, codeStart).split('\n').length - 1 : 0)
  const lineText = code.slice(code.lastIndexOf('\n', toks[k].a) + 1, code.indexOf('\n', toks[k].a)).trim()
  left.push(ln + ': ' + lineText.slice(0, 140))
}
let tplLeft = 0
if (isPage) { const tpl = text.slice(0, text.indexOf('<script')); for (const d of DEAD) tplLeft += (tpl.match(new RegExp('\\b' + d + '\\b', 'g')) || []).length }
edits.sort(function (x, y) { return x.a - y.a })
// 重叠的去掉（A 已经吃掉的范围里不该有 B，保险）
const clean = []
for (const e of edits) { if (clean.length && e.a < clean[clean.length - 1].b) continue; clean.push(e) }
console.log(path.basename(file) + '：A 整块 ' + clean.filter(e => e.why[0] === 'A').length + ' · B 条件项 ' + clean.filter(e => e.why[0] === 'B').length + ' · 剩下没动 ' + left.length + ' 处（script）' + (isPage ? ' + 模板 ' + tplLeft + ' 处' : ''))
if (process.argv.includes('--list')) { for (const e of clean) console.log('  ' + e.why); for (const l of left) console.log('  剩：' + l) }
if (WRITE) {
  let out = code
  for (let i = clean.length - 1; i >= 0; i--) out = out.slice(0, clean[i].a) + clean[i].s + out.slice(clean[i].b)
  const full = isPage ? text.slice(0, codeStart) + out + text.slice(codeStart + code.length) : out
  fs.writeFileSync(file, full.split('\n').join(EOL))
  console.log('  已写回（少了 ' + (code.split('\n').length - out.split('\n').length) + ' 行）')
}
