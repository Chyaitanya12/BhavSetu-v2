import marketSeed from '../../data/markets.json'
import rateSeed from '../../data/rates-seed.json'
import vendorSeed from '../../data/vendors-seed.json'
import { MarketsSeedSchema, RateEntrySchema, RatesSeedSchema, VendorsSeedSchema } from './schemas'
import type { AppState, StoredRate } from './storage'

export const { markets } = MarketsSeedSchema.parse(marketSeed)
export const { commodities, rates: seedRates } = RatesSeedSchema.parse(rateSeed)
export const { vendors: seedVendors } = VendorsSeedSchema.parse(vendorSeed)

export function rateKey(r: StoredRate) {
  return JSON.stringify([r.marketId, r.commodityId, r.priceType, r.observedDate, r.variety, r.grade, r.unit])
}

export function mergeData(state: AppState) {
  const byKey = new Map(seedRates.map(r => [rateKey(r), r] as [string, StoredRate]))
  for (const rate of state.rates) byKey.set(rateKey(rate), rate)
  const vendors = seedVendors.map(seed => {
    const saved = state.vendors.find(v => v.id === seed.id)
    // Keep identity, market and contact bound to the approved profile.
    return saved ? {
      ...seed, updatedAt: saved.updatedAt, deliveryModes: saved.deliveryModes,
      offerings: seed.offerings.map(o => saved.offerings.find(s => s.commodityId === o.commodityId) ?? o),
    } : seed
  })
  return { rates: [...byKey.values()], vendors }
}

// The pricing engine accepts only the seed shape. Use a temporary calculation
// copy and resolve the original source by rateKey for display and export.
export function pricingInput(rate: StoredRate) {
  return rate.source === 'manual'
    ? RateEntrySchema.parse({ ...rate, source: 'seed_reference', verificationStatus: 'reference' })
    : rate
}
