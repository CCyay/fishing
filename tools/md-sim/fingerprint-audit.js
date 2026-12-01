// 给 fingerprint.js 的「重存基准前逐条核」帮忙：把每个报红函数的**旧版（基准那次提交）**和**现在**的正文对出来，
// 只列代码行的增删（注释去掉），再把新增注释里的日期标签（〔2026-11-xx …〕）摘出来 —— 一眼看出这次改动是为了哪件技能 / 哪条规则。
//
//   node fingerprint-audit.js <基准那次的提交>  [函数名…]
//   例：node fingerprint-audit.js 2649092                 全部报红的
//       node fingerprint-audit.js 2649092 catchStart       只看这一个
//
// 先自检：旧版正文的哈希必须等于 baseline.json 里存的那个，不等就说明「基准那次提交」选错了，后面的对比不可信。
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { execSync } = require('child_process')
const ROOT = path.join(__dirname, '..', '..')
const base = process.argv[2]
const only = process.argv.slice(3)
if (!base) { console.log('用法：node fingerprint-audit.js <提交> [函数名…]'); process.exit(1) }
const baseline = JSON.parse(fs.readFileSync(path.join(__dirname, 'baseline.json'), 'utf8'))

function bodyOf(text, name) {
  const at = text.indexOf('function ' + name + '(')
  if (at < 0) return null
  let i = text.indexOf('{', at)
  if (i < 0) return null
  let depth = 0, end = -1, quote = ''
  for (let k = i; k < text.length; k++) {
    const c = text[k]
    if (quote) { if (c === quote && text[k - 1] !== '\\') quote = ''; continue }
    if (c === '\'' || c === '"' || c === '`') { quote = c; continue }
    if (c === '{') depth++
    else if (c === '}') { depth--; if (depth === 0) { end = k; break } }
  }
  return end < 0 ? null : text.slice(at, end + 1)
}
function strip(code) { return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/\s+/g, '') }
function hashOf(code) { return crypto.createHash('sha1').update(strip(code)).digest('hex').slice(0, 12) }
function codeLines(body) {
  return body.split('\n').map(function (l) { return l.replace(/\/\/.*$/, '').trim() }).filter(function (l) { return l !== '' })
}
function tags(body) {
  const out = []
  const re = /〔(20\d\d-\d\d-\d\d)[^〕]{0,60}/g
  let m
  while ((m = re.exec(body))) out.push(m[0].slice(1))
  return out
}
// 最长公共子序列求行差
function diff(a, b) {
  const n = a.length, m = b.length
  const dp = []
  for (let i = 0; i <= n; i++) { dp.push(new Int32Array(m + 1)) }
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const del = [], add = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { i++; j++ } else if (dp[i + 1][j] >= dp[i][j + 1]) del.push(a[i++]); else add.push(b[j++])
  }
  while (i < n) del.push(a[i++])
  while (j < m) add.push(b[j++])
  return { del, add }
}
const oldText = {}, newText = {}
function oldOf(file) { if (!(file in oldText)) oldText[file] = execSync('git show ' + base + ':pages/examples/blackjack/' + file, { cwd: ROOT, maxBuffer: 1 << 28 }).toString().split('\r\n').join('\n'); return oldText[file] }
function newOf(file) { if (!(file in newText)) newText[file] = fs.readFileSync(path.join(ROOT, 'pages/examples/blackjack', file), 'utf8').split('\r\n').join('\n'); return newText[file] }
let bad = 0, changed = 0
for (const key of Object.keys(baseline.funcs)) {
  const [file, name] = key.split(':')
  if (only.length && only.indexOf(name) < 0) continue
  const ob = bodyOf(oldOf(file), name), nb = bodyOf(newOf(file), name)
  const oh = ob === null ? 'MISSING' : hashOf(ob)
  if (oh !== baseline.funcs[key]) { bad++; console.log('⚠ 自检不过：' + key + ' 旧版哈希 ' + oh + ' ≠ 基准 ' + baseline.funcs[key]) }
  const nh = nb === null ? 'MISSING' : hashOf(nb)
  if (nh === baseline.funcs[key]) continue
  changed++
  console.log('\n==== ' + key + (nb === null ? '（现在找不到了）' : '') + ' ====')
  if (ob && nb) {
    const d = diff(codeLines(ob), codeLines(nb))
    const oldTags = new Set(tags(ob))
    const newTags = tags(nb).filter(function (t) { return !oldTags.has(t) })
    console.log('  代码行：删 ' + d.del.length + ' / 加 ' + d.add.length)
    if (newTags.length) console.log('  新注释标签：' + [...new Set(newTags)].join(' ｜ '))
    for (const l of d.del.slice(0, 40)) console.log('  - ' + l.slice(0, 160))
    for (const l of d.add.slice(0, 60)) console.log('  + ' + l.slice(0, 160))
    if (d.add.length > 60) console.log('  …（加的还有 ' + (d.add.length - 60) + ' 行）')
  }
}
console.log('\n自检不过 ' + bad + ' 处 · 报红 ' + changed + ' 个函数')
