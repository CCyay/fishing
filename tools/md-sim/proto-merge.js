// 把私有副本里的原型并回正式模拟器：拆 unified diff 的块，按关键字挑要的块，挑完再用 patch 打。
//   node proto-merge.js list <补丁>                    列出每一块（编号 + 头几行加的内容）
//   node proto-merge.js pick <补丁> <块号,块号…> <输出>  只留这几块，写成新补丁
// 2026-11-24 清私有副本时写的（工程债第 6 项）。SK 映射那种「一整行」的块不要整块打（会冲掉正式模拟器后来加的键），手动补键
const fs = require('fs')
const [cmd, file, arg, out] = process.argv.slice(2)
const text = fs.readFileSync(file, 'utf8')
const lines = text.split('\n')
const head = []
const hunks = []
let cur = null
for (const l of lines) {
  if (l.startsWith('@@')) { cur = [l]; hunks.push(cur); continue }
  if (cur) cur.push(l); else head.push(l)
}
if (cmd === 'list') {
  hunks.forEach(function (h, i) {
    const add = h.filter(function (l) { return l.startsWith('+') }).map(function (l) { return l.slice(1).trim() }).filter(Boolean)
    const del = h.filter(function (l) { return l.startsWith('-') }).length
    console.log('#' + (i + 1) + ' 加 ' + add.length + ' 删 ' + del + ' ｜ ' + (add[0] || '').slice(0, 110))
  })
} else if (cmd === 'pick') {
  const keep = arg.split(',').map(Number)
  const outText = head.join('\n') + '\n' + keep.map(function (k) { return hunks[k - 1].join('\n') }).join('\n') + '\n'
  fs.writeFileSync(out, outText)
  console.log('留了 ' + keep.length + ' 块 → ' + out)
}
