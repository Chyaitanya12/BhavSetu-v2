import { describe, expect, it } from 'vitest'
import rateSeed from '../data/rates-seed.json'
import trendSeed from '../data/trends-demo.json'
import { calculateBasket, sanitizeBasketItems } from '../src/lib/basket'
import { buildComparisonRows } from '../src/lib/pricing'
import { RatesSeedSchema, TrendsDemoSchema } from '../src/lib/schemas'
import { selectTrendSeries } from '../src/lib/trends'
import type { RateEntry } from '../src/types'

const { commodities, rates } = RatesSeedSchema.parse(rateSeed)
const trends = TrendsDemoSchema.parse(trendSeed)
const referenceDate = '2026-12-29'
const halfKg = { commodityId: 'onion', quantityKg: 0.5 }

// Comparable test quotes are independent of the two reference markets.
function quote(commodityId: string, priceType: RateEntry['priceType'], price: number): RateEntry {
  return {
    commodityId, priceType, marketId: 'apmc-nanded', observedDate: referenceDate,
    variety: null, grade: null, originalUnit: 'kg', unit: 'kg',
    originalPrice: price, minPrice: price, modalPrice: price, maxPrice: price,
    source: 'seed_reference', sourceNote: 'Test fixture', verificationStatus: 'reference', isSyntheticDemo: false,
  }
}

describe('household basket', () => {
  const retail = quote('onion', 'retail', 30)
  const wholesale = quote('onion', 'wholesale', 20)
  const pair = buildComparisonRows(commodities, [retail, wholesale], referenceDate)

  it('returns empty totals and distinguishes unavailable savings from zero savings', () => {
    expect(calculateBasket([], pair)).toEqual({
      items: [], itemCount: 0, totalRetail: 0, totalWholesale: 0,
      totalComparableRetail: 0, totalComparableWholesale: 0, totalSavings: null,
      pricedRetailCount: 0, pricedWholesaleCount: 0, comparableCount: 0,
      missingRetailIds: [], missingWholesaleIds: [], hasDateMismatch: false,
    })
  })

  it('excludes zero, negative, invalid and nonfinite inputs before pricing', () => {
    const invalid = [0, -1, NaN, Infinity, -Infinity].map(quantityKg => ({ ...halfKg, quantityKg }))
    expect(sanitizeBasketItems([null, {}, { ...halfKg, commodityId: ' ' }, { ...halfKg, quantityKg: '1' }]))
      .toEqual([])
    expect(calculateBasket([...invalid, halfKg], pair)).toEqual(calculateBasket([halfKg], pair))
  })

  it('keeps an overflowing product out of all totals and comparisons', () => {
    const result = calculateBasket([{ ...halfKg, quantityKg: Number.MAX_VALUE }], pair)
    expect(result.items[0]).toMatchObject({ retailTotal: null, wholesaleTotal: null, savings: null, markupPct: null })
    expect(result).toMatchObject({ totalRetail: 0, totalWholesale: 0, totalSavings: null, comparableCount: 0 })
  })

  it('prices 500 g on both sides and uses the unit-price markup', () => {
    const result = calculateBasket([halfKg], pair)
    expect(result.items).toEqual([{
      ...halfKg, retailTotal: 15, wholesaleTotal: 10, savings: 5, markupPct: 50, hasDateMismatch: false,
    }])
    expect(result).toMatchObject({ totalComparableRetail: 15, totalComparableWholesale: 10, totalSavings: 5 })
  })

  it('rounds half-paise ties after multiplication and adds the rounded amounts exactly', () => {
    const rows = buildComparisonRows(commodities, [
      quote('onion', 'retail', 2.01), quote('onion', 'wholesale', 1.99),
      quote('potato', 'retail', 12.34), quote('potato', 'wholesale', 13.14),
    ], referenceDate)
    const result = calculateBasket([halfKg, { commodityId: 'potato', quantityKg: 0.25 }], rows)
    expect(result.items[0]).toMatchObject({ retailTotal: 1.01, wholesaleTotal: 1, savings: 0.01 })
    expect(result.items[1]).toMatchObject({ retailTotal: 3.09, wholesaleTotal: 3.29, savings: -0.2 })
    expect(result).toMatchObject({ totalRetail: 4.1, totalWholesale: 4.29, totalSavings: -0.19, comparableCount: 2 })
  })

  it('reports missing sides and unknown items while comparing only the common subset', () => {
    const rows = buildComparisonRows(commodities, [
      retail, wholesale, quote('potato', 'retail', 25), quote('tomato', 'wholesale', 18),
    ], referenceDate)
    const items = ['onion', 'potato', 'tomato', 'unknown'].map(commodityId => ({ commodityId, quantityKg: 1 }))
    const result = calculateBasket(items, rows)
    expect(result).toMatchObject({
      itemCount: 4, pricedRetailCount: 2, pricedWholesaleCount: 2, comparableCount: 1,
      totalRetail: 55, totalWholesale: 38, totalComparableRetail: 30, totalComparableWholesale: 20,
      totalSavings: 10, missingRetailIds: ['tomato', 'unknown'], missingWholesaleIds: ['potato', 'unknown'],
    })
    expect(result.items[1]).toMatchObject({ retailTotal: 25, wholesaleTotal: null, savings: null })
    expect(result.items[2]).toMatchObject({ retailTotal: null, wholesaleTotal: 18, savings: null })
  })

  it('reprices the same item when the selected market changes', () => {
    const at = (id: string) => calculateBasket([halfKg], buildComparisonRows(commodities, rates, referenceDate, id))
    expect(at('itwara-bazar')).toMatchObject({
      totalRetail: 42.5, pricedWholesaleCount: 0, missingWholesaleIds: ['onion'], totalSavings: null,
    })
    expect(at('apmc-hadgaon-tamsa')).toMatchObject({
      totalWholesale: 15.57, pricedRetailCount: 0, missingRetailIds: ['onion'], totalSavings: null,
    })
  })

  it('keeps a genuine zero saving, but excludes zero wholesale and nonmatching quotes', () => {
    const price = (entry: RateEntry) =>
      calculateBasket([halfKg], buildComparisonRows(commodities, [retail, entry], referenceDate))
    expect(price(quote('onion', 'wholesale', 30))).toMatchObject({ comparableCount: 1, totalSavings: 0 })
    for (const entry of [
      quote('onion', 'wholesale', 0), { ...wholesale, grade: 'A' },
      { ...wholesale, marketId: 'itwara-bazar' }, { ...wholesale, observedDate: '2026-12-28' },
    ]) {
      expect(price(entry)).toMatchObject({
        hasDateMismatch: false, comparableCount: 0, totalSavings: null, items: [{ savings: null, markupPct: null }],
      })
    }
  })

  it('reports both reference totals and the six-day mismatch without claiming savings', () => {
    const rows = buildComparisonRows(commodities, rates, referenceDate)
    const items = commodities.map(c => ({ commodityId: c.id, quantityKg: 1 }))
    const result = calculateBasket(items, rows)
    expect(result).toMatchObject({
      itemCount: 7, pricedRetailCount: 7, pricedWholesaleCount: 7, comparableCount: 0,
      totalRetail: 396, totalWholesale: 180.91, totalComparableRetail: 0, totalComparableWholesale: 0,
      totalSavings: null, hasDateMismatch: true, missingRetailIds: [], missingWholesaleIds: [],
    })
    for (const line of result.items) {
      expect(line).toMatchObject({ savings: null, markupPct: null, hasDateMismatch: true })
    }
  })
})

describe('synthetic price trends', () => {
  describe.each([7, 30] as const)('%i-day window', range => {
    it.each(['onion', 'potato', 'tomato'])('selects both dated curves for %s with synthetic metadata', commodityId => {
      const series = trends.series.find(s => s.commodityId === commodityId)!
      for (const rateType of ['retail', 'wholesale'] as const) {
        const result = selectTrendSeries(trends, { commodityId, range, marketId: 'apmc-nanded', rateType })
        expect(result).toMatchObject({
          commodityId, range, rateType, marketId: 'apmc-nanded', referenceDate: '2026-12-28',
          verificationStatus: 'synthetic_demo', isSyntheticDemo: true, disclaimer: trends.disclaimer,
          currency: 'INR', unit: 'kg', schemaVersion: 1,
        })
        expect(result.points).toHaveLength(range)
        expect(result.points).toEqual(series.points.slice(-range))
        expect(result.points[0].observedDate).toBe(range === 7 ? '2026-12-22' : '2026-11-29')
        const prices = result.points.map(p => rateType === 'retail' ? p.retailModal : p.wholesaleModal)
        expect(Object.values(result.summary).every(Number.isFinite)).toBe(true)
        expect(result.summary).toMatchObject({
          minPrice: Math.min(...prices), maxPrice: Math.max(...prices),
          startPrice: prices[0], endPrice: prices[range - 1],
        })
        const change = prices[range - 1] - prices[0]
        expect(result.summary.changeAbsolute).toBeCloseTo(change, 8)
        expect(result.summary.changePct).toBeCloseTo(100 * change / prices[0], 8)
      }
    })
  })

  it('sorts before slicing without mutating the original order and defaults to retail', () => {
    const source = trends.series[0]
    const points = [...source.points].reverse()
    const data = { ...trends, series: [{ ...source, points }] }
    const result = selectTrendSeries(data, { commodityId: source.commodityId, range: 7 })
    expect(result.points).toEqual(source.points.slice(-7))
    expect(result.rateType).toBe('retail')
    expect(points[0].observedDate).toBe('2026-12-28')
  })

  it('honors the calendar cutoff without backfilling missing dates or taking future points', () => {
    const source = trends.series[0]
    const points = source.points.filter(p => p.observedDate !== '2026-12-24')
    const data = { ...trends, series: [{ ...source, points }] }
    const result = selectTrendSeries(data, { commodityId: source.commodityId, range: 7, referenceDate: '2026-12-27' })
    expect(result.points.map(p => p.observedDate)).toEqual([
      '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-25', '2026-12-26', '2026-12-27',
    ])
  })

  it('preserves demo metadata with no points and null statistics for an unavailable series', () => {
    for (const query of [{ commodityId: 'unknown' }, { commodityId: 'onion', marketId: 'itwara-bazar' }]) {
      const result = selectTrendSeries(trends, { ...query, range: 30 })
      expect(result.points).toEqual([])
      expect(result.verificationStatus).toBe('synthetic_demo')
      expect(result.summary).toEqual({
        minPrice: null, maxPrice: null, startPrice: null, endPrice: null, changeAbsolute: null, changePct: null,
      })
    }
  })

  it('keeps a short valid history with zero opening price and avoids division by zero', () => {
    const points = [
      { observedDate: '2026-12-22', retailModal: 0, wholesaleModal: 5 },
      { observedDate: '2026-12-23', retailModal: Infinity, wholesaleModal: 6 },
      { observedDate: '2026-12-24', retailModal: 8, wholesaleModal: 7 },
    ]
    const data = { ...trends, series: [{ marketId: 'apmc-nanded', commodityId: 'onion', points }] }
    const result = selectTrendSeries(data, { commodityId: 'onion', range: 7 })
    expect(result.points).toEqual([points[0], points[2]])
    expect(result.summary).toEqual({
      minPrice: 0, maxPrice: 8, startPrice: 0, endPrice: 8, changeAbsolute: 8, changePct: null,
    })
  })
})
