// 找 uvue 页面 <script setup> 里「纯函数」：只用参数、局部变量、import 进来的名字、以及别的纯函数 —— 不碰页面状态（ref / let / const 状态）。
// 这些可以原样搬进 .uts 模块（Kotlin 顶层函数，不受 setup 里「先声明后使用」的限制）。
//   node tools/pure-funcs.js <page.uvue> [--list]
// 判法：顶层 function 的正文里出现的、指向**本页顶层声明**的名字，只能是 type 或别的纯函数（迭代到不动点）；
//   const 顶层常量如果初始化式只用字面量 / import / 纯函数，也算纯（可以一起搬）
const fs = require('fs')
const file = process.argv[2]
const LIST = process.argv.includes('--list')
const H = require('./hoist-check-lib.js')
const { items, refsOf, lineCount } = H.analyze(file)
const byName = new Map()
items.forEach(function (it, idx) { if (it.name) byName.set(it.name, idx) })
const pure = new Set()
// 顶层 const：初始化式里出现 ref( / computed( / reactive( 的是状态；字面量常量可能是纯
function isStateConst(it) { return it.kind !== 'function' && it.kind !== 'type' && it.kind !== 'import' && /\b(ref|computed|reactive|watch|shallowRef)\s*[<(]/.test(it.text) }
items.forEach(function (it, idx) { if (it.kind === 'type') pure.add(idx) })
let changed = true
while (changed) {
  changed = false
  items.forEach(function (it, idx) {
    if (pure.has(idx) || !it.name || it.kind === 'import' || it.kind === 'stmt') return
    if (it.kind === 'let' || it.kind === 'var') return
    if (it.kind === 'const' && isStateConst(it)) return
    const deps = refsOf(idx)
    if (deps.every(function (d) { return pure.has(d) })) { pure.add(idx); changed = true }
  })
}
const pf = [...pure].filter(function (i) { return items[i].kind === 'function' })
const pc = [...pure].filter(function (i) { return items[i].kind === 'const' })
const pt = [...pure].filter(function (i) { return items[i].kind === 'type' })
const total = items.filter(function (it) { return it.kind === 'function' }).length
const lines = [...pure].reduce(function (a, i) { return a + lineCount(i) }, 0)
console.log(file.replace(/.*[\\/]/, '') + '：纯函数 ' + pf.length + ' / ' + total + ' · 纯常量 ' + pc.length + ' · 类型 ' + pt.length + ' · 合计约 ' + lines + ' 行（含注释）')
if (LIST) for (const i of pure) console.log('  ' + items[i].kind + ' ' + items[i].name + '（' + lineCount(i) + ' 行）')
