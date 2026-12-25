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
  { family: 'RichFont', style: 'Light' },
  { family: 'RichFont', style: 'Regular' },
  { family: 'RichFont', style: 'Italic' },
  { family: 'RichFont', style: 'Medium' },
  { family: 'RichFont', style: 'Medium Italic' },
  { family: 'RichFont', style: 'Semibold' },
  { family: 'RichFont', style: 'Bold' },
  { family: 'RichFont', style: 'Bold Italic' },
  { family: 'RichFont', style: 'Black' },
  { family: 'WeightedItalicFont', style: 'Regular' },
  { family: 'WeightedItalicFont', style: 'Bold' },
  { family: 'WeightedItalicFont', style: 'Bold Italic' },
  // 模拟本机 Arial：同字重还有 Narrow 字宽变体，字母序会排在 Regular 前面。
  { family: 'WidthFont', style: 'Regular' },
  { family: 'WidthFont', style: 'Italic' },
  { family: 'WidthFont', style: 'Narrow' },
  { family: 'WidthFont', style: 'Narrow Italic' },
  { family: 'WidthFont', style: 'Bold' },
  { family: 'WidthFont', style: 'Bold Italic' },
  { family: 'WidthFont', style: 'Narrow Bold' },
  { family: 'WidthFont', style: 'Narrow Bold Italic' },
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
  // 选定基础 face 后：加粗尝试使用更重一级的真实 face；就绪前用 YaHei 内置保底样式表。
  css = box.bubbleFontCssOf('', 'Regular', true, false, 400)
  assert.deepEqual(plain(css), { family: '"Microsoft YaHei",sans-serif', weight: 700, italic: false, fontStyle: 'normal' })
  css = box.bubbleFontCssOf('', 'Light', true, false, 400)
  assert.equal(css.weight, 400, 'Light + 加粗 → 更重一级的 Regular')
  css = box.bubbleFontCssOf('', 'Bold', true, false, 400)
  assert.equal(css.weight, 700, '已是最重的 Bold：旧版加粗不改变/不降低字重')
  css = box.bubbleFontCssOf('', 'Bold', false, false, 400)
  assert.equal(css.weight, 700)
  css = box.bubbleFontCssOf('', 'Bold Italic', false, false, 400)
  assert.equal(css.weight, 700)
  assert.equal(css.italic, true)
  // 余额模块旧默认 800 保留；但新模块显式 Regular 时统一为 400
  assert.equal(box.bubbleFontCssOf('', '', false, false, 800).weight, 800)
  assert.equal(box.bubbleFontCssOf('', '', true, false, 800).weight, 900)
  assert.equal(box.bubbleFontCssOf('', 'Regular', false, false, 800).weight, 400)
  assert.equal(box.bubbleFontCssOf('', 'Regular', true, false, 800).weight, 700)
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

// —— 换字体后的“样式”栏标签必须立即按新字体决定，不沿用旧字体的无/旧样式 ——
{
  const choice = (family, raw) => {
    const c = box.bubbleFontStyleChoice(family, raw)
    return { none: c.none, name: c.name }
  }
  // 单一样式字体 A：无论旧 m.fontVariant 是空还是 Regular，都显示“无”。
  assert.deepEqual(plain(choice('Solo Font', '')), { none: true, name: '无' })
  assert.deepEqual(plain(choice('Solo Font', 'Regular')), { none: true, name: '无' })
  // 从多字重切到 A 后 setter 清空基础样式；再切到多字重 B 时必须马上是 Regular。
  const afterA = box.bubbleFontFamilyResetResult('Solo Font', 'Regular', false, 400)
  assert.deepEqual(plain(afterA), { variant: '', italic: false })
  assert.equal(choice('Solo Font', afterA.variant).none, true)
  const afterB = box.bubbleFontFamilyResetResult('RichFont', afterA.variant, false, 400)
  assert.deepEqual(plain(afterB), { variant: '', italic: false })
  assert.deepEqual(plain(choice('RichFont', afterB.variant)), { none: false, name: 'Regular' })
  // 检测结果尚未到达时暂时为“无”；同一份数据晚到后，同样的空 variant 必须是无→Regular。
  assert.deepEqual(plain(choice('MissingFamily,sans-serif', '')), { none: true, name: '无' })
  // 新家族里仍有效的显式 face 保留；旧家族遗留但不存在的名字回退为 Regular，而不是“无”。
  assert.deepEqual(plain(choice('RichFont', 'Bold Italic')), { none: false, name: 'Bold Italic' })
  assert.deepEqual(plain(choice('RichFont', 'Narrow Italic')), { none: false, name: 'Regular' })
}

// —— 加粗：在真实检测到的 styles 中选「比基础字重更重一级」；不改基础样式 ——
{
  assert.deepEqual(Array.from(box.bubbleFontVariantsFor('RichFont'), x => x.name), [
    'Light', 'Regular', 'Italic', 'Medium', 'Medium Italic', 'Semibold', 'Bold', 'Bold Italic', 'Black',
  ])
  assert.deepEqual(Array.from(box.bubbleFontVariantsFor('WeightedItalicFont'), x => x.name), ['Regular', 'Bold', 'Bold Italic'])
  const css = (family, variant, bold, italic, baseWeight = 400) => plain(box.bubbleFontCssOf(family, variant, bold, italic, baseWeight))
  // Regular 400 → Medium 500（不是旧版直接 700）；Light 300 → Regular 400
  assert.equal(css('RichFont', 'Regular', false, false).weight, 400)
  assert.equal(css('RichFont', 'Regular', true, false).weight, 500)
  assert.equal(css('RichFont', 'Light', true, false).weight, 400)
  assert.equal(css('RichFont', 'Medium', true, false).weight, 600)
  assert.equal(css('RichFont', 'Semibold', true, false).weight, 700)
  // Bold 700 → Black 900（有更重的就继续用真实更重 face）
  assert.equal(css('RichFont', 'Bold', true, false).weight, 900)
  // 基础已是最重 Black 900：旧版加粗兜底不能反而变浅
  assert.equal(css('RichFont', 'Black', true, false).weight, 900)
  // 该字体只有 Regular 一个 face：没有更重 face → 旧版 CSS 加粗 700
  assert.equal(css('Solo Font', 'Regular', true, false).weight, 700)
  // 斜体 face 上勾选加粗：仍然升到下一级字重，并保持斜体；斜体状态不丢失
  assert.deepEqual(css('RichFont', 'Italic', true, false), { family: 'RichFont', weight: 500, italic: true, fontStyle: 'italic' })
  assert.equal(css('RichFont', 'Bold Italic', true, false).weight, 900)
  // 加粗与斜体同时勾：Regular 400 + bold + italic → next weight Medium 500 + italic
  assert.deepEqual(css('RichFont', 'Regular', true, true), { family: 'RichFont', weight: 500, italic: true, fontStyle: 'italic' })
}

// —— 斜体：仅同字重有对应 Italic 才自动切换样式；跨字重的 Italic 不能借用 ——
{
  const toggle = (family, variant, checked) => plain(box.bubbleFontItalicToggleResult(family, variant, 400, checked))
  const css = (family, variant, italic, bold = false) => plain(box.bubbleFontCssOf(family, variant, bold, italic, 400))
  // Regular 400 有同字重 Italic → 勾选时样式栏自动切换为 Italic
  assert.deepEqual(toggle('RichFont', 'Regular', true), { variant: 'Italic', italic: true })
  assert.deepEqual(css('RichFont', 'Italic', false), { family: 'RichFont', weight: 400, italic: true, fontStyle: 'italic' })
  // Medium 500 有同字重 Medium Italic → 自动切换到它
  assert.deepEqual(toggle('RichFont', 'Medium', true), { variant: 'Medium Italic', italic: true })
  // Light 300 没有 Light Italic；即便存在 Italic(400)/Medium Italic(500)/Bold Italic(700) 也不能借用
  assert.deepEqual(toggle('RichFont', 'Light', true), { variant: 'Light', italic: true })
  assert.deepEqual(css('RichFont', 'Light', true), { family: 'RichFont', weight: 300, italic: true, fontStyle: 'italic' }, '无同字重 Italic → 旧版合成斜体且字重不变')
  // Semibold 600 没有同字重 Italic（尽管 Bold Italic 700 存在）→ 仍只走合成斜体，字重 600 不变
  assert.deepEqual(toggle('RichFont', 'Semibold', true), { variant: 'Semibold', italic: true })
  assert.equal(css('RichFont', 'Semibold', true).weight, 600)
  // WeightedItalicFont 只有 Bold Italic(700)，Regular 400 无同字重 Italic → 旧版斜体，weight 仍 400
  assert.deepEqual(toggle('WeightedItalicFont', 'Regular', true), { variant: 'Regular', italic: true })
  assert.deepEqual(css('WeightedItalicFont', 'Regular', true), { family: 'WeightedItalicFont', weight: 400, italic: true, fontStyle: 'italic' })
  // 原本只勾了合成斜体：取消后只去掉斜体效果、样式保持原基础 face
  assert.deepEqual(toggle('RichFont', 'Light', false), { variant: 'Light', italic: false })
  assert.deepEqual(toggle('WeightedItalicFont', 'Regular', false), { variant: 'Regular', italic: false })
  // 已选择带 Italic 的样式 → 自动勾选；取消斜体 → 自动切回同字重非 Italic（样式栏内容随之切换）
  assert.equal(box.bubbleFontItalicChecked('RichFont', 'Bold Italic', false, 400), true)
  assert.deepEqual(toggle('RichFont', 'Bold Italic', false), { variant: 'Bold', italic: false })
  assert.deepEqual(toggle('WeightedItalicFont', 'Bold Italic', false), { variant: 'Bold', italic: false })
  assert.deepEqual(toggle('RichFont', 'Medium Italic', false), { variant: 'Medium', italic: false })
  // 从非斜体样式勾选斜体，再取消 → 回到原来的样式
  assert.deepEqual(toggle('RichFont', 'Bold', true), { variant: 'Bold Italic', italic: true })
  assert.deepEqual(toggle('RichFont', 'Bold Italic', false), { variant: 'Bold', italic: false })
  // 选择具体样式的联动：带 Italic 自动勾，非 Italic 自动取消；加粗标志不是这里修改的
  assert.deepEqual(plain(box.bubbleFontStyleSelectResult('RichFont', 'Bold Italic', 400)), { variant: 'Bold Italic', italic: true })
  assert.deepEqual(plain(box.bubbleFontStyleSelectResult('RichFont', 'Italic', 400)), { variant: 'Italic', italic: true })
  assert.deepEqual(plain(box.bubbleFontStyleSelectResult('RichFont', 'Bold', 400)), { variant: 'Bold', italic: false })
  assert.deepEqual(plain(box.bubbleFontStyleSelectResult('RichFont', 'Regular', 400)), { variant: 'Regular', italic: false })
  assert.equal(box.bubbleFontItalicChecked('RichFont', 'Regular', true, 400), true, '合成斜体时勾选框仍应显示勾选')
  assert.equal(box.bubbleFontItalicChecked('RichFont', 'Regular', false, 400), false)
  // 换家族：保留斜体勾选意图；新家族默认字重有同字重 Italic 就切换，否则保持合成斜体
  assert.deepEqual(plain(box.bubbleFontFamilyResetResult('RichFont', 'Bold Italic', false, 400)), { variant: 'Italic', italic: true })
  assert.deepEqual(plain(box.bubbleFontFamilyResetResult('WeightedItalicFont', 'Italic', true, 400)), { variant: '', italic: true })
  assert.deepEqual(plain(box.bubbleFontFamilyResetResult('RichFont', 'Bold', false, 400)), { variant: '', italic: false })
  // 真实 Arial 同类字族：同字重有 Regular/Narrow 两个直立 face；斜体配对必须保持字宽，
  // 默认面也必须是 Regular 而不是排序更靠前的 Narrow。
  assert.equal(box.bubbleFontBaseFace('WidthFont', '', 400).name, 'Regular')
  assert.deepEqual(toggle('WidthFont', 'Regular', true), { variant: 'Italic', italic: true })
  assert.deepEqual(toggle('WidthFont', 'Italic', false), { variant: 'Regular', italic: false })
  assert.deepEqual(toggle('WidthFont', 'Narrow', true), { variant: 'Narrow Italic', italic: true })
  assert.deepEqual(toggle('WidthFont', 'Narrow Italic', false), { variant: 'Narrow', italic: false })
  assert.deepEqual(toggle('WidthFont', 'Bold', true), { variant: 'Bold Italic', italic: true })
  assert.deepEqual(toggle('WidthFont', 'Bold Italic', false), { variant: 'Bold', italic: false })
  assert.deepEqual(toggle('WidthFont', 'Narrow Bold', true), { variant: 'Narrow Bold Italic', italic: true })
  assert.deepEqual(toggle('WidthFont', 'Narrow Bold Italic', false), { variant: 'Narrow Bold', italic: false })
}

// —— 已加载后新的等待者立即被通知，不会重复查询 ——
let waiterCount = 0
box.refreshSystemFonts(() => { waiterCount++ })
box.refreshSystemFonts(() => { waiterCount++ })
assert.equal(waiterCount, 2)

console.log('font-style-test: 全部通过（同族多字重/斜体聚合、加粗逐级升字重、斜体同字重配对/跨字重不借用、样式与勾选框联动）')
