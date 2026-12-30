// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import markets from '../data/markets.json'
import seed from '../data/rates-seed.json'
import { escapeCsvCell, serializeRatesToCsv } from '../src/lib/csv-export'
import {
  applyImportPreview, fetchPublishedCsv, MAX_CSV_BYTES, previewCsvImport, validatePublishedCsvUrl,
} from '../src/lib/csv-import'
import { RatesSeedSchema } from '../src/lib/schemas'
import { createAppState, type StoredRate } from '../src/lib/storage'

const { rates } = RatesSeedSchema.parse(seed)
const onion = rates[0]
const header = serializeRatesToCsv([], { bom: false }).trimEnd()
const lookup = {
  marketIds: new Set(markets.markets.map(m => m.id)),
  commodityIds: new Set(seed.commodities.map(c => c.id)),
}

// Use the exporter's column order but allow deliberately invalid test cells.
function row(changes: Record<string, string | number> = {}) {
  const values: Record<string, string | number | boolean | null> = { ...onion, ...changes }
  return header.split(',').map(key => escapeCsvCell(values[key])).join(',')
}

beforeEach(() => { vi.setSystemTime(new Date('2026-12-30T00:00:00Z')) })
afterEach(() => { vi.useRealTimers() })

describe('CSV records', () => {
  it('rejects future observations but accepts the cutoff day', () => {
    const csv = [header, row(), row({ observedDate: '2099-12-31' })].join('\n')
    const preview = previewCsvImport(csv, { todayIsoDate: onion.observedDate })
    expect(preview.validRows.map(r => r.rate)).toEqual([onion])
    expect(preview.invalidRows).toEqual([{ row: 3, code: 'future_date', column: 'observedDate' }])
  })

  it('advances the cutoff at midnight in Nanded', () => {
    const csv = serializeRatesToCsv([onion])
    vi.setSystemTime(new Date('2026-12-27T18:29:59Z'))
    expect(previewCsvImport(csv).invalidRows[0].code).toBe('future_date')
    vi.setSystemTime(new Date('2026-12-27T18:30:00Z'))
    expect(previewCsvImport(csv).stats.valid).toBe(1)
  })

  it('round-trips all seed rates and a local manual rate with their exact provenance', () => {
    const manual: StoredRate = { ...onion, observedDate: '2026-12-29', source: 'manual',
      verificationStatus: 'unverified', sourceNote: 'कांदा, "प्याज"\r\nनांदेड' }
    const records = [...rates, manual]
    const csv = serializeRatesToCsv(records)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    const result = previewCsvImport(csv + '\r\n\n', lookup)
    expect(result.headerErrors).toEqual([])
    expect(result.stats).toEqual({ total: 15, valid: 15, invalid: 0, converted: 0, duplicates: 0 })
    expect(result.validRows.map(r => r.rate)).toEqual(records)
    expect(result.validRows[7].rate.modalPrice).toBe(31.14)
  })

  it('preserves ambiguous apostrophes and keeps formula guards stable on re-export', () => {
    const csv = serializeRatesToCsv(['=SUM(A1)', "'text", "'+literal"].map(sourceNote => ({ ...onion, sourceNote })))
    const records = previewCsvImport(csv).validRows.map(r => r.rate)
    expect(records.map(r => r.sourceNote)).toEqual(["'=SUM(A1)", "'text", "'+literal"])
    expect(serializeRatesToCsv(records)).toBe(csv)
  })

  it('accepts reordered headers and treats unguarded formula text as inert', () => {
    const csv = [header, row({ sourceNote: 'plain' }).replace('plain', '=1+1')]
      .map(line => line.split(',').reverse().join(',')).join('\n')
    const result = previewCsvImport(csv)
    expect(result.validRows[0].rate.sourceNote).toBe('=1+1')
    expect(serializeRatesToCsv([result.validRows[0].rate])).toContain(",'=1+1,")
  })

  it.each([
    ['\uFEFF\r\n', 'empty_file', undefined],
    [header.slice(header.indexOf(',') + 1), 'missing_header', 'marketId'],
    [header + ',marketId', 'duplicate_header', 'marketId'],
    [header + ',extra', 'unexpected_header', 'extra'],
    ['"unterminated', 'malformed_header', undefined],
  ])('blocks invalid headers (%s)', (line, code, column) => {
    const preview = previewCsvImport(line ? line + (column ? '\n' + row() : '') : '')
    expect(preview.headerErrors[0]).toEqual({ code, column })
    expect(preview.validRows).toEqual([])
  })

  it('reports exact record numbers across multiline notes and mixed invalid rows', () => {
    const csv = [header, row({ sourceNote: 'a\nb' }), row({ minPrice: 86 }), row({ maxPrice: 84 }),
      row({ minPrice: -1 }), row({ modalPrice: 'NaN' }), row({ observedDate: '2026-02-30' }),
      row({ marketId: 'unknown' }), row({ commodityId: 'unknown' }), row({ priceType: 'market' }),
      row({ maxPrice: '1e999' }), row({ originalPrice: '' }), row({ unit: 'bag' }),
      row({ isSyntheticDemo: 'true' }), row({ source: 'live' }), row({ grade: 'A' })].join('\n')
    const preview = previewCsvImport(csv, lookup)
    expect(preview.validRows.map(r => r.row)).toEqual([2, 16])
    expect(preview.invalidRows.map(r => [r.row, r.code])).toEqual([
      [3, 'price_range'], [4, 'price_range'], [5, 'invalid_price'], [6, 'invalid_price'],
      [7, 'invalid_date'], [8, 'unknown_market'], [9, 'unknown_commodity'], [10, 'invalid_rate'],
      [11, 'invalid_price'], [12, 'invalid_price'], [13, 'invalid_unit'], [14, 'invalid_rate'], [15, 'invalid_rate'],
    ])
  })

  it('isolates broken quotes and short rows without applying partial records', () => {
    const preview = previewCsvImport([header, 'bad"quote', 'short', row(), '"unfinished'].join('\n'))
    expect(preview.invalidRows.map(r => r.code)).toEqual(['malformed_csv', 'column_count', 'malformed_csv'])
    expect(preview.validRows.map(r => r.row)).toEqual([4])
  })

  it('converts raw quintal ranges exactly once and preserves the original price', () => {
    const raw = (unit: string, originalPrice: number) => row({
      unit, originalUnit: 'quintal', originalPrice,
      minPrice: originalPrice - 1, modalPrice: originalPrice, maxPrice: originalPrice + 1,
    })
    const csv = [header, raw('quintal', 3114), raw('per_quintal', 2147), row({ unit: 'per_kg' }),
      row({ unit: 'quintal' })].join('\n')
    const preview = previewCsvImport(csv)
    expect(preview.stats.converted).toBe(2)
    expect(preview.validRows.map(r => r.rate)).toMatchObject([
      { originalPrice: 3114, originalUnit: 'quintal', unit: 'kg', minPrice: 31.13, modalPrice: 31.14, maxPrice: 31.15 },
      { originalPrice: 2147, unit: 'kg', modalPrice: 21.47 },
      onion,
    ])
    expect(preview.invalidRows[0].code).toBe('invalid_unit')
    expect(csv).toContain('3114')
  })
})

describe('preview and explicit apply', () => {
  const state = { ...createAppState('2026-12-29T00:00:00Z'), rates: [onion] }
  const csv = [header, row({ sourceNote: 'replacement' }), row({ grade: 'A', sourceNote: 'first' }),
    row({ grade: 'A', sourceNote: 'last' }), row({ variety: 'red' }), row({ minPrice: 100 })].join('\n')
  const preview = previewCsvImport(csv, { existingRates: state.rates })

  it('distinguishes existing and intra-file duplicates, grades and varieties', () => {
    expect(preview.duplicates).toEqual([{ row: 2, existing: true }, { row: 4, existing: false, firstRow: 3 }])
    expect(preview.stats).toEqual({ total: 5, valid: 4, invalid: 1, duplicates: 2, converted: 0 })
  })

  it.each(['skip', 'overwrite'] as const)('%s applies only valid rows without changing inputs', policy => {
    const before = structuredClone({ state, preview })
    const timestamp = '2026-12-30T00:00:00Z'
    const result = applyImportPreview(state, preview, policy, timestamp)
    expect(result.updatedAt).toBe(timestamp)
    expect(result.rates).toHaveLength(3)
    expect(result.rates[0].sourceNote).toBe(policy === 'skip' ? onion.sourceNote : 'replacement')
    expect(result.rates[1].sourceNote).toBe(policy === 'skip' ? 'first' : 'last')
    expect(result.rates[2].variety).toBe('red')
    expect({ state, preview }).toEqual(before)
  })

  it('tracks both conflicts when a raw quintal row normalizes to an existing kg key', () => {
    const raw = row({ originalPrice: 8500, originalUnit: 'quintal', unit: 'quintal',
      minPrice: 8500, modalPrice: 8500, maxPrice: 8500 })
    const batch = previewCsvImport([header, row(), raw].join('\n'), { existingRates: state.rates })
    expect(batch.duplicates[1]).toEqual({ row: 3, existing: true, firstRow: 2 })
    expect(applyImportPreview(state, batch, 'skip')).toEqual(state)
    expect(applyImportPreview(state, batch, 'overwrite').rates).toMatchObject([
      { modalPrice: 85, originalPrice: 8500, originalUnit: 'quintal', unit: 'kg' },
    ])
  })

  it('skips seed collisions and checks newly occupied keys at apply time', () => {
    const empty = createAppState()
    const csv = serializeRatesToCsv([onion])
    expect(applyImportPreview(empty, previewCsvImport(csv, { existingRates: rates }), 'skip')).toEqual(empty)
    expect(applyImportPreview(state, previewCsvImport(csv), 'skip')).toEqual(state)
    expect(applyImportPreview(state, previewCsvImport('wrong'), 'overwrite')).toEqual(state)
  })
})

describe('published CSV', () => {
  const url = 'https://docs.google.com/spreadsheets/d/e/example/pub?output=csv'
  it.each(['http://example.org/file', 'javascript:void(0)', 'file:///file', 'not a url',
    'https://', 'https:example.org', 'https://user:pass@example.org/file'])('rejects %s before fetching', async input => {
    const fetchImpl = vi.fn()
    expect(validatePublishedCsvUrl(input).ok).toBe(false)
    expect((await fetchPublishedCsv(input, fetchImpl)).ok).toBe(false)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('accepts public HTTPS CSV hosts, omits credentials and reads UTF-8', async () => {
    expect(validatePublishedCsvUrl('https://example.org/data.csv').ok).toBe(true)
    const csv = header + '\n' + row({ sourceNote: 'कांदा' })
    const fetchImpl = vi.fn(async () => new Response(csv))
    expect(await fetchPublishedCsv(url, fetchImpl)).toEqual({ ok: true, csv })
    expect(fetchImpl).toHaveBeenCalledWith(url, expect.objectContaining({ credentials: 'omit' }))
  })

  it.each([
    ['text/html; charset=utf-8', 'login'],
    ['application/xhtml+xml', 'error'],
    ['text/csv', ' \n<!DOCTYPE html>'],
    ['text/plain', '\uFEFF <HTML lang="hi">'],
    ['text/csv', '<!--login--><form>'],
  ])('rejects HTML %s %s', async (type, body) => {
    const result = await fetchPublishedCsv(url, async () => new Response(body, { headers: { 'Content-Type': type } }))
    expect(result).toMatchObject({ ok: false, code: 'html' })
  })

  it('checks final HTTPS redirect destinations', async () => {
    const response = new Response(header)
    Object.defineProperty(response, 'url', { value: 'http://example.org/file' })
    expect(await fetchPublishedCsv(url, async () => response)).toMatchObject({ ok: false, code: 'invalid_redirect' })
  })

  it('returns HTTP and network failures as data', async () => {
    expect(await fetchPublishedCsv(url, async () => new Response('', { status: 403 })))
      .toEqual({ ok: false, code: 'http_error', status: 403 })
    expect(await fetchPublishedCsv(url, async () => { throw new TypeError('offline') }))
      .toEqual({ ok: false, code: 'network' })
  })

  it('aborts a stalled request and reports the timeout', async () => {
    vi.useFakeTimers()
    try {
      const pending = fetchPublishedCsv(url, (_, init) => new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      }))
      await vi.advanceTimersByTimeAsync(15000)
      expect(await pending).toEqual({ ok: false, code: 'timeout' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('bounds both advertised size and streamed bytes without a size header', async () => {
    const declared = new Response('', { headers: { 'Content-Length': String(MAX_CSV_BYTES + 1) } })
    const actual = new Response('₹'.repeat(Math.ceil(MAX_CSV_BYTES / 3)))
    for (const response of [declared, actual]) {
      expect(await fetchPublishedCsv(url, async () => response)).toMatchObject({ ok: false, code: 'too_large' })
    }
  })
})
