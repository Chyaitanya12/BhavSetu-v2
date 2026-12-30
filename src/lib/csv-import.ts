import { rateKey } from './managedData'
import { daysBetweenDates, nandedDate, quintalToKg } from './pricing'
import { RateEntrySchema } from './schemas'
import { AppStateSchema, StoredRateSchema, type AppState, type StoredRate } from './storage'

type Column = keyof StoredRate
const columns = Object.keys(RateEntrySchema.shape) as Column[]
type HeaderCode = 'empty_file' | 'malformed_header' | 'missing_header' | 'duplicate_header' | 'unexpected_header'
type RowCode = 'malformed_csv' | 'column_count' | 'unknown_market' | 'unknown_commodity' |
  'invalid_date' | 'future_date' | 'invalid_price' | 'price_range' | 'invalid_unit' | 'invalid_rate'

export interface ImportOptions {
  todayIsoDate?: string
  marketIds?: ReadonlySet<string>
  commodityIds?: ReadonlySet<string>
  existingRates?: readonly StoredRate[]
}

export interface ImportPreview {
  headerErrors: { code: HeaderCode, column?: string }[]
  validRows: { row: number, rate: StoredRate, converted: boolean }[]
  invalidRows: { row: number, code: RowCode, column?: Column }[]
  duplicates: { row: number, existing: boolean, firstRow?: number }[]
  stats: { total: number, valid: number, invalid: number, duplicates: number, converted: number }
}

// Count spreadsheet records, not physical lines inside quoted notes.
function* records(csv: string) {
  let row = 1
  let cells: string[] = []
  let value = ''
  let quoted = false
  let closed = false
  let malformed = false
  for (let i = csv.startsWith('\uFEFF') ? 1 : 0; i <= csv.length; i++) {
    const c = csv[i]
    if (quoted && c !== undefined) {
      if (c !== '"') value += c
      else if (csv[i + 1] === '"') {
        value += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (c === ',' || c === '\r' || c === '\n' || c === undefined) {
      cells.push(value)
      if (c !== ',') {
        if (cells.length > 1 || value.trim() || closed || quoted || malformed) {
          yield { row, cells, malformed: malformed || quoted }
        }
        if (c === '\r' && csv[i + 1] === '\n') i++
        row++
        cells = []
        malformed = false
      }
      value = ''
      closed = false
    } else if (c === '"' && !value && !closed) {
      quoted = true
    } else {
      if (closed || c === '"') malformed = true
      value += c
    }
  }
}

function checkHeaders(headers: string[]): ImportPreview['headerErrors'] {
  const errors: ImportPreview['headerErrors'] = []
  const seen = new Set<string>()
  for (const column of headers) {
    if (seen.has(column)) errors.push({ code: 'duplicate_header', column })
    if (!columns.some(c => c === column)) errors.push({ code: 'unexpected_header', column })
    seen.add(column)
  }
  for (const column of columns) {
    if (!seen.has(column)) errors.push({ code: 'missing_header', column })
  }
  return errors
}

function amount(value: string) {
  // Reject empty cells, JS hex literals and non-finite input before conversion.
  return /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ? Number(value) : NaN
}

function unit(value: string) {
  return value === 'per_kg' ? 'kg' : value === 'per_quintal' ? 'quintal' : value
}

function parseRate(raw: Record<Column, string>, options: ImportOptions, today: string) {
  function error(code: RowCode, column?: Column) {
    return { ok: false as const, code, column }
  }
  if (options.marketIds && !options.marketIds.has(raw.marketId)) return error('unknown_market', 'marketId')
  if (options.commodityIds && !options.commodityIds.has(raw.commodityId)) return error('unknown_commodity', 'commodityId')
  const age = daysBetweenDates(raw.observedDate, today)
  if (age !== null && age < 0) return error('future_date', 'observedDate')
  if (age === null) return error('invalid_date', 'observedDate')

  const originalUnit = unit(raw.originalUnit)
  const priceUnit = unit(raw.unit)
  if (priceUnit !== 'kg' && priceUnit !== 'quintal') return error('invalid_unit', 'unit')
  const converted = priceUnit === 'quintal'
  if (converted && originalUnit !== 'quintal') return error('invalid_unit', 'originalUnit')

  const fields = ['originalPrice', 'minPrice', 'modalPrice', 'maxPrice'] as const
  const prices = fields.map(field => amount(raw[field]))
  const bad = prices.findIndex(price => !Number.isFinite(price))
  if (bad !== -1) return error('invalid_price', fields[bad])
  const [originalPrice, min, modal, max] = prices
  if (min > modal || modal > max) return error('price_range', 'modalPrice')

  // The exporter may already have normalized a quintal quote. Only unit controls conversion.
  // A leading apostrophe may be intentional, so retain it even on formula-like notes.
  const parsed = StoredRateSchema.safeParse({
    ...raw, variety: raw.variety || null, grade: raw.grade || null,
    originalUnit, originalPrice, unit: 'kg',
    minPrice: converted ? quintalToKg(min) : min,
    modalPrice: converted ? quintalToKg(modal) : modal,
    maxPrice: converted ? quintalToKg(max) : max,
    isSyntheticDemo: raw.isSyntheticDemo === 'false' ? false : raw.isSyntheticDemo,
  })
  if (!parsed.success) return error('invalid_rate')
  return { ok: true as const, rate: parsed.data, converted }
}

export function previewCsvImport(csv: string, options: ImportOptions = {}): ImportPreview {
  const preview: ImportPreview = {
    headerErrors: [], validRows: [], invalidRows: [], duplicates: [],
    stats: { total: 0, valid: 0, invalid: 0, duplicates: 0, converted: 0 },
  }
  const rows = records(csv)
  const header = rows.next().value
  if (!header) preview.headerErrors.push({ code: 'empty_file' })
  else if (header.malformed || header.row !== 1) preview.headerErrors.push({ code: 'malformed_header' })
  else preview.headerErrors = checkHeaders(header.cells.map(c => c.trim()))
  if (!header || preview.headerErrors.length) return preview

  const headers = header.cells.map(c => c.trim())
  const today = options.todayIsoDate ?? nandedDate(Date.now())
  const stored = new Set(options.existingRates?.map(rateKey))
  const first = new Map<string, number>()
  for (const { row, cells, malformed } of rows) {
    if (malformed || cells.length !== headers.length) {
      preview.invalidRows.push({ row, code: malformed ? 'malformed_csv' : 'column_count' })
      continue
    }
    const raw = Object.fromEntries(headers.map((key, i) => [key, cells[i].trim()])) as Record<Column, string>
    const result = parseRate(raw, options, today)
    if (!result.ok) {
      preview.invalidRows.push({ row, code: result.code, column: result.column })
      continue
    }
    const { rate, converted } = result
    const key = rateKey(rate)
    const existing = stored.has(key)
    const firstRow = first.get(key)
    if (existing || firstRow !== undefined) preview.duplicates.push({ row, existing, firstRow })
    if (firstRow === undefined) first.set(key, row)
    preview.validRows.push({ row, rate, converted })
    if (converted) preview.stats.converted++
  }
  preview.stats.valid = preview.validRows.length
  preview.stats.invalid = preview.invalidRows.length
  preview.stats.total = preview.stats.valid + preview.stats.invalid
  preview.stats.duplicates = preview.duplicates.length
  return preview
}

// Skip keeps the first valid row. Overwrite keeps the last. Supply an edit timestamp
// when persisting so callers can use the same revision guard as manual edits.
export function applyImportPreview(
  existingState: AppState, preview: ImportPreview, duplicatePolicy: 'skip' | 'overwrite',
  updatedAt = existingState.updatedAt,
): AppState {
  if (preview.headerErrors.length) return existingState
  const occupied = new Set(existingState.rates.map(rateKey))
  const conflicts = new Set(preview.duplicates.filter(d => d.existing).map(d => d.row))
  const changes = new Map<string, StoredRate>()
  for (const { row, rate } of preview.validRows) {
    const key = rateKey(rate)
    if (duplicatePolicy !== 'overwrite' && (occupied.has(key) || conflicts.has(row) || changes.has(key))) continue
    changes.set(key, rate)
  }
  if (!changes.size) return existingState
  const retained = existingState.rates.filter(rate => !changes.has(rateKey(rate)))
  return AppStateSchema.parse({ ...existingState, rates: [...retained, ...changes.values()], updatedAt })
}

type UrlError = 'invalid_url' | 'https_required' | 'credentials'
type FetchError = UrlError | 'http_error' | 'html' | 'too_large' | 'network' | 'timeout' | 'invalid_redirect'
type Failure = { ok: false, code: FetchError, status?: number }

export function validatePublishedCsvUrl(rawUrl: string): { ok: true, url: string } | { ok: false, code: UrlError } {
  const input = rawUrl.trim()
  try {
    const url = new URL(input)
    if (url.protocol !== 'https:') return { ok: false, code: 'https_required' }
    if (!/^https:\/\/[^/\\\s]/i.test(input) || /[\\\r\n\t]/.test(input)) return { ok: false, code: 'invalid_url' }
    if (url.username || url.password) return { ok: false, code: 'credentials' }
    return { ok: true, url: url.href }
  } catch {
    return { ok: false, code: 'invalid_url' }
  }
}

export const MAX_CSV_BYTES = 2 * 1024 * 1024

export async function fetchPublishedCsv(
  url: string, fetchImpl: typeof fetch = globalThis.fetch,
): Promise<{ ok: true, csv: string } | Failure> {
  const checked = validatePublishedCsvUrl(url)
  if (!checked.ok) return checked
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetchImpl(checked.url, {
      signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
    })
    function reject(code: FetchError): Failure {
      void response.body?.cancel().catch(() => {})
      return { ok: false, code, status: response.status }
    }
    if ((response.url || response.redirected) && !validatePublishedCsvUrl(response.url).ok) return reject('invalid_redirect')
    if (!response.ok) return reject('http_error')
    if (/html/i.test(response.headers.get('content-type') ?? '')) return reject('html')
    if (Number(response.headers.get('content-length')) > MAX_CSV_BYTES) return reject('too_large')

    // Check actual bytes too, including chunked and decompressed responses.
    const reader = response.body?.getReader()
    const decoder = new TextDecoder()
    let size = 0
    let csv = ''
    if (reader) {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > MAX_CSV_BYTES) {
          void reader.cancel().catch(() => {})
          return { ok: false, code: 'too_large' }
        }
        csv += decoder.decode(value, { stream: true })
      }
      csv += decoder.decode()
    }
    if (/^\s*</.test(csv)) return { ok: false, code: 'html' }
    return { ok: true, csv }
  } catch {
    return { ok: false, code: controller.signal.aborted ? 'timeout' : 'network' }
  } finally {
    clearTimeout(timer)
  }
}
