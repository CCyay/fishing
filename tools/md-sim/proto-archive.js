// 清私有副本前，把每个副本相对「它当初从哪个提交复制出去」的改动存成补丁（原型代码不丢，要用时 git apply / patch 回去）。
//   node proto-archive.js <副本目录名…>     例：node proto-archive.js md-sim-f2 md-sim-s
// 每个 .js：在 2026-10-20 之后改过它的提交里，挑跟副本差得最少的那个当基准，写 md-sim-archive/<副本>/code/<文件>.patch，
// 基准提交记进 md-sim-archive/<副本>/code/BASE.txt。跟正式模拟器现在完全一样的文件跳过。
// 2026-11-24 清副本时写的（工程债第 6 项）
const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')
const ROOT = path.join(__dirname, '..', '..')
const TOOLS = path.join(ROOT, 'tools')
function sh(cmd) { return execSync(cmd, { cwd: ROOT, maxBuffer: 1 << 28 }).toString() }
function norm(t) { return t.split('\r\n').join('\n') }
function lineDiffCount(a, b) {
  // 粗估差几行：按行集合对比（找基准用，够了）
  const A = a.split('\n'), B = b.split('\n')
  const cnt = new Map()
  for (const l of A) cnt.set(l, (cnt.get(l) || 0) + 1)
  let same = 0
  for (const l of B) { const c = cnt.get(l) || 0; if (c > 0) { same++; cnt.set(l, c - 1) } }
  return (A.length - same) + (B.length - same)
}
for (const dir of process.argv.slice(2)) {
  const src = path.join(TOOLS, dir)
  const outDir = path.join(TOOLS, 'md-sim-archive', dir, 'code')
  fs.mkdirSync(outDir, { recursive: true })
  const base = []
  for (const f of fs.readdirSync(src).filter(function (x) { return x.endsWith('.js') })) {
    const mine = norm(fs.readFileSync(path.join(src, f), 'utf8'))
    const mainPath = path.join(TOOLS, 'md-sim', f)
    if (fs.existsSync(mainPath) && norm(fs.readFileSync(mainPath, 'utf8')) === mine) continue
    let commits = []
    try { commits = sh('git log --since=2026-10-20 --format=%h -- tools/md-sim/' + f).trim().split('\n').filter(Boolean) } catch (e) { commits = [] }
    let best = null, bn = Infinity, bestText = ''
    for (const c of commits) {
      let t
      try { t = norm(sh('git show ' + c + ':tools/md-sim/' + f)) } catch (e) { continue }
      const n = lineDiffCount(t, mine)
      if (n < bn) { bn = n; best = c; bestText = t }
    }
    if (!best) {
      // 正式模拟器里没有这个文件（副本自己新建的）：整个文件存下来
      fs.writeFileSync(path.join(outDir, f), mine)
      base.push(f + '\t（副本独有，整份存）')
      continue
    }
    const tmpA = path.join(outDir, '.a.js'), tmpB = path.join(outDir, '.b.js')
    fs.writeFileSync(tmpA, bestText); fs.writeFileSync(tmpB, mine)
    let patch = ''
    try { patch = sh('diff -u "' + tmpA + '" "' + tmpB + '"') } catch (e) { patch = e.stdout ? e.stdout.toString() : '' }
    fs.unlinkSync(tmpA); fs.unlinkSync(tmpB)
    patch = patch.replace(/^--- .*$/m, '--- a/tools/md-sim/' + f + '\t(' + best + ')').replace(/^\+\+\+ .*$/m, '+++ b/tools/md-sim/' + f + '\t(' + dir + ')')
    fs.writeFileSync(path.join(outDir, f + '.patch'), patch)
    base.push(f + '\t基准 ' + best + '\t差 ' + bn + ' 行')
  }
  fs.writeFileSync(path.join(outDir, 'BASE.txt'), '# ' + dir + ' 的原型代码：每个补丁打在「基准」那个提交的 tools/md-sim/<文件> 上\n' + base.join('\n') + '\n')
  console.log(dir + '：' + base.length + ' 个文件 → ' + path.relative(ROOT, outDir))
}
