/**
 * 系统字体家族 / 字重 / 斜体样式的离线回归。
 * 从 whale-widget.js 取出字体解析部分，在 vm 中用假的 queryLocalFonts() 列表验证
 * 同族多 face 聚合、单 face 显示依据、默认微软雅黑 Regular 与旧加粗兼容。
 *
 * 运行：node tools/font-style-test.mjs
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const asset = fileURLToPath(new URL('../assets/whale-widget.js', import.meta.url))
const source = fs.readFileSync(asset, 'utf8')
const start = source.indexOf('// ===== 字体（家族 + 实际字重/样式）=====')
const end = source.indexOf('\nfunction bubbleRgbSelect', start)
assert.ok(start > 0 && end > start, '找不到字体解析/检测代码边界')

const fakeFonts = [
  { family: 'FakeFamily', style: 'Bold' },
  { family: 'FakeFamily', style: 'Regular' },
  { family: 'FakeFamily', style: 'Semibold' },
  { family: 'FakeFamily', style: 'Light' },
  { family: 'FakeFamily', style: 'Black' },
  { family: 'FakeFamily', style: 'Italic' },
  { family: 'Solo Font', style: 'Regular' },
  { family: 'Microsoft YaHei', style: 'Regular' },
  { family: 'Microsoft YaHei', style: 'Light' },
  { family: 'Microsoft YaHei', style: 'Bold' },
]
let resolveFonts
const fontsPromise = new Promise(resolve => { resolveFonts = resolve })
const win = { queryLocalFonts: () => fontsPromise }
const box = { window: win, console, setTimeout, clearTimeout }
vm.createContext(box)
vm.runInContext(source.slice(start, end), box, { filename: 'whale-widget.fonts.js' })
const plain = value => JSON.parse(JSON.stringify(value))

// —— 授权返回前的离线保底：默认微软雅黑有真实可选的 Light / Regular / Bold ——
assert.deepEqual(plain(box.BUBBLE_FONT_FALLBACK_STYLES['microsoft yahei']), [
  { name: 'Regular', weight: 400, italic: false },
  { name: 'Light', weight: 300, italic: false },
  { name: 'Bold', weight: 700, italic: false },
])
assert.deepEqual(Array.from(box.bubbleFontVariantsFor(''), x => x.name), ['Regular', 'Light', 'Bold'])
assert.deepEqual(Array.from(box.bubbleFontVariantsFor('"Definitely Missing Font",sans-serif')), [])

// —— 样式名 → CSS 字重/斜体；支持常见别名与 W600 数字写法 ——
for (const [style, weight, italic] of [
  ['Regular', 400, false], ['Normal', 400, false], ['Book', 400, false],
  ['Thin', 100, false], ['ExtraLight', 200, false], ['Light', 300, false],
  ['Medium', 500, false], ['Semibold', 600, false], ['SemiBold', 600, false],
  ['Bold', 700, false], ['Bold Italic', 700, true], ['Italic', 400, true],
  ['ExtraBold', 800, false], ['Black', 900, false], ['Heavy', 900, false],
  ['W600', 600, false],
]) {
  const info = box.bubbleFontVariantInfo(style)
  assert.equal(info.weight, weight, style + ' weight')
  assert.equal(info.italic, italic, style + ' italic')
  assert.equal(info.name, style)
}

// —— 统一默认字体：未设家族 → 微软雅黑；未显式选 face 时保留旧配置的 bold/italic ——
{
  let css = box.bubbleFontCssOf('', '', false, false, 400)
  assert.deepEqual(plain(css), { family: '"Microsoft YaHei",sans-serif', weight: 400, italic: false, fontStyle: 'normal' })
  css = box.bubbleFontCssOf('', '', true, false, 400)
  assert.equal(css.family, '"Microsoft YaHei",sans-serif')
  assert.equal(css.weight, 700)
  css = box.bubbleFontCssOf('"Solo Font"', '', false, true, 400)
  assert.deepEqual(plain(css), { family: '"Solo Font"', weight: 400, italic: true, fontStyle: 'italic' })
  // 显式选定 face 时该 face 的字重/斜体为准（即使旧加粗开关还是 true）
  css = box.bubbleFontCssOf('', 'Regular', true, false, 400)
  assert.deepEqual(plain(css), { family: '"Microsoft YaHei",sans-serif', weight: 400, italic: false, fontStyle: 'normal' })
  css = box.bubbleFontCssOf('', 'Light', true, false, 400)
  assert.equal(css.weight, 300)
  css = box.bubbleFontCssOf('', 'Bold', false, false, 400)
  assert.equal(css.weight, 700)
  css = box.bubbleFontCssOf('', 'Bold Italic', false, false, 400)
  assert.equal(css.weight, 700)
  assert.equal(css.italic, true)
  // 余额模块旧默认 800 保留；但新模块显式 Regular 时统一为 400
  assert.equal(box.bubbleFontCssOf('', '', false, false, 800).weight, 800)
  assert.equal(box.bubbleFontCssOf('', '', true, false, 800).weight, 900)
  assert.equal(box.bubbleFontCssOf('', 'Regular', false, false, 800).weight, 400)
}

// —— 检测结果：同族不再丢后续记录；聚合所有 style 并按字重/斜体排序 ——
let refreshed = 0
box.refreshSystemFonts(() => { refreshed++ })
assert.equal(refreshed, 0, 'Font Access 尚未返回时 UI 刷新回调应等待')
resolveFonts(fakeFonts)
await new Promise(resolve => setTimeout(resolve, 30))
assert.equal(refreshed, 1)
assert.deepEqual(plain(Array.from(box.bubbleFontVariantsFor('"FakeFamily",sans-serif'))), [
  { name: 'Light', weight: 300, italic: false },
  { name: 'Regular', weight: 400, italic: false },
  { name: 'Italic', weight: 400, italic: true },
  { name: 'Semibold', weight: 600, italic: false },
  { name: 'Bold', weight: 700, italic: false },
  { name: 'Black', weight: 900, italic: false },
])
assert.deepEqual(Array.from(box.bubbleFontVariantsFor('"Solo Font",sans-serif'), x => x.name), ['Regular'])
// 静态候选家族也使用检测到的真实 styles（不是写死的旧样式）。
assert.deepEqual(Array.from(box.bubbleFontVariantsFor('"Microsoft YaHei",sans-serif'), x => x.name), ['Light', 'Regular', 'Bold'])
// 只有一个实际 face → 样式下拉应显示“无”（UI 用 variants.length <= 1 判定）。
assert.equal(box.bubbleFontVariantsFor('"Solo Font",sans-serif').length, 1)
assert.ok(box.bubbleFontVariantsFor('"FakeFamily",sans-serif').length > 1)
assert.equal(box.bubbleFontVariantsFor('"Microsoft YaHei",sans-serif').some(x => x.weight === 300), true)

// —— 已加载后新的等待者立即被通知，不会重复查询 ——
let waiterCount = 0
box.refreshSystemFonts(() => { waiterCount++ })
box.refreshSystemFonts(() => { waiterCount++ })
assert.equal(waiterCount, 2)

console.log('font-style-test: 全部通过（同族多字重/斜体聚合、单一样式显示无依据、微软雅黑 Regular 默认与旧开关兼容）')
