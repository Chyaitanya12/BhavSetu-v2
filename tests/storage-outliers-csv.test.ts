// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import marketSeed from '../data/markets.json'
import rateSeed from '../data/rates-seed.json'
import vendorSeed from '../data/vendors-seed.json'
import { escapeCsvCell, serializeBackupJson, serializeRatesToCsv } from '../src/lib/csv-export'
import { computeMedian, evaluateOutlier, type ReportInput } from '../src/lib/outliers'
import { CommunityReportSchema, MarketsSeedSchema, RatesSeedSchema, VendorsSeedSchema } from '../src/lib/schemas'
import {
  APP_STATE_KEY, AppStateSchema, appendCommunityReport, createAppState, loadAppState,
  resetDemoState, saveAppState, updateVendorOffering, upsertRate, type StorageLike,
} from '../src/lib/storage'
import type { RateEntry } from '../src/types'

const { markets } = MarketsSeedSchema.parse(marketSeed)
const { rates } = RatesSeedSchema.parse(rateSeed)
const { vendors } = VendorsSeedSchema.parse(vendorSeed)
const onion = rates.find(r => r.commodityId === 'onion' && r.priceType === 'retail')!
const now = '2026-12-29T12:00:00+05:30'
const input: ReportInput = {
  commodityId: 'onion', marketId: 'itwara-bazar', rateType: 'retail',
  proposedPrice: 32, observedDate: '2026-12-29',
}

function daily(prices: number[]): RateEntry[] {
  return prices.map((price, i) => ({
    ...onion, observedDate: `2026-12-${28 - i}`, originalPrice: price,
    minPrice: price, modalPrice: price, maxPrice: price,
  }))
}

function memory() {
  const values = new Map<string, string>()
  const storage: StorageLike = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    removeItem: key => { values.delete(key) },
  }
  return storage
}

afterEach(() => vi.unstubAllGlobals())

describe('versioned local overrides', () => {
  const state = createAppState(now)

  it('round-trips all four sections through the default adapter', () => {
    const storage = memory()
    vi.stubGlobal('localStorage', storage)
    expect(APP_STATE_KEY).toBe('bhavsetu:v1:state')
    expect(loadAppState().status).toBe('empty')
    const populated = {
      ...state, rates, vendors, communityReports: [evaluateOutlier(input, markets, [], rates)!.report],
      importBatches: [{
        id: 'batch-1', sourceType: 'csv', parsedRows: [['onion']], preview: [],
        rowErrors: [], duplicateDecisions: [], applyStatus: 'preview',
      }],
    }
    expect(saveAppState(populated)).toEqual({ ok: true, state: populated })
    expect(loadAppState()).toEqual({ status: 'ok', state: populated })
  })

  it.each([
    ['{bad', 'corrupted'], ['null', 'corrupted'], ['{}', 'corrupted'],
    [JSON.stringify({ ...state, version: 99 }), 'unsupported_version'],
    [JSON.stringify({ ...state, rates: [{}] }), 'corrupted'],
    [JSON.stringify({ ...state, updatedAt: 'yesterday' }), 'corrupted'],
  ])('preserves the original bytes for %s', (raw, status) => {
    const storage = memory()
    storage.setItem(APP_STATE_KEY, raw)
    const result = loadAppState(storage)
    expect(result.status).toBe(status)
    expect(AppStateSchema.safeParse(result.state).success).toBe(true)
    expect(storage.getItem(APP_STATE_KEY)).toBe(raw)
  })

  it('recovers independent valid sections without persisting a fallback', () => {
    const storage = memory()
    const broken = JSON.stringify({ ...state, rates, vendors: [{ ...vendors[0], isDemoContact: false }] })
    storage.setItem(APP_STATE_KEY, broken)
    expect(loadAppState(storage)).toEqual({ status: 'corrupted', state: { ...state, rates } })
    expect(storage.getItem(APP_STATE_KEY)).toBe(broken)
  })

  it('does not overwrite a valid save with invalid state', () => {
    const storage = memory()
    saveAppState(state, storage)
    expect(saveAppState({ ...state, importBatches: [{}] }, storage)).toEqual({ ok: false, errorCode: 'invalid_state' })
    expect(loadAppState(storage).state).toEqual(state)
  })

  it('handles blocked reads, writes and removals', () => {
    const blocked = () => { throw Object.assign(new Error(), { name: 'SecurityError' }) }
    const storage = { getItem: blocked, setItem: blocked, removeItem: blocked }
    expect(loadAppState(storage).status).toBe('storage_unavailable')
    expect(saveAppState(state, storage)).toEqual({ ok: false, errorCode: 'storage_unavailable' })
    expect(resetDemoState(storage)).toEqual({ ok: false, errorCode: 'storage_unavailable' })
  })

  it('handles a blocked global storage getter without touching the browser store', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new Error('Blocked') },
    })
    try {
      expect(loadAppState().status).toBe('storage_unavailable')
      expect(saveAppState(state)).toEqual({ ok: false, errorCode: 'storage_unavailable' })
      expect(resetDemoState()).toEqual({ ok: false, errorCode: 'storage_unavailable' })
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original)
      else Reflect.deleteProperty(globalThis, 'localStorage')
    }
  })

  it('reports quota exhaustion separately', () => {
    const storage = memory()
    storage.setItem = () => { throw Object.assign(new Error(), { name: 'QuotaExceededError' }) }
    expect(saveAppState(state, storage)).toEqual({ ok: false, errorCode: 'quota_exceeded' })
  })

  it('resets only the app state, preserving locale and unrelated data', () => {
    const storage = memory()
    storage.setItem('bhavsetu:v1:locale', 'mr')
    storage.setItem('other', 'kept')
    saveAppState(state, storage)
    expect(resetDemoState(storage)).toEqual({ ok: true })
    expect(loadAppState(storage).status).toBe('empty')
    expect(storage.getItem('bhavsetu:v1:locale')).toBe('mr')
    expect(storage.getItem('other')).toBe('kept')
  })

  it('replaces a matching manual quote and preserves separate grades and seed data', () => {
    const manual = { ...onion, source: 'manual', verificationStatus: 'unverified', sourceNote: 'Manual' } as const
    const first = upsertRate(state, manual, now)
    const second = upsertRate(first, { ...manual, sourceNote: 'Correction' }, now)
    const third = upsertRate(second, { ...manual, grade: 'A' }, now)
    expect(state.rates).toEqual([])
    expect(first.rates).toEqual([manual])
    expect(second.rates).toHaveLength(1)
    expect(second.rates[0].sourceNote).toBe('Correction')
    expect(third.rates).toHaveLength(2)
    expect(() => upsertRate(first, { ...manual, minPrice: 999 }, now)).toThrow()
    expect(rates).toEqual(rateSeed.rates)
  })

  it('updates offerings and appends reports without mutating earlier states or accepting reports', () => {
    const vendor = vendors[0]
    const changed = updateVendorOffering(state, vendor, { ...vendor.offerings[0], availableQty: 5 }, now)
    const report = evaluateOutlier(input, markets, [], rates)!.report
    const next = appendCommunityReport(changed, report, now)
    expect(state.vendors).toEqual([])
    expect(changed.communityReports).toEqual([])
    expect(next.vendors[0].offerings[0].availableQty).toBe(5)
    expect(next.communityReports).toEqual([report])
    expect(next.rates).toEqual([])
    expect(vendors).toEqual(vendorSeed.vendors)
  })
})

describe('community price baselines', () => {
  it('handles odd and even medians, non-finite inputs and overflow without mutation', () => {
    const values = [4, 1, 3, 2]
    expect(computeMedian(values)).toBe(2.5)
    expect(values).toEqual([4, 1, 3, 2])
    expect(computeMedian([NaN, 9, 2, Infinity, 4])).toBe(4)
    expect(computeMedian([])).toBeNull()
    expect(computeMedian([NaN, -Infinity])).toBeNull()
    expect(computeMedian([Number.MAX_VALUE, Number.MAX_VALUE])).toBe(Number.MAX_VALUE)
  })

  it('prefers the local median and includes the seventh preceding day', () => {
    const rows = daily([10, 20, 30])
    rows[2].observedDate = '2026-12-22'
    rows.push({ ...onion, marketId: 'apmc-nanded' })
    expect(evaluateOutlier(input, markets, rows, rates)).toMatchObject({
      baselineSource: 'market_median', baselinePrice: 20, deviationPct: 60, isOutlier: true,
    })
  })

  it('pools the same tier with fewer than three local dates', () => {
    const rows = daily([10, 20, 40])
    rows[2].marketId = 'apmc-nanded'
    rows.push({ ...onion, marketId: 'vazirabad' })
    expect(evaluateOutlier(input, markets, rows, rates)).toMatchObject({
      baselineSource: 'tier_median', baselinePrice: 20,
    })
  })

  it('ignores duplicates, wrong dimensions, stale, future, same-day and invalid observations', () => {
    const rows = daily([10, 20])
    for (const change of [
      { observedDate: '2026-12-21' }, { observedDate: input.observedDate }, { observedDate: '2026-12-30' },
      { grade: 'A' }, { variety: 'red' }, { commodityId: 'potato' }, { marketId: 'vazirabad' },
      { priceType: 'wholesale' as const }, { modalPrice: NaN }, { modalPrice: 0 }, { modalPrice: -1 },
    ]) {
      const extra = { ...daily([1, 2, 3])[2], ...change }
      expect(evaluateOutlier(input, markets, [...rows, rows[0], extra], rates)?.baselineSource).toBe('seed_modal')
    }
  })

  it('uses a matching normalized seed and retains schema precision for storage', () => {
    const result = evaluateOutlier(input, markets, [], rates)!
    expect(result).toMatchObject({ baselineSource: 'seed_modal', baselinePrice: 85, deviationPct: -62.35 })
    expect(CommunityReportSchema.parse(result.report)).toEqual(result.report)
    expect(evaluateOutlier({ ...input, marketId: 'apmc-hadgaon-tamsa', rateType: 'wholesale' }, markets, [], rates)?.baselinePrice).toBe(31.14)
  })

  it('returns pending review with no baseline when no usable matching seed exists', () => {
    const result = evaluateOutlier(input, markets, [], [
      { ...onion, observedDate: '2026-12-30' }, ...daily([0]), { ...onion, marketId: 'apmc-nanded' },
    ])
    expect(result).toMatchObject({
      baselineSource: 'none', baselinePrice: null, deviationPct: null, isOutlier: false,
      reviewStatus: 'pending_review', report: { baselineSource: null, baseline: null },
    })
    expect(CommunityReportSchema.safeParse(result?.report).success).toBe(true)
  })

  it.each([
    [160, 60, true], [40, -60, true], [160.01, 60.01, true], [39.99, -60.01, true],
    [159.99, 59.99, false], [40.01, -59.99, false], [0, -100, true],
  ] as const)('evaluates proposed price %s at an inclusive 60 percent threshold', (proposedPrice, deviationPct, isOutlier) => {
    const result = evaluateOutlier({ ...input, proposedPrice }, markets, daily([90, 100, 110]))
    expect(result).toMatchObject({ deviationPct, isOutlier, reviewStatus: 'pending_review' })
  })

  it.each([-1, NaN, Infinity])('rejects invalid proposal %s', proposedPrice => {
    expect(evaluateOutlier({ ...input, proposedPrice }, markets, [], rates)).toBeNull()
  })
})

describe('CSV and JSON backups', () => {
  it.each(['=SUM(A1)', '+cmd|test', '-1+1', '@IMPORTXML(A1)', '  =1', '\u0001@formula'])('neutralizes %s', value => {
    expect(escapeCsvCell(value)).toBe(value.startsWith(' ') ? `"'${value}"` : "'" + value)
  })

  it.each(['\t=1', '\r+2', '\n@formula', '\ttext'])('protects leading control characters in %j', value => {
    expect(escapeCsvCell(value)).toBe(`"'${value}"`)
  })

  it('quotes delimiters and whitespace and distinguishes numeric negatives from text', () => {
    expect(escapeCsvCell('a,"b"\nc')).toBe('"a,""b""\nc"')
    expect(escapeCsvCell('word ')).toBe('"word "')
    expect(escapeCsvCell(-12.5)).toBe('-12.5')
    expect(escapeCsvCell('-12.5')).toBe("'-12.5")
    expect(escapeCsvCell(NaN)).toBe('')
  })

  it('preserves Devanagari, CRLF, provenance and BOM selection', () => {
    const rows = [{ ...onion, sourceNote: 'कांदा, प्याज' }, { ...onion, sourceNote: '=SUM(A1)' }]
    const plain = serializeRatesToCsv(rows, { bom: false })
    expect(serializeRatesToCsv(rows)).toBe('\uFEFF' + plain)
    expect(plain.startsWith('marketId,commodityId,')).toBe(true)
    expect(plain).toContain('"कांदा, प्याज"')
    expect(plain).toContain("'=SUM(A1)")
    expect(plain.split('\r\n')).toHaveLength(4)
    expect(() => serializeRatesToCsv([{ ...onion, modalPrice: Infinity }])).toThrow()
  })

  it('creates a formatted, validated, round-trippable backup', () => {
    const state = { ...createAppState(now), rates, vendors }
    const backup = serializeBackupJson(state)
    expect(backup).toContain('\n  "version": 1')
    expect(AppStateSchema.parse(JSON.parse(backup))).toEqual(state)
    expect(() => serializeBackupJson({ ...state, version: 99 })).toThrow()
  })
})
