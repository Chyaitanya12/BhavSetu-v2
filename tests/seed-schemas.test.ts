import { describe, expect, it } from 'vitest'
import markets from '../data/markets.json'
import rates from '../data/rates-seed.json'
import trends from '../data/trends-demo.json'
import vendors from '../data/vendors-seed.json'
import {
  CommunityReportSchema,
  ImportBatchSchema,
  MarketsSeedSchema,
  OrderDraftSchema,
  RateEntrySchema,
  RatesSeedSchema,
  SeedDataSchema,
  TrendsDemoSchema,
  VendorsSeedSchema,
} from '../src/lib/schemas'

const seeds = { markets, rates, vendors, trends }

describe('bundled JSON', () => {
  it('has 23 unique markets with the expected tier and schedule breakdown', () => {
    const { markets: rows } = MarketsSeedSchema.parse(markets)
    expect(rows).toHaveLength(23)
    expect(new Set(rows.map(m => m.id)).size).toBe(23)
    expect(rows.filter(m => m.tier === 'main_mandi')).toHaveLength(2)
    expect(rows.filter(m => m.tier === 'taluka_apmc')).toHaveLength(15)
    const local = rows.filter(m => m.tier === 'city_local')
    expect(local).toHaveLength(6)
    for (const m of local) {
      expect(m.weeklyBazarStatus).toBe('unverified')
      expect(m.weeklyBazarDays).toEqual([])
    }
  })

  it('keeps seven commodities and one retail and wholesale reference per commodity', () => {
    const seed = RatesSeedSchema.parse(rates)
    const ids = seed.commodities.map(c => c.id)
    expect(ids.sort()).toEqual(['bhindi', 'brinjal', 'cabbage', 'cauliflower', 'onion', 'potato', 'tomato'])
    expect(seed.rates).toHaveLength(14)
    for (const type of ['retail', 'wholesale']) {
      const rows = seed.rates.filter(r => r.priceType === type)
      expect(rows.map(r => r.commodityId).sort()).toEqual(ids)
      for (const r of rows) {
        expect(r.verificationStatus).toBe('reference')
        expect(r.observedDate).toBe(type === 'retail' ? '2026-12-28' : '2026-12-22')
        expect(r.marketId).toBe(type === 'retail' ? 'itwara-bazar' : 'apmc-hadgaon-tamsa')
      }
    }
  })

  it('permits only the three demo contacts and consistent stock quantities', () => {
    const profiles = VendorsSeedSchema.parse(vendors).vendors
    expect(profiles.map(v => v.whatsappNumber).sort()).toEqual([
      '919000000001', '919000000002', '919000000003',
    ])
    expect(profiles.every(v => v.isDemoContact)).toBe(true)
    const offerings = profiles.flatMap(v => v.offerings)
    const unavailable = offerings.filter(o => o.availabilityStatus === 'out_of_stock')
    expect(unavailable.length).toBeGreaterThan(0)
    for (const item of unavailable) expect(item.availableQty).toBe(0)
  })

  it('keeps three synthetic 30-day series separate from references', () => {
    const demo = TrendsDemoSchema.parse(trends)
    expect(demo.isSyntheticDemo).toBe(true)
    expect(demo.verificationStatus).toBe('synthetic_demo')
    expect(demo.series.map(s => s.commodityId).sort()).toEqual(['onion', 'potato', 'tomato'])
    const days = Array.from({ length: 30 }, (_, i) =>
      new Date(Date.UTC(2026, 10, 29 + i)).toISOString().slice(0, 10))
    for (const s of demo.series) expect(s.points.map(p => p.observedDate)).toEqual(days)
  })

  it('resolves all market and commodity references across the four files', () => {
    const data = SeedDataSchema.parse(seeds)
    const marketIds = new Set(data.markets.markets.map(m => m.id))
    const commodityIds = new Set(data.rates.commodities.map(c => c.id))
    const rows = [...data.rates.rates, ...data.trends.series]
    for (const row of [...rows, ...data.vendors.vendors]) {
      expect(marketIds.has(row.marketId)).toBe(true)
    }
    for (const row of [...rows, ...data.vendors.vendors.flatMap(v => v.offerings)]) {
      expect(commodityIds.has(row.commodityId)).toBe(true)
    }
  })
})

describe('invalid inputs', () => {
  it.each([
    ['min above modal', { minPrice: 86 }],
    ['max below modal', { maxPrice: 84 }],
    ['negative price', { minPrice: -1 }],
    ['NaN', { modalPrice: NaN }],
    ['infinity', { maxPrice: Infinity }],
    ['impossible date', { observedDate: '2026-02-29' }],
    ['malformed date', { observedDate: '28/12/2026' }],
    ['wrong verification status', { verificationStatus: 'synthetic_demo' }],
  ])('rejects a rate with %s', (_, change) => {
    expect(RateEntrySchema.safeParse({ ...rates.rates[0], ...change }).success).toBe(false)
  })

  it('requires the nullable fields and the source', () => {
    const row = { ...rates.rates[0] }
    for (const key of ['variety', 'grade', 'source']) {
      const incomplete = { ...row }
      Reflect.deleteProperty(incomplete, key)
      expect(RateEntrySchema.safeParse(incomplete).success).toBe(false)
    }
  })

  it('rejects double conversion of reference prices', () => {
    const row = rates.rates.find(r => r.originalUnit === 'quintal')!
    const perKg = row.modalPrice / 100
    const converted = { ...row, minPrice: perKg, modalPrice: perKg, maxPrice: perKg }
    expect(RatesSeedSchema.safeParse({ ...rates, rates: [converted] }).success).toBe(false)
  })

  it('rejects duplicate IDs in each catalogue', () => {
    const bad = structuredClone(seeds)
    for (const rows of [bad.markets.markets, bad.rates.commodities, bad.vendors.vendors]) {
      rows[1].id = rows[0].id
    }
    expect(MarketsSeedSchema.safeParse(bad.markets).success).toBe(false)
    expect(RatesSeedSchema.safeParse(bad.rates).success).toBe(false)
    expect(VendorsSeedSchema.safeParse(bad.vendors).success).toBe(false)
  })

  it('rejects an assumed daily schedule on a city market', () => {
    const bad = structuredClone(markets)
    const city = bad.markets.find(m => m.tier === 'city_local')!
    city.weeklyBazarStatus = 'daily'
    expect(MarketsSeedSchema.safeParse(bad).success).toBe(false)
  })

  it('reports dangling references at the relevant fields, including nested offerings', () => {
    const bad = structuredClone(seeds)
    bad.rates.rates[0].marketId = 'missing'
    bad.rates.rates[0].commodityId = 'missing'
    bad.vendors.vendors[0].marketId = 'missing'
    bad.vendors.vendors[0].offerings[0].commodityId = 'missing'
    bad.trends.series[0].marketId = 'missing'
    bad.trends.series[0].commodityId = 'missing'
    const result = SeedDataSchema.safeParse(bad)
    expect(result.error?.issues.map(i => i.path.join('.')).sort()).toEqual([
      'rates.rates.0.commodityId',
      'rates.rates.0.marketId',
      'trends.series.0.commodityId',
      'trends.series.0.marketId',
      'vendors.vendors.0.marketId',
      'vendors.vendors.0.offerings.0.commodityId',
    ])
  })

  it.each([
    { whatsappNumber: '000000000000' },
    { isDemoContact: false },
    { updatedAt: '2026-12-28T11:00:00' },
  ])('rejects an invalid vendor override %j', change => {
    const profile = { ...vendors.vendors[0], ...change }
    expect(VendorsSeedSchema.safeParse({ ...vendors, vendors: [profile] }).success).toBe(false)
  })

  it('rejects positive inventory on out-of-stock items', () => {
    const bad = structuredClone(vendors)
    bad.vendors[0].offerings[0].availabilityStatus = 'out_of_stock'
    expect(VendorsSeedSchema.safeParse(bad).success).toBe(false)
  })

  it('rejects duplicate trend dates and missing demo flags', () => {
    const bad = structuredClone(trends)
    const points = bad.series[0].points
    points[1].observedDate = points[0].observedDate
    expect(TrendsDemoSchema.safeParse(bad).success).toBe(false)
    expect(TrendsDemoSchema.safeParse({ ...trends, isSyntheticDemo: undefined }).success).toBe(false)
  })
})

describe('workflow shapes', () => {
  const quote = {
    marketId: 'itwara-bazar', commodityId: 'onion', variety: null, grade: null,
    priceType: 'retail', observedDate: '2026-12-28', originalPrice: 32,
    originalUnit: 'kg', unit: 'kg', minPrice: 30, modalPrice: 32, maxPrice: 34,
  }

  it('accepts fractional order quantities without buyer contact fields', () => {
    const order = {
      vendorId: 'demo-farmer-1', marketId: 'apmc-hadgaon-tamsa', locale: 'mr',
      items: [{ commodityId: 'onion', quantity: 0.5, unit: 'kg' }],
    }
    expect(OrderDraftSchema.safeParse(order).success).toBe(true)
    expect(OrderDraftSchema.safeParse({ ...order, phone: '' }).success).toBe(false)
  })

  it('allows pending reports with no baseline and checks the inclusive outlier flag', () => {
    const pending = {
      proposedRate: quote, baseline: null, baselineSource: null,
      deviationPct: null, isOutlier: false, reviewStatus: 'pending_review',
    }
    expect(CommunityReportSchema.safeParse(pending).success).toBe(true)
    const report = { ...pending, baseline: 20, baselineSource: 'market_median', deviationPct: 60 }
    expect(CommunityReportSchema.safeParse(report).success).toBe(false)
    expect(CommunityReportSchema.safeParse({ ...report, isOutlier: true }).success).toBe(true)
  })

  it('requires a signed deviation matching the proposed price at the lower threshold', () => {
    const report = {
      proposedRate: quote, baseline: 80, baselineSource: 'tier_median',
      deviationPct: -60, isOutlier: true, reviewStatus: 'pending_review',
    }
    expect(CommunityReportSchema.safeParse(report).success).toBe(true)
    expect(CommunityReportSchema.safeParse({ ...report, deviationPct: 60 }).success).toBe(false)
    expect(CommunityReportSchema.safeParse({ ...report, baseline: 0 }).success).toBe(false)
  })

  it('accepts a 60% increase from 20.50 to 32.80 despite decimal rounding', () => {
    const report = {
      proposedRate: { ...quote, originalPrice: 32.8, modalPrice: 32.8 },
      baseline: 20.5, baselineSource: 'market_median',
      deviationPct: 60, isOutlier: true, reviewStatus: 'pending_review',
    }
    expect(CommunityReportSchema.safeParse(report).success).toBe(true)
  })

  it('validates normalized quotes within an import preview', () => {
    const batch = {
      id: 'batch-1', sourceType: 'csv', parsedRows: [['onion', '32']], preview: [quote],
      rowErrors: [], duplicateDecisions: [], applyStatus: 'preview',
    }
    expect(ImportBatchSchema.safeParse(batch).success).toBe(true)
    const preview = [{ ...quote, modalPrice: NaN }]
    expect(ImportBatchSchema.safeParse({ ...batch, preview }).success).toBe(false)
  })
})
