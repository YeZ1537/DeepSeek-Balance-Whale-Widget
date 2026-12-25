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
  state: { peakHolidays: [], peakMakeupDays: [], peakStatutoryDays: [] },
  BUBBLE_DEFAULT_FONT_FAMILY: '"Microsoft YaHei",sans-serif',
  BUBBLE_DEFAULT_FONT_VARIANT: 'Regular',
  console,
  setInterval: () => 1,
  clearInterval: () => {},
}
vm.createContext(box)
vm.runInContext(source.slice(start, end), box, { filename: 'whale-widget.clock-modules.js' })

const TEAL = '#009999'
const PURPLE = '#990099'
const YAHEI = '"Microsoft YaHei",sans-serif'
const plain = value => JSON.parse(JSON.stringify(value))
const at = iso => new Date(iso).getTime()
const snapshot = (iso, holidays = box.BUBBLE_CLOCK_FALLBACK_HOLIDAYS, makeup = box.BUBBLE_CLOCK_FALLBACK_MAKEUP_DAYS, statutory = box.BUBBLE_CLOCK_FALLBACK_STATUTORY_DAYS) =>
  box.bubbleClockSnapshot(at(iso), holidays, makeup, statutory)

// —— 默认显示值与三组样例（农历去掉末尾“日”；低谷时段已包含周末/节假日）——
{
  const s = snapshot('2026-12-24T19:50:00+08:00')
  assert.deepEqual(plain(s.values), {
    clockDate: '2026/12/24', clockGanzhi: '丙午-庚子-壬申', clockLunar: '十一月十六',
    clockTime: '19:50', clockWeekday: '星期四|木曜日',
  })
  assert.deepEqual(plain(s.tokens.clockDate), { yyyy: '2026', yy: '26', mm: '12', dd: '24' })
  assert.deepEqual(plain(s.tokens.clockGanzhi), { 'ganzhi-y': '丙午', 'ganzhi-m': '庚子', 'ganzhi-d': '壬申' })
  assert.deepEqual(plain(s.tokens.clockLunar), { 'lunar-m': '十一', 'lunar-d': '十六' })
  assert.deepEqual(plain(s.tokens.clockWeekday), { week: '四', 'week-qiyao': '木', 'week-oral': '四' })
  assert.deepEqual(plain(s.accents), { clockDate: '', clockGanzhi: '', clockLunar: '', clockTime: 'idle', clockWeekday: '' })
}
{
  const s = snapshot('2026-12-26T16:50:00+08:00')
  assert.deepEqual(plain(s.values), {
    clockDate: '2026/12/26', clockGanzhi: '丙午-庚子-甲戌', clockLunar: '十一月十八',
    clockTime: '16:50', clockWeekday: '星期六|土曜日',
  })
  assert.deepEqual(plain(s.tokens.clockLunar), { 'lunar-m': '十一', 'lunar-d': '十八' })
  assert.deepEqual(plain(s.tokens.clockWeekday), { week: '六', 'week-qiyao': '土', 'week-oral': '六' })
  assert.equal(s.isLowValley, true)
  assert.deepEqual(plain(s.accents), { clockDate: '', clockGanzhi: '', clockLunar: '', clockTime: 'idle', clockWeekday: 'idle' })
}
{
  const s = snapshot('2027-01-01T16:50:00+08:00')
  assert.deepEqual(plain(s.values), {
    clockDate: '2027/01/01', clockGanzhi: '丙午-庚子-庚辰', clockLunar: '十一月廿四',
    clockTime: '16:50', clockWeekday: '星期五|金曜日',
  })
  assert.deepEqual(plain(s.tokens.clockDate), { yyyy: '2027', yy: '27', mm: '01', dd: '01' })
  assert.deepEqual(plain(s.tokens.clockLunar), { 'lunar-m': '十一', 'lunar-d': '廿四' })
  assert.deepEqual(plain(s.tokens.clockWeekday), { week: '五', 'week-qiyao': '金', 'week-oral': '五' })
  assert.equal(s.isHoliday, true)
  // 法定节假日全天都是低谷，所以日期行用空闲色，时间行也满足低谷条件。
  assert.deepEqual(plain(s.accents), { clockDate: 'idle', clockGanzhi: '', clockLunar: '', clockTime: 'idle', clockWeekday: '' })
}

// —— 工作日峰谷边界（北京时间）：[09:00,12:00) 与 [14:00,18:00) 为高峰，其余为低谷 ——
for (const [time, timeAccent] of [
  ['08:59', 'idle'], ['09:00', ''], ['11:59', ''], ['12:00', 'idle'],
  ['13:59', 'idle'], ['14:00', ''], ['17:59', ''], ['18:00', 'idle'],
]) {
  const s = snapshot('2026-12-24T' + time + ':00+08:00')
  assert.equal(s.accents.clockTime, timeAccent, 'time accent at ' + time)
  assert.equal(s.accents.clockWeekday, '')
  assert.equal(s.accents.clockDate, '')
}

// —— 周末：北京时间处于全天低谷、星期行周末；公历日期不是节假日。调班周末另有调班色。——
{
  const s = snapshot('2026-12-26T10:00:00+08:00')
  assert.deepEqual(plain(s.accents), { clockDate: '', clockGanzhi: '', clockLunar: '', clockTime: 'idle', clockWeekday: 'idle' })
  assert.equal(s.isMakeup, false)
}
for (const day of ['2026-01-04', '2026-02-14', '2026-05-09', '2026-10-10', '2027-02-14', '2027-10-09']) {
  const s = snapshot(day + 'T10:00:00+08:00')
  assert.equal(s.isMakeup, true, 'makeup weekend ' + day)
  assert.equal(s.accents.clockDate, 'makeup')
  assert.equal(s.accents.clockTime, 'idle')
  assert.equal(s.accents.clockWeekday, 'idle')
}
{
  const s = snapshot('2026-06-28T10:00:00+08:00') // 普通周日，不在调班表
  assert.equal(s.isWeekend, true)
  assert.equal(s.isMakeup, false)
  assert.equal(s.accents.clockDate, '')
  assert.equal(s.accents.clockTime, 'idle')
  assert.equal(s.accents.clockWeekday, 'idle')
}

// —— 未来年份的放假日 + 调班日从宿主下发列表生效 ——
{
  const s = snapshot('2028-01-03T10:00:00+08:00', ['2028-01-03'], [])
  assert.equal(s.isHoliday, true)
  assert.equal(s.accents.clockDate, 'idle')
  assert.equal(s.accents.clockTime, 'idle')
  const work = snapshot('2028-01-02T10:00:00+08:00', ['2028-01-03'], ['2028-01-02'])
  assert.equal(work.isMakeup, true)
  assert.equal(work.accents.clockDate, 'makeup')
  assert.equal(work.accents.clockTime, 'idle')
  const normal = snapshot('2028-01-03T10:00:00+08:00', [], [])
  assert.equal(normal.isHoliday, false)
  assert.equal(normal.accents.clockDate, '')
  assert.equal(normal.isPeak, true)
  assert.equal(normal.accents.clockTime, '')
}

// —— 离线内置表与宿主常量一致：62 个放假日、11 个调班工作日 ——
assert.equal(box.BUBBLE_CLOCK_FALLBACK_HOLIDAYS.length, 62)
assert.ok(box.BUBBLE_CLOCK_FALLBACK_HOLIDAYS.includes('2026-02-23'))
assert.ok(box.BUBBLE_CLOCK_FALLBACK_HOLIDAYS.includes('2027-10-07'))
assert.ok(!box.BUBBLE_CLOCK_FALLBACK_HOLIDAYS.includes('2027-10-08'))
assert.equal(box.BUBBLE_CLOCK_FALLBACK_MAKEUP_DAYS.length, 11)
for (const d of ['2026-01-04', '2026-02-14', '2026-02-28', '2026-05-09', '2026-09-20', '2026-10-10', '2027-01-31', '2027-02-14', '2027-05-08', '2027-09-26', '2027-10-09']) {
  assert.ok(box.BUBBLE_CLOCK_FALLBACK_MAKEUP_DAYS.includes(d), d)
  assert.equal(new Date(d + 'T12:00:00+08:00').getUTCDay() === 0 || new Date(d + 'T12:00:00+08:00').getUTCDay() === 6 || new Date(d + 'T12:00:00+08:00').getUTCDay() === 0, true, 'makeup date is weekend: ' + d)
}

// —— 农历日名：1–10 初一至初十，21–29 廿一至廿九，末尾不再带“日” ——
assert.deepEqual(Array.from(box.BUBBLE_CLOCK_LUNAR_DAYS.slice(1, 11)), ['初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十'])
assert.deepEqual(Array.from(box.BUBBLE_CLOCK_LUNAR_DAYS.slice(21, 30)), ['廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九'])
assert.equal(box.BUBBLE_CLOCK_LUNAR_DAYS.includes('二十日'), false)
{
  const newYear = box.bubbleClockLunarParts(at('2026-02-17T12:00:00+08:00'))
  assert.deepEqual({ monthToken: newYear.monthToken, dayName: newYear.dayName, text: newYear.text }, { monthToken: '正', dayName: '初一', text: '正月初一' })
  const leap = box.bubbleClockLunarParts(at('2025-07-25T12:00:00+08:00'))
  assert.deepEqual({ monthToken: leap.monthToken, dayName: leap.dayName, text: leap.text }, { monthToken: '闰六', dayName: '初一', text: '闰六月初一' })
  assert.equal(box.BUBBLE_CLOCK_LUNAR_DAYS[21], '廿一')
  assert.equal(box.BUBBLE_CLOCK_LUNAR_DAYS[29], '廿九')
  assert.equal(box.BUBBLE_CLOCK_LUNAR_DAYS[30], '三十')
}

// —— 公历日期：{yyyy}/{mm}/{dd}/{yy} 可自由组合 ——
{
  const m = { type: 'clockDate', tpl: '{yy}年{mm}月{dd}日' }
  assert.equal(box.bubbleClockRowText(m, at('2026-12-24T19:50:00+08:00')), '26年12月24日')
  m.tpl = '{yyyy}.{mm}.{dd} ({yy})'
  assert.equal(box.bubbleClockRowText(m, at('2027-01-01T16:50:00+08:00')), '2027.01.01 (27)')
  m.tpl = '{dd}/{mm}/{yy}'
  assert.equal(box.bubbleClockRowText(m, at('2027-01-01T16:50:00+08:00')), '01/01/27')
  assert.equal(box.bubbleClockRowText({ type: 'clockDate', tpl: '' }, at('2027-01-01T16:50:00+08:00')), '2027/01/01')
}

// —— 干支：三个柱可分开排版 / 省略分隔符 ——
{
  const m = { type: 'clockGanzhi', tpl: '{ganzhi-y}年 {ganzhi-m}月 {ganzhi-d}日' }
  assert.equal(box.bubbleClockRowText(m, at('2026-12-24T19:50:00+08:00')), '丙午年 庚子月 壬申日')
  m.tpl = '{ganzhi-d}'
  assert.equal(box.bubbleClockRowText(m, at('2027-01-01T16:50:00+08:00')), '庚辰')
  assert.equal(box.bubbleClockRowText({ type: 'clockGanzhi', tpl: '' }, at('2026-12-24T19:50:00+08:00')), '丙午-庚子-壬申')
}

// —— 农历：{lunar-m} 不含“月”字，模板里的“月”原样保留；默认末尾无“日” ——
{
  const m = { type: 'clockLunar', tpl: '{lunar-m}月{lunar-d}' }
  assert.equal(box.bubbleClockRowText(m, at('2026-12-24T19:50:00+08:00')), '十一月十六')
  assert.equal(m.tpl, '{lunar-m}月{lunar-d}')
  m.tpl = '农历{lunar-m}月{lunar-d}'
  assert.equal(box.bubbleClockRowText(m, at('2027-01-01T16:50:00+08:00')), '农历十一月廿四')
  m.tpl = '{lunar-d}'
  assert.equal(box.bubbleClockRowText(m, at('2026-02-17T12:00:00+08:00')), '初一')
  assert.equal(box.bubbleClockRowText({ type: 'clockLunar', tpl: '' }, at('2026-12-24T19:50:00+08:00')), '十一月十六')
}

// —— 星期：{week}=一…六/日，{week-oral}=一…六/天，{week-qiyao}=日/月/火/水/木/金/土 ——
{
  const m = { type: 'clockWeekday', tpl: '星期{week}|{week-qiyao}曜日' }
  assert.equal(box.bubbleClockRowText(m, at('2026-12-24T19:50:00+08:00')), '星期四|木曜日')
  m.tpl = '星期{week-oral}'
  assert.equal(box.bubbleClockRowText(m, at('2026-12-24T19:50:00+08:00')), '星期四')
  assert.equal(box.bubbleClockRowText(m, at('2026-12-27T12:00:00+08:00')), '星期天')
  m.tpl = '{week}|{week-oral}|{week-qiyao}曜日'
  assert.equal(box.bubbleClockRowText(m, at('2026-12-27T12:00:00+08:00')), '日|天|日曜日')
  assert.equal(box.bubbleClockRowText(m, at('2026-12-26T12:00:00+08:00')), '六|六|土曜日')
  m.tpl = '星期{week}|{week-qiyao}曜日'
  assert.equal(box.bubbleClockRowText(m, at('2026-12-27T12:00:00+08:00')), '星期日|日曜日')
  assert.equal(box.bubbleClockRowText(m, at('2026-12-28T12:00:00+08:00')), '星期一|月曜日')
}

// —— 默认值与颜色字段：空闲/调休青 #009999；调班紫 #990099；每种底色默认无 ——
{
  assert.equal(box.BUBBLE_CLOCK_IDLE_COLOR, TEAL)
  assert.equal(box.BUBBLE_CLOCK_MAKEUP_COLOR, PURPLE)
  assert.deepEqual(plain(box.bubbleClockNewModule('clockDate')), {
    type: 'clockDate', tpl: '{yyyy}/{mm}/{dd}', size: 4, color: '#000000', fontFamily: YAHEI, fontVariant: 'Regular', bold: false, italic: false,
    autoIdleColor: true, idleRgb: '', idleColor: TEAL, idleBg: '', idleBgRgb: '',
    autoMakeupColor: true, makeupRgb: '', makeupColor: PURPLE, makeupBg: '', makeupBgRgb: '',
  })
  assert.equal(box.bubbleClockNewModule('clockGanzhi').tpl, '{ganzhi-y}-{ganzhi-m}-{ganzhi-d}')
  assert.equal(box.bubbleClockNewModule('clockGanzhi').autoIdleColor, undefined)
  assert.equal(box.bubbleClockNewModule('clockLunar').tpl, '{lunar-m}月{lunar-d}')
  for (const type of ['clockDate', 'clockGanzhi', 'clockLunar', 'clockTime', 'clockWeekday']) {
    const m = box.bubbleClockNewModule(type)
    assert.equal(m.fontFamily, YAHEI, type + ' default font')
    assert.equal(m.fontVariant, 'Regular', type + ' default style')
    assert.equal(m.bold, false)
    assert.equal(m.italic, false)
  }
  const tm = box.bubbleClockNewModule('clockTime')
  assert.equal(tm.size, 7)
  assert.deepEqual(plain({ autoIdleColor: tm.autoIdleColor, idleColor: tm.idleColor, idleRgb: tm.idleRgb, idleBg: tm.idleBg, idleBgRgb: tm.idleBgRgb }), { autoIdleColor: true, idleColor: TEAL, idleRgb: '', idleBg: '', idleBgRgb: '' })
  const wm = box.bubbleClockNewModule('clockWeekday')
  assert.equal(wm.tpl, '星期{week}|{week-qiyao}曜日')
  assert.deepEqual(plain({ autoIdleColor: wm.autoIdleColor, idleColor: wm.idleColor, idleRgb: wm.idleRgb, idleBg: wm.idleBg, idleBgRgb: wm.idleBgRgb }), { autoIdleColor: true, idleColor: TEAL, idleRgb: '', idleBg: '', idleBgRgb: '' })
  assert.equal(wm.autoMakeupColor, undefined)
}

// —— 勾选文案、默认色名称、底色字段与开关行为 ——
{
  const ds = plain(box.bubbleClockSpecs('clockDate'))
  assert.deepEqual(ds.map(x => x.label), ['法定节假日应用空闲色', '调班周六日应用调班色'])
  assert.deepEqual(ds.map(x => [x.colorLabel, x.defaultHex, x.defaultText, x.bgKey, x.bgRgbKey]), [
    ['空闲色', TEAL, '默认青', 'idleBg', 'idleBgRgb'],
    ['调班色', PURPLE, '默认紫', 'makeupBg', 'makeupBgRgb'],
  ])
  assert.deepEqual(plain(box.bubbleClockSpecs('clockTime')).map(x => [x.label, x.defaultHex, x.defaultText, x.bgKey, x.bgRgbKey]), [['低谷时段应用空闲色', TEAL, '默认青', 'idleBg', 'idleBgRgb']])
  assert.deepEqual(plain(box.bubbleClockSpecs('clockWeekday')).map(x => [x.label, x.defaultHex, x.defaultText, x.bgKey, x.bgRgbKey]), [['周六、日应用空闲色', TEAL, '默认青', 'idleBg', 'idleBgRgb']])
  assert.equal(box.bubbleClockSpecs('clockGanzhi').length, 0)
  assert.equal(box.bubbleClockSpecs('clockLunar').length, 0)

  const holiday = snapshot('2027-01-01T16:50:00+08:00')
  const dateMod = box.bubbleClockNewModule('clockDate')
  assert.equal(box.bubbleClockActiveAccent(dateMod, holiday), 'idle')
  dateMod.autoIdleColor = false
  assert.equal(box.bubbleClockActiveAccent(dateMod, holiday), '')
  dateMod.autoIdleColor = true
  const makeupSnap = snapshot('2026-02-14T10:00:00+08:00')
  assert.equal(box.bubbleClockActiveAccent(dateMod, makeupSnap), 'makeup')
  dateMod.autoMakeupColor = false
  assert.equal(box.bubbleClockActiveAccent(dateMod, makeupSnap), '')
  const timeMod = box.bubbleClockNewModule('clockTime')
  assert.equal(box.bubbleClockActiveAccent(timeMod, holiday), 'idle')
  timeMod.autoIdleColor = false
  assert.equal(box.bubbleClockActiveAccent(timeMod, holiday), '')
  const weekMod = box.bubbleClockNewModule('clockWeekday')
  assert.equal(box.bubbleClockActiveAccent(weekMod, makeupSnap), 'idle')
  weekMod.autoIdleColor = false
  assert.equal(box.bubbleClockActiveAccent(weekMod, makeupSnap), '')
}

// —— 时间模块特殊状态的底色：默认无；可独立设纯色或跑马灯，不与普通底色串用 ——
{
  const dm = box.bubbleClockNewModule('clockDate')
  assert.deepEqual(plain(box.bubbleClockPaintOf(dm, 'idle')), { textRgb: '', textColor: TEAL, bgRgb: '', bgColor: '' })
  assert.deepEqual(plain(box.bubbleClockPaintOf(dm, 'makeup')), { textRgb: '', textColor: PURPLE, bgRgb: '', bgColor: '' })
  dm.idleBg = '#dbe4f5'
  assert.deepEqual(plain(box.bubbleClockPaintOf(dm, 'idle')), { textRgb: '', textColor: TEAL, bgRgb: '', bgColor: '#dbe4f5' })
  dm.idleBg = ''
  dm.idleBgRgb = 'bamboo'
  assert.deepEqual(plain(box.bubbleClockPaintOf(dm, 'idle')), { textRgb: '', textColor: TEAL, bgRgb: 'bamboo', bgColor: '' })
  dm.idleRgb = 'rouge'
  assert.deepEqual(plain(box.bubbleClockPaintOf(dm, 'idle')), { textRgb: 'rouge', textColor: '', bgRgb: 'bamboo', bgColor: '' })
  dm.makeupBg = '#ffeeaa'
  dm.makeupBgRgb = 'lavender'
  assert.deepEqual(plain(box.bubbleClockPaintOf(dm, 'makeup')), { textRgb: '', textColor: PURPLE, bgRgb: 'lavender', bgColor: '' })
  dm.bg = '#eeeeee'
  dm.bgRgb = ''
  assert.deepEqual(plain(box.bubbleClockPaintOf(dm, '')), { textRgb: '', textColor: '#000000', bgRgb: '', bgColor: '#eeeeee' })
  const tm = box.bubbleClockNewModule('clockTime')
  tm.idleBg = '#abcdef'
  assert.equal(box.bubbleClockPaintOf(tm, 'idle').bgColor, '#abcdef')
  assert.equal(box.bubbleClockPaintOf(tm, '').bgColor, '')
  const wm = box.bubbleClockNewModule('clockWeekday')
  wm.idleBgRgb = 'mint'
  assert.equal(box.bubbleClockPaintOf(wm, 'idle').bgRgb, 'mint')
  assert.equal(box.bubbleClockPaintOf(wm, '').bgRgb, '')
}

// —— 调班调休：五类日期优先级与默认/简洁两种文案 ——
{
  for (const d of ['2026-01-01', '2026-02-16', '2026-04-05', '2026-05-02', '2026-06-19', '2026-09-25', '2026-10-03', '2027-02-05', '2027-05-02', '2027-10-03']) {
    assert.ok(box.BUBBLE_CLOCK_FALLBACK_STATUTORY_DAYS.includes(d), 'statutory ' + d)
  }
  assert.equal(box.BUBBLE_CLOCK_FALLBACK_STATUTORY_DAYS.length, 26)
  const kinds = [
    ['2026-12-24T10:00:00+08:00', 'weekday', false],
    ['2026-12-26T10:00:00+08:00', 'weekend', true],
    ['2026-01-01T10:00:00+08:00', 'holiday', false],
    ['2026-01-02T10:00:00+08:00', 'adjusted', false],
    ['2026-01-04T10:00:00+08:00', 'makeup', true],
    ['2026-04-05T10:00:00+08:00', 'holiday', true], // 法定节假日适逢周日：节假优先于周末
    ['2026-05-02T10:00:00+08:00', 'holiday', true], // 劳动节法定假期落在周六
    ['2026-02-20T10:00:00+08:00', 'adjusted', false], // 春节区间内周五，非法定当天 → 调休
    ['2026-02-21T10:00:00+08:00', 'weekend', true], // 春节区间内普通周六（非法定当天）→ 周末
    ['2026-04-06T10:00:00+08:00', 'adjusted', false],
    ['2027-02-09T10:00:00+08:00', 'adjusted', false],
    ['2027-05-03T10:00:00+08:00', 'adjusted', false],
    ['2027-05-08T10:00:00+08:00', 'makeup', true],
  ]
  const wr = box.bubbleWorkrestNewModule()
  for (const [iso, kind, weekend] of kinds) {
    const s = snapshot(iso)
    assert.equal(s.dayKind, kind, iso)
    assert.equal(s.isWeekend, weekend, 'weekend flag ' + iso)
    wr.workrestStyle = 'default'
    const word = { weekday: '周中', weekend: '周末', holiday: '节假', adjusted: '调休', makeup: '调班' }[kind]
    assert.equal(box.bubbleWorkrestRowText(wr, s), word, iso)
    wr.workrestStyle = 'compact'
    assert.equal(box.bubbleWorkrestRowText(wr, s), kind === 'weekday' || kind === 'makeup' ? '班' : '休', 'compact ' + iso)
  }
  // 只认一个占位符 {status}，其余文字原样保留
  wr.workrestStyle = 'default'
  wr.tpl = '今天{status}!'
  assert.equal(box.bubbleWorkrestRowText(wr, snapshot('2026-01-02T10:00:00+08:00')), '今天调休!')
  wr.workrestStyle = 'compact'
  assert.equal(box.bubbleWorkrestRowText(wr, snapshot('2026-01-02T10:00:00+08:00')), '今天休!')
  wr.tpl = ''
  wr.workrestStyle = 'default'
  assert.equal(box.bubbleWorkrestRowText(wr, snapshot('2026-01-01T10:00:00+08:00')), '节假')
}

// —— 调班调休默认配置、五种颜色/底色独立；统一默认颜色 ——
{
  const wr = box.bubbleWorkrestNewModule()
  assert.equal(wr.type, 'workrest')
  assert.equal(wr.tpl, '{status}')
  assert.equal(wr.workrestStyle, 'default')
  assert.equal(wr.fontFamily, YAHEI)
  assert.equal(wr.fontVariant, 'Regular')
  assert.equal(wr.bold, false)
  assert.equal(wr.italic, false)
  assert.deepEqual(plain(box.BUBBLE_WORKREST_STATES.map(s => [s.label, s.short, s.colorLabel, s.defaultHex, s.defaultText])), [
    ['周中', '班', '周中色', '#990000', '默认红'],
    ['周末', '休', '周末色', '#000099', '默认蓝'],
    ['节假', '休', '节假色', '#009900', '默认绿'],
    ['调休', '休', '调休色', '#009999', '默认青'],
    ['调班', '班', '调班色', '#990099', '默认紫'],
  ])
  for (const s of box.BUBBLE_WORKREST_STATES) {
    assert.equal(wr[s.colorKey], s.defaultHex)
    assert.equal(wr[s.rgbKey], '')
    assert.equal(wr[s.bgKey], '')
    assert.equal(wr[s.bgRgbKey], '')
  }
  const paint = iso => plain(box.bubbleWorkrestPaint(wr, snapshot(iso)))
  assert.deepEqual(paint('2026-12-24T10:00:00+08:00'), { textRgb: '', textColor: '#990000', bgRgb: '', bgColor: '' })
  assert.deepEqual(paint('2026-12-26T10:00:00+08:00'), { textRgb: '', textColor: '#000099', bgRgb: '', bgColor: '' })
  assert.deepEqual(paint('2026-01-01T10:00:00+08:00'), { textRgb: '', textColor: '#009900', bgRgb: '', bgColor: '' })
  assert.deepEqual(paint('2026-01-02T10:00:00+08:00'), { textRgb: '', textColor: '#009999', bgRgb: '', bgColor: '' })
  assert.deepEqual(paint('2026-01-04T10:00:00+08:00'), { textRgb: '', textColor: '#990099', bgRgb: '', bgColor: '' })
  // 自定义某一状态的文字渐变/底色，不影响其他状态；简洁样式仍取同一套五态色
  wr.holidayRgb = 'rouge'
  wr.holidayBg = '#ffeecc'
  assert.deepEqual(paint('2026-01-01T10:00:00+08:00'), { textRgb: 'rouge', textColor: '', bgRgb: '', bgColor: '#ffeecc' })
  wr.workrestStyle = 'compact'
  assert.deepEqual(paint('2026-01-01T10:00:00+08:00'), { textRgb: 'rouge', textColor: '', bgRgb: '', bgColor: '#ffeecc' })
  assert.deepEqual(paint('2026-12-24T10:00:00+08:00'), { textRgb: '', textColor: '#990000', bgRgb: '', bgColor: '' })
  wr.weekendBgRgb = 'lavender'
  assert.deepEqual(paint('2026-12-26T10:00:00+08:00'), { textRgb: '', textColor: '#000099', bgRgb: 'lavender', bgColor: '' })
  assert.deepEqual(paint('2026-01-04T10:00:00+08:00'), { textRgb: '', textColor: '#990099', bgRgb: '', bgColor: '' })
}

// —— 宿主下发的未来调班日 / 放假日会被列表读取；其他分类标签保持 ——
box.state.peakHolidays = ['2028-01-03']
box.state.peakMakeupDays = ['2028-01-02']
assert.equal(box.bubbleClockSnapshot(at('2028-01-03T10:00:00+08:00'), box.bubbleClockHolidayList(), box.bubbleClockMakeupList()).accents.clockDate, 'idle')
assert.equal(box.bubbleClockSnapshot(at('2028-01-02T10:00:00+08:00'), box.bubbleClockHolidayList(), box.bubbleClockMakeupList()).accents.clockDate, 'makeup')
assert.equal(box.BUBBLE_CLOCK_META.clockDate.label, '公历日期')
assert.equal(box.BUBBLE_CLOCK_META.clockGanzhi.label, '干支记日')
assert.equal(box.BUBBLE_CLOCK_META.clockLunar.label, '农历日期')
assert.equal(box.BUBBLE_CLOCK_META.clockTime.label, '北京时间')
assert.equal(box.BUBBLE_CLOCK_META.clockWeekday.label, '星期')
for (const type of Object.keys(box.BUBBLE_CLOCK_META)) assert.equal(box.bubbleClockCanAccent(type), type === 'clockDate' || type === 'clockTime' || type === 'clockWeekday')
assert.deepEqual(Array.from(box.bubbleClockTplHelpItems({ type: 'clockDate' })).map(x => x.k), ['{yyyy}', '{yy}', '{mm}', '{dd}'])
assert.deepEqual(Array.from(box.bubbleClockTplHelpItems({ type: 'clockWeekday' })).map(x => x.k), ['{week}', '{week-qiyao}', '{week-oral}'])

console.log('clock-modules-test: 全部通过（占位符、农历日名、调班周末、空闲/调班底色、调班调休五态分类/默认色与简洁文案）')
