// 把 uvue 页面 <script setup> 里的纯函数 / 纯常量 / 类型（见 pure-funcs.js 的判法）原样搬进一个 .uts 模块，页面改成 import。
//   node tools/split-funcs.js <page.uvue> <模块.uts> [--write]
// 不搬的：模板里直接用到的名字（模板调用 import 进来的函数，Android 会编成 unref(fn)(…) 调不起来 —— 2026-11-24 云打包那次）、
//   依赖了不搬的东西的项（迭代到不动点）。
// 模块需要的 import 从页面的 import 语句里照抄（同一个来源、同一个名字）。
// 2026-11-24 工程债第 4 项「拆 ap-fishing.uvue」第一阶段写的
const fs = require('fs')
const path = require('path')
const H = require('./hoist-check-lib.js')
const [pageFile, modFile] = process.argv.slice(2)
const WRITE = process.argv.includes('--write')
const A = H.analyze(pageFile)
const { items, refsOf, segRange, code, text, codeStart } = A
const EOL = A.src.includes('\r\n') ? '\r\n' : '\n'
// 模板里出现过的标识符
const tpl = text.slice(0, text.indexOf('<script'))
const tplIds = new Set((tpl.match(/[A-Za-z_$][\w$]*/g) || []))
function isStateConst(it) { return /\b(ref|computed|reactive|watch|shallowRef)\s*[<(]/.test(it.text) }
// 同目录别的 .uts 模块已经导出的名字不搬：各模块顶层名字会进同一个 index.kt，撞名会被改成 X__1（2026-11-24 FoeRole__1 那次），import 那头对不上
const taken = new Set()
for (const f of fs.readdirSync(path.dirname(pageFile)).filter(function (x) { return x.endsWith('.uts') && x !== path.basename(modFile) })) {
  const t = fs.readFileSync(path.join(path.dirname(pageFile), f), 'utf8')
  for (const mm of t.matchAll(/^export (?:const|function|type|class|let) ([A-Za-z_$][\w$]*)/gm)) taken.add(mm[1])
}
const move = new Set()
items.forEach(function (it, idx) { if (it.kind === 'type' && !tplIds.has(it.name)) move.add(idx) })
let changed = true
while (changed) {
  changed = false
  items.forEach(function (it, idx) {
    if (move.has(idx) || !it.name || it.kind === 'import' || it.kind === 'stmt' || it.kind === 'let' || it.kind === 'var') return
    if (it.kind === 'const' && isStateConst(it)) return
    // 常量只搬全大写命名的（真常量）：小写开头的 const 数组会被改元素（tookThisHand / foeSwapArmed …），那是页面状态，搬进模块会变成全局、重开一局不清零
    if (it.kind === 'const' && !/^[A-Z][A-Z0-9_]*$/.test(it.name)) return
    if (tplIds.has(it.name) || taken.has(it.name)) return
    if (refsOf(idx).every(function (d) { return move.has(d) })) { move.add(idx); changed = true }
  })
}
// 类型如果引用了不搬的东西（不会发生，但保险）就别搬
for (const idx of [...move]) if (!refsOf(idx).every(function (d) { return move.has(d) })) move.delete(idx)
// 页面 import：名字 → { 来源, 原文名 }
const imports = new Map()
items.forEach(function (it) {
  if (it.kind !== 'import') return
  const mm = it.text.match(/import\s*\{([\s\S]*?)\}\s*from\s*'([^']+)'/)
  if (!mm) return
  for (const raw of mm[1].replace(/\/\/[^\n]*/g, '').split(',')) {
    const nm = raw.trim()
    if (!nm) continue
    const parts = nm.split(/\s+as\s+/)
    imports.set(parts[parts.length - 1], { from: mm[2], orig: parts[0] })
  }
})
// 搬走的那几项里用到的 import 名字
const needImp = new Map()
for (const idx of move) {
  for (const id of (items[idx].text.match(/[A-Za-z_$][\w$]*/g) || [])) {
    const im = imports.get(id)
    if (im) { if (!needImp.has(im.from)) needImp.set(im.from, new Set()); needImp.get(im.from).add(im.orig === id ? id : im.orig + ' as ' + id) }
  }
}
const order = [...move].sort(function (a, b) { return a - b })
const names = order.map(function (i) { return items[i].name })
console.log('搬 ' + order.length + ' 项（函数 ' + order.filter(i => items[i].kind === 'function').length + ' · 常量 ' + order.filter(i => items[i].kind === 'const').length + ' · 类型 ' + order.filter(i => items[i].kind === 'type').length + '）· 模块要 import ' + [...needImp.values()].reduce((a, s) => a + s.size, 0) + ' 个名字')
if (!WRITE) { console.log(names.join(' ')); process.exit(0) }
// ---- 模块正文 ----
const modName = path.basename(modFile)
let mod = '// ' + modName + ' —— 从 ' + path.basename(pageFile) + ' 搬出来的纯函数 / 常量 / 类型（2026-11-24 工程债「拆分」第一阶段，tools/split-funcs.js 搬的）。\n'
  + '//\n// 这里只放**不碰页面状态**的东西：只用参数、局部变量、import 进来的名字、以及这个文件里的别的项。\n'
  + '// 放在 .uts 模块里的好处：Kotlin 里是顶层函数，不受 <script setup>「先声明后使用」的限制（见 tools/hoist-check.js）。\n'
  + '// ⚠ 模板里直接用到的名字**不要**搬过来（模板调 import 进来的函数，Android 会编成 unref(fn)(…) 调不起来）。\n\n'
for (const [from, set] of needImp) mod += 'import { ' + [...set].join(', ') + " } from '" + from + "'\n"
mod += '\n'
let page = code
// 从后往前删段，免得偏移乱
const ranges = order.map(function (i) { return { i, r: segRange(i) } }).sort(function (a, b) { return b.r.a - a.r.a })
const segTexts = new Map()
for (const { i, r } of ranges) { segTexts.set(i, code.slice(r.a, r.b)); page = page.slice(0, r.a) + page.slice(r.b) }
for (const i of order) {
  let seg = segTexts.get(i)
  // 去掉一层缩进（setup 里是两格）
  seg = seg.split('\n').map(function (l) { return l.startsWith('  ') ? l.slice(2) : l }).join('\n')
  const kw = items[i].kind
  seg = seg.replace(new RegExp('^(' + kw + '\\s+' + items[i].name + '\\b)', 'm'), 'export $1')
  mod += seg
}
// 页面加 import（放在 script 里第一条 import 前面）
const firstImp = items.findIndex(function (it) { return it.kind === 'import' })
const at = segRange(firstImp).a
const impLine = '  // 〔2026-11-24〕纯函数 / 常量 / 类型搬到 ' + modName + '（工程债「拆分」第一阶段）\n  import {\n' + names.map(function (n) { return '    ' + n }).join(',\n') + "\n  } from '@/pages/examples/blackjack/" + modName + "'\n"
// 段删除改变了偏移：重新找第一条 import
const firstImpPos = page.indexOf(code.slice(at, at + 40))
page = page.slice(0, firstImpPos) + impLine + page.slice(firstImpPos)
fs.writeFileSync(modFile, mod.split('\n').join(EOL))
fs.writeFileSync(pageFile, (text.slice(0, codeStart) + page + text.slice(codeStart + code.length)).split('\n').join(EOL))
console.log('已写：' + modFile + '（' + mod.split('\n').length + ' 行）· 页面少了 ' + (code.split('\n').length - page.split('\n').length) + ' 行')
