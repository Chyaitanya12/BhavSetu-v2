import { z } from 'zod'

const text = z.string().trim().min(1)
const localizedName = z.strictObject({ en: text, hi: text, mr: text })
const price = z.number().finite().nonnegative()
const quantity = z.number().finite().positive()
const kg = z.literal('kg')
const businessDate = z.iso.date()

function uniqueIds(records: { id: string }[]) {
  return new Set(records.map(({ id }) => id)).size === records.length
}

export const MarketSchema = z.strictObject({
  id: text,
  name: localizedName,
  searchAliases: z.array(text),
  tier: z.enum(['main_mandi', 'city_local', 'taluka_apmc']),
  taluka: text,
  hasWholesaleAuction: z.boolean(),
  // The v1 seeds have no locally confirmed weekdays.
  weeklyBazarDays: z.tuple([]),
  weeklyBazarStatus: z.enum(['daily', 'unverified']),
  notes: text,
}).refine(
  market => market.weeklyBazarStatus === (market.tier === 'main_mandi' ? 'daily' : 'unverified'),
  { path: ['weeklyBazarStatus'], message: 'Unexpected schedule status for this tier' },
)

export const CommoditySchema = z.strictObject({
  id: text,
  name: localizedName,
  category: z.literal('vegetable'),
  unit: kg,
  searchAliases: z.array(text),
})

// Reports and import previews can carry a quote without claiming seed provenance.
const quote = z.strictObject({
  marketId: text,
  commodityId: text,
  variety: text.nullable(),
  grade: text.nullable(),
  priceType: z.enum(['wholesale', 'retail']),
  observedDate: businessDate,
  originalPrice: price,
  originalUnit: z.enum(['kg', 'quintal']),
  unit: kg,
  minPrice: price,
  modalPrice: price,
  maxPrice: price,
}).refine(
  r => r.minPrice <= r.modalPrice && r.modalPrice <= r.maxPrice,
  { path: ['modalPrice'], message: 'Modal price must lie within the price range' },
)

export const RateEntrySchema = quote.safeExtend({
  source: z.enum(['apmc', 'seed_reference']),
  sourceNote: text,
  verificationStatus: z.literal('reference'),
  isSyntheticDemo: z.literal(false),
})

export const OfferingSchema = z.strictObject({
  commodityId: text,
  unit: kg,
  askingPrice: price,
  minQty: quantity,
  availabilityStatus: z.enum(['available', 'low', 'out_of_stock']),
  availableQty: z.number().finite().nonnegative(),
}).refine(
  item => (item.availabilityStatus === 'out_of_stock') === (item.availableQty === 0),
  { path: ['availableQty'], message: 'Quantity and stock status disagree' },
)

export const VendorProfileSchema = z.strictObject({
  id: text,
  displayName: localizedName,
  role: z.enum(['farmer', 'vendor']),
  marketId: text,
  isDemoContact: z.boolean(),
  whatsappNumber: z.enum(['919000000001', '919000000002', '919000000003']),
  deliveryModes: z.array(z.enum(['pickup', 'local_delivery'])).min(1),
  offerings: z.array(OfferingSchema),
  updatedAt: z.iso.datetime({ offset: true }),
})

export const OrderDraftSchema = z.strictObject({
  vendorId: text,
  marketId: text,
  locale: z.enum(['en', 'hi', 'mr']),
  items: z.array(z.strictObject({ commodityId: text, quantity, unit: kg })).min(1),
})

export const CommunityReportSchema = z.strictObject({
  proposedRate: quote,
  baseline: z.number().positive().nullable(),
  baselineSource: z.enum(['market_median', 'tier_median', 'seed_modal']).nullable(),
  deviationPct: z.number().finite().nullable(),
  isOutlier: z.boolean(),
  reviewStatus: z.enum(['pending_review', 'accepted', 'rejected']),
}).refine(report => {
  if (report.baseline === null) {
    return report.baselineSource === null && report.deviationPct === null &&
      !report.isOutlier && report.reviewStatus === 'pending_review'
  }
  if (report.baselineSource === null || report.deviationPct === null) return false
  const deviation = 100 * ((report.proposedRate.modalPrice - report.baseline) / report.baseline)
  // Decimal prices can move an exact 60% change a few floating-point steps either way.
  const tolerance = 8 * Number.EPSILON * Math.max(100, Math.abs(deviation))
  return Number.isFinite(deviation) &&
    Math.abs(report.deviationPct - deviation) <= tolerance &&
    report.isOutlier === (Math.abs(deviation) >= 60 - tolerance)
}, { message: 'Inconsistent baseline, deviation or review state' })

const rowNumber = z.int().positive()
export const ImportBatchSchema = z.strictObject({
  id: text,
  sourceType: z.enum(['csv', 'google_sheet']),
  parsedRows: z.array(z.array(z.string())),
  preview: z.array(quote),
  rowErrors: z.array(z.strictObject({ row: rowNumber, message: text })),
  duplicateDecisions: z.array(z.strictObject({
    row: rowNumber,
    action: z.enum(['skip', 'replace']),
  })),
  applyStatus: z.enum(['preview', 'applied', 'cancelled']),
})

export const TrendPointSchema = z.strictObject({
  observedDate: businessDate,
  wholesaleModal: price,
  retailModal: price,
})

export const TrendSeriesSchema = z.strictObject({
  marketId: text,
  commodityId: text,
  points: z.array(TrendPointSchema).length(30).refine(
    points => points.every((p, i) => i === 0 || p.observedDate > points[i - 1].observedDate),
    { message: 'Trend dates must be unique and chronological' },
  ),
})

const schemaVersion = z.literal(1)
export const MarketsSeedSchema = z.strictObject({
  schemaVersion,
  region: text,
  lastReviewed: businessDate,
  markets: z.array(MarketSchema).refine(uniqueIds, 'Duplicate market ID'),
})

export const RatesSeedSchema = z.strictObject({
  schemaVersion,
  currency: z.literal('INR'),
  disclaimer: text,
  commodities: z.array(CommoditySchema).refine(uniqueIds, 'Duplicate commodity ID'),
  rates: z.array(RateEntrySchema.refine(r => {
    const perKg = r.originalUnit === 'quintal' ? r.originalPrice / 100 : r.originalPrice
    return r.minPrice === perKg && r.modalPrice === perKg && r.maxPrice === perKg
  }, 'Reference prices must equal the single normalized quote')),
})

export const VendorsSeedSchema = z.strictObject({
  schemaVersion,
  isSyntheticDemo: z.literal(true),
  disclaimer: text,
  vendors: z.array(VendorProfileSchema.extend({
    isDemoContact: z.literal(true),
  })).refine(uniqueIds, 'Duplicate vendor ID'),
})

export const TrendsDemoSchema = z.strictObject({
  schemaVersion,
  isSyntheticDemo: z.literal(true),
  verificationStatus: z.literal('synthetic_demo'),
  currency: z.literal('INR'),
  unit: kg,
  disclaimer: text,
  series: z.array(TrendSeriesSchema),
})

// Resolve references only after all four files have passed structural validation.
export const SeedDataSchema = z.strictObject({
  markets: MarketsSeedSchema,
  rates: RatesSeedSchema,
  vendors: VendorsSeedSchema,
  trends: TrendsDemoSchema,
}).superRefine(({ markets, rates, vendors, trends }, ctx) => {
  const marketIds = new Set(markets.markets.map(m => m.id))
  const commodityIds = new Set(rates.commodities.map(c => c.id))

  function checkRefs(row: { marketId?: string; commodityId?: string }, path: (string | number)[]) {
    if (row.marketId !== undefined && !marketIds.has(row.marketId)) {
      ctx.addIssue({ code: 'custom', path: [...path, 'marketId'], message: 'Unknown market' })
    }
    if (row.commodityId !== undefined && !commodityIds.has(row.commodityId)) {
      ctx.addIssue({ code: 'custom', path: [...path, 'commodityId'], message: 'Unknown commodity' })
    }
  }

  rates.rates.forEach((rate, i) => checkRefs(rate, ['rates', 'rates', i]))
  vendors.vendors.forEach((vendor, i) => {
    checkRefs(vendor, ['vendors', 'vendors', i])
    vendor.offerings.forEach((item, j) => checkRefs(item, ['vendors', 'vendors', i, 'offerings', j]))
  })
  trends.series.forEach((series, i) => checkRefs(series, ['trends', 'series', i]))
})
