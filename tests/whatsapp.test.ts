// @vitest-environment node
import { describe, expect, it } from 'vitest'
import marketSeed from '../data/markets.json'
import rateSeed from '../data/rates-seed.json'
import vendorSeed from '../data/vendors-seed.json'
import { t } from '../src/i18n'
import { MarketsSeedSchema, RatesSeedSchema, VendorsSeedSchema } from '../src/lib/schemas'
import {
  buildWhatsAppOrderSlip, buildWhatsAppUrl, isApprovedDemoVendorContact,
  normalizePhoneDigits, validateOrderDraft,
} from '../src/lib/whatsapp'
import type { OrderDraft, VendorProfile } from '../src/types'

const { markets } = MarketsSeedSchema.parse(marketSeed)
const { commodities, rates } = RatesSeedSchema.parse(rateSeed)
const { vendors } = VendorsSeedSchema.parse(vendorSeed)
const farmer = vendors.find(v => v.id === 'demo-farmer-1')!
const market = markets.find(m => m.id === farmer.marketId)!
const onion = farmer.offerings[0]
const reference = rates.find(r => r.commodityId === 'onion' && r.marketId === market.id)!
const formatted = '+91 (90000) 000-01'
const unapproved = '91' + '0'.repeat(10)

function order(vendor: VendorProfile, quantity: number): OrderDraft {
  const { commodityId, unit } = vendor.offerings[0]
  return {
    vendorId: vendor.id, marketId: vendor.marketId, locale: 'en',
    items: [{ commodityId, quantity, unit }],
  }
}

const draft = order(farmer, 1.5)

describe('demo contacts', () => {
  it('removes phone formatting but rejects letters and URL syntax', () => {
    expect(normalizePhoneDigits(` \t${formatted}\n`)).toBe('919000000001')
    expect(normalizePhoneDigits(farmer.whatsappNumber)).toBe(farmer.whatsappNumber)
    for (const suffix of ['abc', '?text=', '/']) {
      expect(normalizePhoneDigits(formatted + suffix)).toBe('')
    }
  })

  it('requires both an explicit demo flag and an approved normalized number', () => {
    expect(isApprovedDemoVendorContact({ ...farmer, whatsappNumber: formatted })).toBe(true)
    expect(isApprovedDemoVendorContact({ ...farmer, isDemoContact: false })).toBe(false)
    expect(isApprovedDemoVendorContact({ ...farmer, whatsappNumber: unapproved })).toBe(false)
    expect(isApprovedDemoVendorContact({ ...farmer, whatsappNumber: '+91 (00000) 00000' })).toBe(false)
  })

  it.each([
    ['919000000001', 'available', 40],
    ['919000000002', 'low', 3],
    ['919000000003', 'out_of_stock', 0],
  ] as const)('checks the seed contact and stock boundaries for %s', (phone, status, stock) => {
    const vendor = vendors.find(v => v.whatsappNumber === phone)!
    expect(isApprovedDemoVendorContact(vendor)).toBe(true)
    expect(vendor.offerings[0]).toMatchObject({ availabilityStatus: status, availableQty: stock })
    expect(buildWhatsAppUrl(phone, 'demo')).toBe(`https://wa.me/${phone}?text=demo`)
    const check = (quantity: number) => validateOrderDraft(order(vendor, quantity), vendor, commodities)
    if (stock === 0) {
      expect(check(1)).toMatchObject({ ok: false, code: 'OUT_OF_STOCK' })
    } else {
      expect(check(vendor.offerings[0].minQty).ok).toBe(true)
      expect(check(stock).ok).toBe(true)
      expect(check(stock + 0.5)).toMatchObject({ ok: false, code: 'EXCEEDS_STOCK' })
    }
  })
})

describe('validateOrderDraft', () => {
  it('returns a parsed order without mutating the input, with or without a catalogue', () => {
    const input = { ...draft, vendorId: ` ${farmer.id} ` }
    expect(validateOrderDraft(input, farmer)).toEqual({ ok: true, draft })
    expect(validateOrderDraft(input, farmer, commodities)).toEqual({ ok: true, draft })
    expect(input.vendorId).toBe(` ${farmer.id} `)
  })

  it.each([
    [null, 'INVALID_DRAFT'],
    [{ ...draft, extra: true }, 'INVALID_DRAFT'],
    [{ ...draft, items: [] }, 'EMPTY_ITEMS'],
    [{ ...draft, locale: 'fr' }, 'UNSUPPORTED_LOCALE'],
    [{ ...draft, items: [{ ...draft.items[0], unit: 'quintal' }] }, 'INVALID_UNIT'],
    [{ ...draft, vendorId: 'wrong' }, 'VENDOR_MISMATCH'],
    [{ ...draft, marketId: 'itwara-bazar' }, 'MARKET_MISMATCH'],
  ] as const)('rejects %j with %s', (input, code) => {
    expect(validateOrderDraft(input, farmer)).toMatchObject({ ok: false, code })
  })

  it.each([0, -1, NaN, Infinity, -Infinity])('rejects quantity %s', quantity => {
    expect(validateOrderDraft(order(farmer, quantity), farmer))
      .toEqual({ ok: false, code: 'INVALID_QUANTITY', itemIndex: 0 })
  })

  it('rejects a disabled demo contact and quantities below the seller minimum', () => {
    expect(validateOrderDraft(draft, { ...farmer, isDemoContact: false }))
      .toMatchObject({ ok: false, code: 'UNAPPROVED_CONTACT' })
    expect(validateOrderDraft(order(farmer, 0.5), farmer))
      .toMatchObject({ ok: false, code: 'BELOW_MINIMUM' })
  })

  it('checks stock status and quantity independently, including inconsistent offerings', () => {
    for (const offering of [{ ...onion, availableQty: 0 }, { ...onion, availabilityStatus: 'out_of_stock' as const }]) {
      expect(validateOrderDraft(draft, { ...farmer, offerings: [offering] }))
        .toMatchObject({ ok: false, code: 'OUT_OF_STOCK' })
    }
    expect(validateOrderDraft(draft, { ...farmer, offerings: [{ ...onion, availableQty: NaN }] }))
      .toMatchObject({ ok: false, code: 'INVALID_OFFERING' })
  })

  it('distinguishes duplicates, unknown IDs and vegetables the vendor does not offer', () => {
    function add(commodityId: string) {
      const items = [...draft.items, { ...draft.items[0], commodityId }]
      return validateOrderDraft({ ...draft, items }, farmer, commodities)
    }
    expect(add(' onion ')).toEqual({ ok: false, code: 'DUPLICATE_COMMODITY', itemIndex: 1 })
    expect(add('unknown')).toEqual({ ok: false, code: 'UNKNOWN_COMMODITY', itemIndex: 1 })
    expect(add('potato')).toEqual({ ok: false, code: 'NOT_OFFERED', itemIndex: 1 })
    expect(validateOrderDraft(draft, { ...farmer, offerings: [onion, onion] }))
      .toMatchObject({ ok: false, code: 'DUPLICATE_COMMODITY' })
  })
})

describe('buildWhatsAppOrderSlip', () => {
  it.each([
    ['en', 'Sample order', 'Onion — 1.5 kg'],
    ['hi', 'नमूना ऑर्डर', 'प्याज — 1.5 किलो'],
    ['mr', 'नमुना ऑर्डर', 'कांदा — 1.5 किलो'],
  ] as const)('localizes the demo, parties, items and confirmation in %s', (locale, header, item) => {
    const slip = buildWhatsAppOrderSlip({ ...draft, locale }, farmer, market, commodities, { onion: reference.modalPrice })
    expect(slip).toContain(header)
    expect(slip).toContain(market.name[locale])
    expect(slip).toContain(farmer.displayName[locale])
    expect(slip).toContain(`${item} ≈ ₹46.71`)
    expect(slip).toContain(t(locale, 'whatsapp.confirm'))
    expect(slip).toContain(t(locale, 'badges.reference'))
    expect(slip.match(/₹/g)).toHaveLength(1)
    expect(slip).not.toContain(farmer.whatsappNumber)
    expect(slip).not.toMatch(/NaN|Infinity|undefined|\{\{/)
  })

  it('omits estimates when prices are missing, negative, nonfinite or overflow', () => {
    for (const prices of [undefined, {}, ...[null, -1, NaN, Infinity, Number.MAX_VALUE].map(onion => ({ onion }))]) {
      const slip = buildWhatsAppOrderSlip(draft, farmer, market, commodities, prices)
      expect(slip).toContain('Onion — 1.5 kg')
      expect(slip).not.toMatch(/₹|NaN|Infinity|Σ/)
    }
    expect(buildWhatsAppOrderSlip(draft, farmer, market, commodities, { onion: 0 })).toContain('₹0.00')
  })

  it('sums rounded lines in paise and suppresses the total for a partially priced order', () => {
    const vendor = { ...farmer, offerings: [onion, { ...onion, commodityId: 'potato' }] }
    const items = [...draft.items, { ...draft.items[0], commodityId: 'potato', quantity: 2 }]
    const slip = (prices: Record<string, number>) =>
      buildWhatsAppOrderSlip({ ...draft, items }, vendor, market, commodities, prices)
    const full = slip({ onion: 2.01, potato: 25 })
    expect(full).toContain('Onion — 1.5 kg ≈ ₹3.02')
    expect(full).toContain('Potato — 2 kg ≈ ₹50.00')
    expect(full).toContain('Σ ≈ ₹53.02')
    const partial = slip({ potato: 25 })
    expect(partial).toContain('₹50.00')
    expect(partial).not.toContain('Σ')
  })

  it('produces no slip for an invalid order, an unknown commodity or a different market', () => {
    expect(buildWhatsAppOrderSlip(order(farmer, NaN), farmer, market, commodities)).toBe('')
    expect(buildWhatsAppOrderSlip(draft, farmer, market, [])).toBe('')
    expect(buildWhatsAppOrderSlip(draft, farmer, { ...market, id: 'itwara-bazar' }, commodities)).toBe('')
  })
})

describe('buildWhatsAppUrl', () => {
  it('encodes all text exactly once, including newlines, currency and query delimiters', () => {
    const message = 'हिन्दी & मराठी\n₹31.14 + 5% ? # = %20'
    const url = buildWhatsAppUrl(farmer.whatsappNumber, message)
    expect(url).toBe(`https://wa.me/919000000001?text=${encodeURIComponent(message)}`)
    expect(decodeURIComponent(url!.split('?text=')[1])).toBe(message)
  })

  it('round-trips the complete Marathi slip for the demo farmer using the market reference', () => {
    const input = { ...order(farmer, 1), locale: 'mr' as const }
    const slip = buildWhatsAppOrderSlip(input, farmer, market, commodities, { onion: reference.modalPrice })
    expect(slip).toContain('कांदा — 1 किलो ≈ ₹31.14 (संदर्भ माहिती)')
    const url = buildWhatsAppUrl(farmer.whatsappNumber, slip)
    expect(url).toMatch(/^https:\/\/wa\.me\/919000000001\?text=/)
    expect(decodeURIComponent(url!.split('?text=')[1])).toBe(slip)
  })

  it('requires allowlisted digits and a nonempty, encodable message', () => {
    for (const number of [unapproved, formatted, '', farmer.whatsappNumber + '?text=x', 'x' + farmer.whatsappNumber]) {
      expect(buildWhatsAppUrl(number, 'demo')).toBeNull()
    }
    for (const message of ['', '  ', '\ud800']) {
      expect(buildWhatsAppUrl(farmer.whatsappNumber, message)).toBeNull()
    }
  })
})
