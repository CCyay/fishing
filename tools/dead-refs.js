// 列出页面里还在用的「已删技能」SK_ 常量（skillIndexOf 查不到 → −1，判它的分支永远不成立）
//   node tools/dead-refs.js [--list]
// 「已删」= DRAW_SKILLS 里没有这个 key（也不在 SPECIAL_SKILLS）。按引用处所在的顶层函数归类
const fs = require('fs')
const path = require('path')
const DIR = path.join(__dirname, '..', 'pages', 'examples', 'blackjack')
const LIST = process.argv.includes('--list')
const ds = fs.readFileSync(path.join(DIR, 'draw-skills.uts'), 'utf8')
// DEAD_SKILLS（墓碑表）夹在 DRAW_SKILLS 和 SPECIAL_SKILLS 之间，而且 DRAW_SKILLS 里的注释也写着旧表项的 key —— 截到墓碑表为止、先去注释
const dsA = ds.indexOf('export const DRAW_SKILLS')
const dsB = Math.min(ds.indexOf('export const DEAD_SKILLS', dsA), ds.indexOf('export const SPECIAL_SKILLS', dsA))
const liveTxt = ds.slice(dsA, dsB).replace(/\/\/[^\n]*/g, '')
const live = new Set([...liveTxt.matchAll(/key: '([a-z0-9]+)'/g)].map(function (m) { return m[1] }))
const sk = [...ds.matchAll(/export const (SK_[A-Z0-9_]+) : number = skillIndexOf\('([a-z0-9]+)'\)/g)]
const deadSK = sk.filter(function (m) { return !live.has(m[2]) })
console.log('SK_ 常量 ' + sk.length + ' 个，其中指向已删技能的 ' + deadSK.length + ' 个')
for (const f of ['ap-fishing.uvue', 'ap-core.uts', 'draw-levels.uvue', 'draw-skills.uvue', 'draw-duel.uvue', 'draw-save.uts', 'draw-levels.uts']) {
  const p = path.join(DIR, f)
  if (!fs.existsSync(p)) continue
  const t = fs.readFileSync(p, 'utf8')
  const rows = []
  let total = 0
  for (const m of deadSK) {
    const c = (t.match(new RegExp('\\b' + m[1] + '\\b', 'g')) || []).length
    if (c > 0) { rows.push(m[1] + '(' + m[2] + ') ' + c); total += c }
  }
  if (rows.length) console.log(f + '：' + rows.length + ' 个常量 / ' + total + ' 处' + (LIST ? '\n  ' + rows.join(' · ') : ''))
}
