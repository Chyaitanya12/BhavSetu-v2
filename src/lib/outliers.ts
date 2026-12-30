import { daysBetweenDates } from './pricing'
import { CommunityReportSchema, RateEntrySchema } from './schemas'
import type { CommunityReport, Market, RateEntry } from '../types'

export function computeMedian(values: readonly number[]): number | null {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (!sorted.length) return null
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2) return sorted[mid]
  const a = sorted[mid - 1]
  const b = sorted[mid]
  return Number.isFinite(a + b) ? (a + b) / 2 : a / 2 + b / 2
}

export interface ReportInput {
  commodityId: string
  marketId: string
  rateType: RateEntry['priceType']
  proposedPrice: number
  observedDate: string
  variety?: string | null
  grade?: string | null
}

type Quote = CommunityReport['proposedRate']
type Observation = Quote & { isSyntheticDemo?: boolean }

function resolveBaseline(
  proposal: Quote, markets: readonly Market[], acceptedRates: readonly Observation[], seeds: readonly RateEntry[],
): Pick<CommunityReport, 'baseline' | 'baselineSource'> {
  const tiers = new Map(markets.map(m => [m.id, m.tier]))
  const tier = tiers.get(proposal.marketId)
  const matches = (rate: Quote) =>
    rate.commodityId === proposal.commodityId && rate.priceType === proposal.priceType &&
    rate.grade === proposal.grade && rate.variety === proposal.variety && rate.unit === proposal.unit &&
    Number.isFinite(rate.modalPrice) && rate.modalPrice > 0

  // One accepted quote per market and business day. Later corrections replace earlier ones.
  const daily = new Map<string, Quote>()
  for (const rate of acceptedRates) {
    if (rate.isSyntheticDemo || !matches(rate)) continue
    const age = daysBetweenDates(rate.observedDate, proposal.observedDate)
    if (age === null || age < 1 || age > 7) continue
    daily.set(JSON.stringify([rate.marketId, rate.observedDate]), rate)
  }
  const rows = [...daily.values()]
  const local = rows.filter(r => r.marketId === proposal.marketId)
  if (local.length >= 3) {
    return { baseline: computeMedian(local.map(r => r.modalPrice)), baselineSource: 'market_median' }
  }
  const peers = rows.filter(r => tier && tiers.get(r.marketId) === tier)
  if (peers.length >= 3) {
    return { baseline: computeMedian(peers.map(r => r.modalPrice)), baselineSource: 'tier_median' }
  }

  let latest: RateEntry | undefined
  for (const seed of seeds) {
    if (!RateEntrySchema.safeParse(seed).success || !matches(seed) || seed.marketId !== proposal.marketId) continue
    if (seed.observedDate <= proposal.observedDate && (!latest || seed.observedDate > latest.observedDate)) {
      latest = seed
    }
  }
  return latest ? { baseline: latest.modalPrice, baselineSource: 'seed_modal' }
    : { baseline: null, baselineSource: null }
}

/**
 * Supply only accepted daily observations, separately from reference snapshots.
 * Invalid proposals return null. Persist the full-precision report, never the
 * rounded display value or the display-only "none" baseline source.
 */
export function evaluateOutlier(
  input: ReportInput, markets: readonly Market[],
  acceptedRates: readonly Observation[], seedRates: readonly RateEntry[] = [],
) {
  const price = input.proposedPrice
  const proposed = CommunityReportSchema.shape.proposedRate.safeParse({
    commodityId: input.commodityId, marketId: input.marketId, priceType: input.rateType,
    observedDate: input.observedDate, variety: input.variety ?? null, grade: input.grade ?? null,
    originalUnit: 'kg', unit: 'kg', originalPrice: price, minPrice: price, modalPrice: price, maxPrice: price,
  })
  if (!proposed.success) return null
  const { baseline, baselineSource } = resolveBaseline(proposed.data, markets, acceptedRates, seedRates)
  const deviation = baseline === null ? null : 100 * ((price - baseline) / baseline)
  // Match CommunityReportSchema's inclusive boundary and floating-point tolerance.
  const magnitude = Math.abs(deviation ?? 0)
  const tolerance = 8 * Number.EPSILON * Math.max(100, magnitude)
  const parsed = CommunityReportSchema.safeParse({
    proposedRate: proposed.data, baseline, baselineSource, deviationPct: deviation,
    isOutlier: magnitude >= 60 - tolerance, reviewStatus: 'pending_review',
  })
  if (!parsed.success) return null
  const report = parsed.data
  return {
    report,
    baselinePrice: report.baseline,
    baselineSource: report.baselineSource ?? 'none' as const,
    deviationPct: deviation === null ? null : Number(deviation.toFixed(2)),
    isOutlier: report.isOutlier,
    reviewStatus: report.reviewStatus,
  }
}
