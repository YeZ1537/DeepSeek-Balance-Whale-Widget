/**
 * 中国法定节假日数据的无模型同步。
 *
* 数据来自 NateScarlet/holiday-cn（每日从国务院公告自动生成年度 JSON），
 * 只取 isOffDay=true 的日期用于「全天谷价」和时钟的日期行变色。
 * holiday-cn 只区分休/班，不区分「法定节假日当天」与「调休休息日」；下方按
 * 国务院正式安排单列 2026–2027 的法定节假日当天（全年各 13 天），供调班调休模块使用。
 * 这里不调用任何大模型；网络失败、格式异常时保留原有数据。
 */
import fs from 'node:fs'
import path from 'node:path'

export const HOLIDAY_CACHE_VERSION = 1
export const HOLIDAY_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
export const HOLIDAY_CACHE_FILENAME = '.dshw-holidays.json'

// 主源与两个常见镜像。全部只是静态 JSON，不携带任何用户信息。
export const HOLIDAY_SOURCES = [
  year => 'https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/' + year + '.json',
  year => 'https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/' + year + '.json',
  year => 'https://fastly.jsdelivr.net/gh/NateScarlet/holiday-cn@master/' + year + '.json',
]

export function holidayCachePath(home) {
  return path.join(home, HOLIDAY_CACHE_FILENAME)
}

/**
 * 决定本轮要联网刷新哪些年份。
 * - 缓存已覆盖且未超过 7 天：不联网。
 * - 当年缺失（例如跨年后的第一次启动）：立即补拉。
 * - 下一年缺失：国务院安排通常 11 月公布，故从 11 月起才开始探测，
 *   避免在年初到十月之间反复请求尚未发布的年份。
 */
export function holidayYearsToFetch(options) {
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const cache = options.cache || emptyHolidayCache()
  const baselineYears = new Set((options.baselineYears || []).map(Number))
  const maxAgeMs = Number.isFinite(options.maxAgeMs) && options.maxAgeMs >= 0 ? options.maxAgeMs : HOLIDAY_CACHE_MAX_AGE_MS
  const bjNow = new Date(now + 8 * 3600 * 1000)
  const currentYear = bjNow.getUTCFullYear()
  const month = bjNow.getUTCMonth() + 1
  const needYears = []
  for (const target of [currentYear, currentYear + 1]) {
    const cached = cache.years && cache.years[String(target)]
    const cachedAt = cached ? Date.parse(cached.fetchedAt) : NaN
    const fresh = Number.isFinite(cachedAt) && now - cachedAt >= 0 && now - cachedAt < maxAgeMs
    if (cached) {
      if (!fresh) needYears.push(target)
    } else if (!baselineYears.has(target) && (target === currentYear || month >= 11)) {
      needYears.push(target)
    }
  }
  return needYears
}

function validDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const ms = Date.parse(value + 'T00:00:00Z')
  if (!Number.isFinite(ms)) return false
  return new Date(ms).toISOString().slice(0, 10) === value
}

/**
 * 严格校验 holiday-cn 的一年数据，只保留渲染和计价需要的字段。
 * @param {unknown} raw 下载到的 JSON。
 * @param {number} expectedYear 请求的年份。
 * @param {number} now 本次抓取时间。
 */
export function parseHolidayYear(raw, expectedYear, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('invalid holiday payload')
  if (!Number.isInteger(raw.year) || raw.year !== expectedYear) throw new Error('holiday year mismatch')
  if (!Array.isArray(raw.days) || raw.days.length === 0 || raw.days.length > 80) throw new Error('invalid holiday days')
  const seen = new Set()
  const days = []
  for (const item of raw.days) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('invalid holiday entry')
    if (!validDateKey(item.date)) throw new Error('invalid holiday date')
    if (seen.has(item.date)) throw new Error('duplicate holiday date')
    if (typeof item.name !== 'string' || !item.name.trim() || item.name.length > 30) throw new Error('invalid holiday name')
    if (typeof item.isOffDay !== 'boolean') throw new Error('invalid holiday isOffDay')
    seen.add(item.date)
    days.push({ name: item.name.trim(), date: item.date, isOffDay: item.isOffDay })
  }
  if (!days.some(d => d.isOffDay)) throw new Error('holiday payload has no rest days')
  const papers = Array.isArray(raw.papers)
    ? raw.papers.filter(p => typeof p === 'string' && /^https?:\/\//i.test(p) && p.length <= 1000).slice(0, 20)
    : []
  return {
    year: expectedYear,
    fetchedAt: new Date(now).toISOString(),
    papers,
    days,
  }
}

export function emptyHolidayCache() {
  return { version: HOLIDAY_CACHE_VERSION, updatedAt: null, years: {} }
}

/** 读取本机缓存；损坏或不认识的文件不会抛错，也不会被信任。 */
export function readHolidayCache(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!raw || typeof raw !== 'object' || raw.version !== HOLIDAY_CACHE_VERSION) return emptyHolidayCache()
    const cache = emptyHolidayCache()
    cache.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : null
    if (raw.years && typeof raw.years === 'object' && !Array.isArray(raw.years)) {
      for (const [year, value] of Object.entries(raw.years)) {
        try {
          const checked = parseHolidayYear(value, Number(year), Date.parse(value.fetchedAt))
          cache.years[year] = checked
        } catch (err) {}
      }
    }
    return cache
  } catch (err) {
    return emptyHolidayCache()
  }
}

/** 以原子替换写入缓存；所有内容在写入前经过一年一份的白名单校验。 */
export function writeHolidayCache(file, cache) {
  const clean = emptyHolidayCache()
  clean.updatedAt = typeof cache.updatedAt === 'string' ? cache.updatedAt : null
  for (const [year, value] of Object.entries(cache.years || {})) {
    try { clean.years[year] = parseHolidayYear(value, Number(year), Date.parse(value.fetchedAt)) } catch (err) {}
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = file + '.tmp-' + process.pid
  fs.writeFileSync(temp, JSON.stringify(clean, null, 2), 'utf8')
  fs.renameSync(temp, file)
  return clean
}

/** 把缓存中的休息日折叠成 { 'YYYY-MM-DD': '节日名' }。 */
export function holidaysFromHolidayCache(cache) {
  const out = {}
  for (const value of Object.values((cache && cache.years) || {})) {
    for (const day of (value && value.days) || []) {
      if (day && day.isOffDay === true && validDateKey(day.date)) out[day.date] = day.name
    }
  }
  return out
}

/** 调休上班日（isOffDay=false，例如周末补班）：供公历日期模块的「调班色」使用。 */
export function makeupDaysFromHolidayCache(cache) {
  const out = {}
  for (const value of Object.values((cache && cache.years) || {})) {
    for (const day of (value && value.days) || []) {
      if (day && day.isOffDay === false && validDateKey(day.date)) out[day.date] = day.name
    }
  }
  return out
}

// 法定节假日当天（不是整个放假区间）：依据国务院办公厅 2026/2027 年部分节假日
// 安排通知，并与 ZixuanW46/china-public-holidays 的 statutoryDates 逐日核对。
// 2026: 元旦1 + 春节4 + 清明1 + 劳动节2 + 端午1 + 中秋1 + 国庆3 = 13 天。
// 2027: 同样 13 天。未公布的未来年份不猜测；届时需按国务院新通知更新本表。
export const STATUTORY_HOLIDAY_DAYS_BY_YEAR = Object.freeze({
  2026: Object.freeze([
    '2026-01-01', '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-04-05',
    '2026-05-01', '2026-05-02', '2026-06-19', '2026-09-25', '2026-10-01', '2026-10-02', '2026-10-03',
  ]),
  2027: Object.freeze([
    '2027-01-01', '2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08', '2027-04-05',
    '2027-05-01', '2027-05-02', '2027-06-09', '2027-09-15', '2027-10-01', '2027-10-02', '2027-10-03',
  ]),
})

/**
 * 法定节假日当天地图。只纳入缓存里确实已有同年度数据的年份，避免把未同步/
 * 尚未公布的年份误当成已经确认；数据本身的日期已在源码中校验。
 */
export function statutoryDaysFromHolidayCache(cache) {
  const out = {}
  const years = (cache && cache.years) || {}
  for (const year of Object.keys(years)) {
    const dates = STATUTORY_HOLIDAY_DAYS_BY_YEAR[year]
    if (!Array.isArray(dates)) continue
    for (const date of dates) if (validDateKey(date)) out[date] = '法定节假日'
  }
  return out
}

/** 供宿主持久化：取源码表中已公布的全部法定节假日当天。 */
export function allKnownStatutoryDays() {
  return statutoryDaysFromHolidayCache({ years: STATUTORY_HOLIDAY_DAYS_BY_YEAR })
}

/** 依次尝试主源和镜像；返回已校验的一年数据，全部失败才抛错。 */
export async function fetchHolidayYear(year, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch
  if (typeof fetchImpl !== 'function') throw new Error('fetch unavailable')
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 12000
  const sources = Array.isArray(options.sources) ? options.sources : HOLIDAY_SOURCES
  const failures = []
  for (const sourceOf of sources) {
    const url = typeof sourceOf === 'function' ? sourceOf(year) : String(sourceOf)
    const controller = new AbortController()
    const timer = setTimeout(() => { try { controller.abort() } catch (err) {} }, timeoutMs)
    try {
      const res = await fetchImpl(url, {
        signal: controller.signal,
        headers: { accept: 'application/json', 'user-agent': 'dsh-whale-widget-holiday-sync' },
      })
      if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : 'no response'))
      const raw = await res.json()
      return { ...parseHolidayYear(raw, year, options.now), sourceUrl: url }
    } catch (err) {
      failures.push(url + ': ' + String((err && err.message) || err))
    } finally {
      clearTimeout(timer)
    }
  }
  const error = new Error('holiday data unavailable: ' + failures.join('; '))
  error.failures = failures
  throw error
}

/**
 * 刷新指定年份并写入缓存。失败年份保留上次有效数据；不抛网络错误。
 * maxAgeMs 内的缓存不重复请求。
 */
export async function syncHolidayData(options) {
  const { file, years } = options
  if (!file || !Array.isArray(years)) throw new Error('syncHolidayData: file and years are required')
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const maxAgeMs = Number.isFinite(options.maxAgeMs) && options.maxAgeMs >= 0 ? options.maxAgeMs : HOLIDAY_CACHE_MAX_AGE_MS
  const cache = options.cache || readHolidayCache(file)
  const fetchedYears = []
  const errors = []
  for (const rawYear of [...new Set(years)].sort((a, b) => a - b)) {
    const year = Number(rawYear)
    if (!Number.isInteger(year) || year < 2000 || year > 2200) continue
    const cached = cache.years[String(year)]
    const cachedAt = cached ? Date.parse(cached.fetchedAt) : NaN
    if (Number.isFinite(cachedAt) && now - cachedAt >= 0 && now - cachedAt < maxAgeMs) continue
    try {
      cache.years[String(year)] = await fetchHolidayYear(year, { ...options, now })
      fetchedYears.push(year)
    } catch (err) {
      errors.push(String((err && err.message) || err))
    }
  }
  let changed = fetchedYears.length > 0
  if (changed) {
    cache.updatedAt = new Date(now).toISOString()
    try { writeHolidayCache(file, cache) } catch (err) { errors.push('cache write failed: ' + String((err && err.message) || err)) }
  }
  return { changed, fetchedYears, cache, errors }
}
