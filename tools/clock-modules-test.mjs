/**
 * 本地时间模块的行为测试。直接读取 assets/whale-widget.js 中带边界注释的
 * 本地时间模块代码，在 Node vm 里运行纯函数，不启动浏览器，也不需要 DSH。
 *
 * 运行：node tools/clock-modules-test.mjs
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const asset = fileURLToPath(new URL('../assets/whale-widget.js', import.meta.url))
const source = fs.readFileSync(asset, 'utf8')
const start = source.indexOf('  // ===== 本地时间模块')
const end = source.indexOf('\nfunction bubbleModuleSummary', start)
assert.ok(start > 0 && end > start, 'whale-widget.js 中找不到本地时间模块边界')
const box = {
  state: { peakHolidays: [] },
  console,
  setInterval: () => 1,
  clearInterval: () => {},
}
vm.createContext(box)
vm.runInContext(source.slice(start, end), box, { filename: 'whale-widget.clock-modules.js' })

const TEAL = '#009999'
const plain = value => JSON.parse(JSON.stringify(value))
const at = iso => new Date(iso).getTime()
const snapshot = (iso, holidays = box.BUBBLE_CLOCK_FALLBACK_HOLIDAYS) => box.bubbleClockSnapshot(at(iso), holidays)

// —— 与用户三张样例图逐字核对：日期、干支、农历、时间、星期与高亮行 ——
{
  const s = snapshot('2026-12-24T19:50:00+08:00')
  assert.deepEqual(plain(s.values), {
    clockDate: '2026/12/24', clockGanzhi: '丙午-庚子-壬申', clockLunar: '十一月十六日',
    clockTime: '19:50', clockWeekday: '星期四|木曜日',
  })
  assert.deepEqual(plain(s.accents), { clockDate: false, clockGanzhi: false, clockLunar: false, clockTime: true, clockWeekday: false })
}
{
  const s = snapshot('2026-12-26T16:50:00+08:00')
  assert.deepEqual(plain(s.values), {
    clockDate: '2026/12/26', clockGanzhi: '丙午-庚子-甲戌', clockLunar: '十一月十八日',
    clockTime: '16:50', clockWeekday: '星期六|土曜日',
  })
  assert.deepEqual(plain(s.accents), { clockDate: false, clockGanzhi: false, clockLunar: false, clockTime: false, clockWeekday: true })
}
{
  const s = snapshot('2027-01-01T16:50:00+08:00')
  assert.deepEqual(plain(s.values), {
    clockDate: '2027/01/01', clockGanzhi: '丙午-庚子-庚辰', clockLunar: '十一月廿四日',
    clockTime: '16:50', clockWeekday: '星期五|金曜日',
  })
  assert.deepEqual(plain(s.accents), { clockDate: true, clockGanzhi: false, clockLunar: false, clockTime: false, clockWeekday: false })
}

// —— 工作日峰谷边界（北京时间）：[09:00,12:00) 与 [14:00,18:00) 为高峰，其余为空闲 ——
for (const [time, timeAccent] of [
  ['08:59', true], ['09:00', false], ['11:59', false], ['12:00', true],
  ['13:59', true], ['14:00', false], ['17:59', false], ['18:00', true],
]) {
  const s = snapshot('2026-12-24T' + time + ':00+08:00')
  assert.equal(s.accents.clockTime, timeAccent, 'time accent at ' + time)
  assert.equal(s.accents.clockWeekday, false)
  assert.equal(s.accents.clockDate, false)
}

// —— 周末全天不把时间/日期行染色；只有星期行 ——
{
  const s = snapshot('2026-12-26T10:00:00+08:00')
  assert.deepEqual(plain(s.accents), { clockDate: false, clockGanzhi: false, clockLunar: false, clockTime: false, clockWeekday: true })
}

// —— 法定节假日：日期行，而不是时间行；更新到 2028 的列表也从同一个入口生效 ——
{
  const s = snapshot('2028-01-03T10:00:00+08:00', ['2028-01-03'])
  assert.equal(s.isHoliday, true)
  assert.equal(s.accents.clockDate, true)
  assert.equal(s.accents.clockTime, false)
  assert.equal(s.accents.clockWeekday, false)
  const notHoliday = snapshot('2028-01-03T10:00:00+08:00', [])
  assert.equal(notHoliday.accents.clockDate, false)
  assert.equal(notHoliday.accents.clockTime, false)
}
{
  // 调休上班的周末仍按周末高亮（与 DeepSeek/插件现有谷价规则一致）。
  const s = snapshot('2026-02-14T10:00:00+08:00')
  assert.equal(s.accents.clockWeekday, true)
  assert.equal(s.accents.clockTime, false)
}

// —— 离线内置节假日与宿主 2026/2027 常量一致（62 个放假日） ——
assert.equal(box.BUBBLE_CLOCK_FALLBACK_HOLIDAYS.length, 62)
assert.ok(box.BUBBLE_CLOCK_FALLBACK_HOLIDAYS.includes('2026-02-23'))
assert.ok(box.BUBBLE_CLOCK_FALLBACK_HOLIDAYS.includes('2027-10-07'))
assert.ok(!box.BUBBLE_CLOCK_FALLBACK_HOLIDAYS.includes('2027-10-08'))

// —— 模块默认值、模板、状态对接 ——
assert.deepEqual(plain(box.bubbleClockNewModule('clockDate')), {
  type: 'clockDate', tpl: '{date}', size: 4, bold: true, color: '#000000', autoIdleColor: true,
})
assert.equal(box.bubbleClockNewModule('clockGanzhi').autoIdleColor, undefined)
assert.equal(box.bubbleClockNewModule('clockTime').size, 7)
assert.equal(box.bubbleClockRowText({ type: 'clockDate', tpl: '今天是 {date}' }, at('2027-01-01T16:50:00+08:00')), '今天是 2027/01/01')
assert.equal(box.bubbleClockRowText({ type: 'clockTime', tpl: '' }, at('2026-12-24T19:50:00+08:00')), '19:50')
box.state.peakHolidays = ['2028-01-03']
assert.equal(box.bubbleClockRowText({ type: 'clockDate', tpl: '' }, at('2028-01-03T10:00:00+08:00')), '2028/01/03')
assert.equal(box.bubbleClockSnapshot(at('2028-01-03T10:00:00+08:00'), box.bubbleClockHolidayList()).accents.clockDate, true)

// —— 分类说明与面板标签 ——
assert.equal(box.BUBBLE_CLOCK_META.clockDate.label, '公历日期')
assert.equal(box.BUBBLE_CLOCK_META.clockGanzhi.label, '干支记日')
assert.equal(box.BUBBLE_CLOCK_META.clockLunar.label, '农历日期')
assert.equal(box.BUBBLE_CLOCK_META.clockTime.label, '北京时间')
assert.equal(box.BUBBLE_CLOCK_META.clockWeekday.label, '星期')
for (const type of Object.keys(box.BUBBLE_CLOCK_META)) assert.equal(box.bubbleClockCanAccent(type), type === 'clockDate' || type === 'clockTime' || type === 'clockWeekday')
assert.equal(box.BUBBLE_CLOCK_IDLE_COLOR, TEAL)

console.log('clock-modules-test: 全部通过（样例图 3 组、峰谷边界 8 个、模板与缓存对接）')
