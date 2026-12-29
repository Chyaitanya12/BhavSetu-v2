import type { RateEntry, TrendPoint, TrendsDemo } from '../types'
import { calculateMarkupPct, calculateSpread, daysBetweenDates } from './pricing'
import { TrendPointSchema } from './schemas'

export type TrendRange = 7 | 30

export interface TrendSelection {
  commodityId: string
  range: TrendRange
  marketId?: string
  /** Both curves remain in points. This selects the curve to summarize. */
  rateType?: RateEntry['priceType']
  /** When provided, use calendar days ending here and leave missing dates absent. */
  referenceDate?: string
}

function summarize(points: readonly TrendPoint[], rateType: RateEntry['priceType']) {
  const prices = points.map(point => rateType === 'retail' ? point.retailModal : point.wholesaleModal)
  const startPrice = prices.at(0) ?? null
  const endPrice = prices.at(-1) ?? null
  return {
    minPrice: prices.length ? Math.min(...prices) : null,
    maxPrice: prices.length ? Math.max(...prices) : null,
    startPrice,
    endPrice,
    changeAbsolute: calculateSpread(endPrice, startPrice),
    changePct: calculateMarkupPct(endPrice, startPrice),
  }
}

/** Select the latest observations from one market without changing the source series. */
export function selectTrendSeries(
  dataset: TrendsDemo,
  { commodityId, marketId, range, rateType = 'retail', referenceDate }: TrendSelection,
) {
  const { series, ...metadata } = dataset
  const match = series.find(s => s.commodityId === commodityId &&
    (marketId === undefined || s.marketId === marketId))

  const eligible: TrendPoint[] = []
  for (const point of match?.points ?? []) {
    const parsed = TrendPointSchema.safeParse(point)
    if (!parsed.success) continue
    if (referenceDate !== undefined) {
      const age = daysBetweenDates(parsed.data.observedDate, referenceDate)
      if (age === null || age < 0 || age >= range) continue
    }
    eligible.push(parsed.data)
  }
  eligible.sort((a, b) => a.observedDate.localeCompare(b.observedDate))
  const points = eligible.slice(-range)

  return {
    ...metadata,
    commodityId,
    marketId: match?.marketId ?? marketId ?? null,
    rateType,
    range,
    referenceDate: referenceDate ?? points.at(-1)?.observedDate ?? null,
    points,
    summary: summarize(points, rateType),
  }
}
