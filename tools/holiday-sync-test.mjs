/**
 * 节假日无模型同步的离线测试：校验、镜像回退、原子缓存、过期刷新和失败保留。
 * 运行：node tools/holiday-sync-test.mjs
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  parseHolidayYear, readHolidayCache, writeHolidayCache, holidaysFromHolidayCache, makeupDaysFromHolidayCache,
  statutoryDaysFromHolidayCache, allKnownStatutoryDays, STATUTORY_HOLIDAY_DAYS_BY_YEAR,
  fetchHolidayYear, syncHolidayData, emptyHolidayCache, holidayYearsToFetch,
} from '../lib/holiday-sync.mjs'

const FIXTURE_2028 = {
  year: 2028,
  papers: ['https://www.gov.cn/example/2028-holidays.htm'],
  days: [
    { name: '元旦', date: '2028-01-01', isOffDay: true },
    { name: '元旦', date: '2028-01-02', isOffDay: true },
    { name: '元旦', date: '2028-01-03', isOffDay: true },
    { name: '春节', date: '2028-01-22', isOffDay: false },
    { name: '春节', date: '2028-01-26', isOffDay: true },
  ],
}
const NOW = Date.UTC(2027, 11, 30, 0, 0, 0)

// —— 法定节假日当天：全年各 13 天；只对缓存里已载入的年份下发 ——
{
  const known = allKnownStatutoryDays()
  assert.equal(Object.keys(known).length, 26)
  assert.equal(STATUTORY_HOLIDAY_DAYS_BY_YEAR[2026].length, 13)
  assert.equal(STATUTORY_HOLIDAY_DAYS_BY_YEAR[2027].length, 13)
  for (const y of ['2026', '2027']) {
    const list = STATUTORY_HOLIDAY_DAYS_BY_YEAR[y]
    assert.equal(new Set(list).size, 13)
    for (const d of list) assert.equal(d.slice(0, 4), y)
  }
  // 节假当天必须是放假区间里的日子；不能与补班上班日重合。
  const rest2026 = new Set(['2026-01-01', '2026-02-16', '2026-02-19', '2026-04-05', '2026-05-01', '2026-05-02', '2026-10-03'])
  for (const d of rest2026) assert.ok(known[d], d)
  assert.equal(known['2026-01-02'], undefined) // 周五调休休息日，不是法定当天
  assert.equal(known['2026-02-21'], undefined) // 普通周六，不是法定当天
  assert.equal(known['2026-01-04'], undefined) // 调班日
  assert.equal(known['2027-02-09'], undefined) // 春节区间内非法定当天
  assert.ok(known['2027-02-05'])
  assert.deepEqual(statutoryDaysFromHolidayCache(emptyHolidayCache()), {})
  assert.deepEqual(statutoryDaysFromHolidayCache({ years: { 2028: FIXTURE_2028 } }), {})
  const twoYears = statutoryDaysFromHolidayCache({ years: { 2026: {}, 2027: {} } })
  assert.equal(Object.keys(twoYears).length, 26)
}

// —— 年度探测策略：当年缺失立即补拉；下一年从 11 月才开始探测 ——
{
  const baselineYears = [2026, 2027]
  const empty = emptyHolidayCache()
  assert.deepEqual(holidayYearsToFetch({ now: Date.UTC(2027, 0, 15), baselineYears, cache: empty }), [])
  assert.deepEqual(holidayYearsToFetch({ now: Date.UTC(2027, 9, 15), baselineYears, cache: empty }), [])
  assert.deepEqual(holidayYearsToFetch({ now: Date.UTC(2027, 10, 1), baselineYears, cache: empty }), [2028])
  const fetched2028 = { ...FIXTURE_2028, fetchedAt: new Date(Date.UTC(2028, 0, 10)).toISOString() }
  const freshCache = { ...empty, years: { 2028: fetched2028 } }
  assert.deepEqual(holidayYearsToFetch({ now: Date.UTC(2028, 0, 15), baselineYears, cache: freshCache }), [])
  // 跨到 2028 年但没有缓存过 2028：即使月份很早，也必须立即补拉当年。
  assert.deepEqual(holidayYearsToFetch({ now: Date.UTC(2028, 0, 15), baselineYears, cache: empty }), [2028])
  // 缓存超过 7 天后会重新验证已收录年份。
  assert.deepEqual(holidayYearsToFetch({ now: Date.UTC(2028, 0, 20), baselineYears, cache: freshCache }), [2028])
}

// —— 白名单校验：只接受预期年份、真实日期、布尔休假日，并只保留必要字段 ——
{
  const checked = parseHolidayYear({ ...FIXTURE_2028, evil: 'ignored' }, 2028, NOW)
  assert.equal(checked.year, 2028)
  assert.equal(checked.fetchedAt, new Date(NOW).toISOString())
  assert.equal(checked.days.length, 5)
  assert.equal(checked.evil, undefined)
  assert.equal(checked.days[0].name, '元旦')
  assert.throws(() => parseHolidayYear(FIXTURE_2028, 2029), /year mismatch/)
  assert.throws(() => parseHolidayYear({ ...FIXTURE_2028, days: [] }, 2028), /invalid holiday days/)
  assert.throws(() => parseHolidayYear({ ...FIXTURE_2028, days: [{ ...FIXTURE_2028.days[0], date: '2028-02-30' }] }, 2028), /invalid holiday date/)
  assert.throws(() => parseHolidayYear({ ...FIXTURE_2028, days: [FIXTURE_2028.days[0], FIXTURE_2028.days[0]] }, 2028), /duplicate holiday date/)
  assert.throws(() => parseHolidayYear({ ...FIXTURE_2028, days: [{ ...FIXTURE_2028.days[0], isOffDay: 'yes' }] }, 2028), /isOffDay/)
  assert.throws(() => parseHolidayYear({ ...FIXTURE_2028, days: [{ ...FIXTURE_2028.days[3] }] }, 2028), /no rest days/)
  assert.throws(() => parseHolidayYear(null, 2028), /invalid holiday payload/)
}

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dshw-holiday-sync-test-'))
const cacheFile = path.join(tempDir, '.dshw-holidays.json')
try {
  // —— 第一镜像失败 → 回退第二镜像成功 ——
  const calls = []
  const fakeFetch = async (url) => {
    calls.push(url)
    if (url.includes('primary.invalid')) throw new Error('connect ECONNREFUSED')
    return { ok: true, status: 200, json: async () => FIXTURE_2028 }
  }
  const fetched = await fetchHolidayYear(2028, {
    fetchImpl: fakeFetch,
    now: NOW,
    sources: [y => 'https://primary.invalid/' + y + '.json', y => 'https://mirror.example/' + y + '.json'],
  })
  assert.equal(calls.length, 2)
  assert.equal(fetched.sourceUrl, 'https://mirror.example/2028.json')
  assert.equal(fetched.days[2].date, '2028-01-03')

  // —— 首次同步写入缓存；只把 isOffDay=true 的日期交给前端/计价 ——
  let fetchCount = 0
  const first = await syncHolidayData({
    file: cacheFile, years: [2028], now: NOW, fetchImpl: async () => { fetchCount++; return { ok: true, status: 200, json: async () => FIXTURE_2028 } },
  })
  assert.equal(first.changed, true)
  assert.deepEqual(first.fetchedYears, [2028])
  assert.deepEqual(first.errors, [])
  assert.equal(fetchCount, 1)
  assert.ok(fs.existsSync(cacheFile))
  assert.deepEqual(Object.keys(holidaysFromHolidayCache(first.cache)).sort(), ['2028-01-01', '2028-01-02', '2028-01-03', '2028-01-26'])
  assert.deepEqual(Object.keys(makeupDaysFromHolidayCache(first.cache)).sort(), ['2028-01-22'])
  const onDisk = readHolidayCache(cacheFile)
  assert.equal(onDisk.version, 1)
  assert.equal(onDisk.years['2028'].days.length, 5)

  // —— 7 天有效期内不重复联网 ——
  const second = await syncHolidayData({
    file: cacheFile, years: [2028], now: NOW + 24 * 3600 * 1000,
    fetchImpl: async () => { fetchCount++; throw new Error('should not fetch fresh cache') },
  })
  assert.equal(second.changed, false)
  assert.deepEqual(second.fetchedYears, [])
  assert.equal(fetchCount, 1)

  // —— 缓存过期后联网失败：旧数据保持可读，错误上报给调用方，文件未被清空 ——
  const stale = await syncHolidayData({
    file: cacheFile, years: [2028], now: NOW + 8 * 24 * 3600 * 1000,
    fetchImpl: async () => { throw new Error('offline') },
  })
  assert.equal(stale.changed, false)
  assert.equal(stale.fetchedYears.length, 0)
  assert.ok(stale.errors.length > 0)
  assert.equal(readHolidayCache(cacheFile).years['2028'].days.length, 5)

  // —— 无效响应不覆盖有效缓存 ——
  const bad = await syncHolidayData({
    file: cacheFile, years: [2028], now: NOW + 9 * 24 * 3600 * 1000, maxAgeMs: 0,
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ...FIXTURE_2028, days: [{ date: 'bad', isOffDay: true }] }) }),
  })
  assert.equal(bad.changed, false)
  assert.ok(bad.errors.length > 0)
  assert.equal(readHolidayCache(cacheFile).years['2028'].days[0].date, '2028-01-01')

  // —— 损坏/未知版本缓存被视为空，但不会让插件抛错 ——
  const corrupt = path.join(tempDir, 'corrupt.json')
  fs.writeFileSync(corrupt, '{not json', 'utf8')
  assert.deepEqual(readHolidayCache(corrupt), emptyHolidayCache())
  fs.writeFileSync(corrupt, JSON.stringify({ version: 99, years: {} }), 'utf8')
  assert.deepEqual(readHolidayCache(corrupt), emptyHolidayCache())
  // 写回时同样净化，不把任意对象写入磁盘
  const written = writeHolidayCache(corrupt, { updatedAt: new Date(NOW).toISOString(), years: { 2028: { ...FIXTURE_2028, fetchedAt: new Date(NOW).toISOString(), junk: true } } })
  assert.equal(written.years['2028'].junk, undefined)
  assert.equal(JSON.parse(fs.readFileSync(corrupt, 'utf8')).years['2028'].junk, undefined)
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true })
}

console.log('holiday-sync-test: 全部通过（校验、镜像回退、缓存有效期、失败保留旧数据）')
