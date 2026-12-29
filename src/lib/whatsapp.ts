import { getLocalizedText, t } from '../i18n'
import type { Commodity, Market, OrderDraft, VendorProfile } from '../types'
import { OfferingSchema, OrderDraftSchema, VendorProfileSchema } from './schemas'

const demoNumbers = new Set<string>(VendorProfileSchema.shape.whatsappNumber.options)

export function normalizePhoneDigits(phone: string): string {
  if (typeof phone !== 'string') return ''
  const digits = phone.replace(/[\s+()-]/g, '')
  return /^\d+$/.test(digits) ? digits : ''
}

export function isApprovedDemoVendorContact(
  vendor: { isDemoContact: boolean, whatsappNumber: string },
): boolean {
  return vendor?.isDemoContact === true && demoNumbers.has(normalizePhoneDigits(vendor.whatsappNumber))
}

export type OrderErrorCode =
  | 'INVALID_DRAFT' | 'EMPTY_ITEMS' | 'INVALID_QUANTITY' | 'UNSUPPORTED_LOCALE' | 'INVALID_UNIT'
  | 'UNAPPROVED_CONTACT' | 'VENDOR_MISMATCH' | 'MARKET_MISMATCH'
  | 'DUPLICATE_COMMODITY' | 'UNKNOWN_COMMODITY' | 'NOT_OFFERED' | 'INVALID_OFFERING'
  | 'OUT_OF_STOCK' | 'BELOW_MINIMUM' | 'EXCEEDS_STOCK'

export type ValidationResult =
  | { ok: true, draft: OrderDraft }
  | { ok: false, code: OrderErrorCode, itemIndex?: number }

/** Return the first actionable error, or the trimmed, schema-validated draft. */
export function validateOrderDraft(
  draft: unknown,
  vendor: VendorProfile,
  commodities?: readonly Commodity[],
): ValidationResult {
  const parsed = OrderDraftSchema.safeParse(draft)
  if (!parsed.success) {
    const { path, code } = parsed.error.issues[0]
    const [field, index, property] = path
    if (field === 'locale') return { ok: false, code: 'UNSUPPORTED_LOCALE' }
    if (field === 'items' && code === 'too_small' && path.length === 1) {
      return { ok: false, code: 'EMPTY_ITEMS' }
    }
    if (field === 'items' && typeof index === 'number') {
      if (property === 'quantity') return { ok: false, code: 'INVALID_QUANTITY', itemIndex: index }
      if (property === 'unit') return { ok: false, code: 'INVALID_UNIT', itemIndex: index }
    }
    return { ok: false, code: 'INVALID_DRAFT' }
  }

  const order = parsed.data
  if (!isApprovedDemoVendorContact(vendor)) return { ok: false, code: 'UNAPPROVED_CONTACT' }
  if (order.vendorId !== vendor.id) return { ok: false, code: 'VENDOR_MISMATCH' }
  if (order.marketId !== vendor.marketId) return { ok: false, code: 'MARKET_MISMATCH' }

  const seen = new Set<string>()
  for (const [itemIndex, { commodityId, quantity }] of order.items.entries()) {
    if (seen.has(commodityId)) return { ok: false, code: 'DUPLICATE_COMMODITY', itemIndex }
    seen.add(commodityId)
    if (commodities && !commodities.some(c => c.id === commodityId)) {
      return { ok: false, code: 'UNKNOWN_COMMODITY', itemIndex }
    }

    const matches = vendor.offerings.filter(o => o.commodityId === commodityId)
    if (!matches.length) return { ok: false, code: 'NOT_OFFERED', itemIndex }
    if (matches.length > 1) return { ok: false, code: 'DUPLICATE_COMMODITY', itemIndex }
    const offering = matches[0]
    if (offering.availabilityStatus === 'out_of_stock' || offering.availableQty === 0) {
      return { ok: false, code: 'OUT_OF_STOCK', itemIndex }
    }
    if (!OfferingSchema.safeParse(offering).success) return { ok: false, code: 'INVALID_OFFERING', itemIndex }
    if (quantity < offering.minQty) return { ok: false, code: 'BELOW_MINIMUM', itemIndex }
    if (quantity > offering.availableQty) return { ok: false, code: 'EXCEEDS_STOCK', itemIndex }
  }
  return { ok: true, draft: order }
}

function estimatePaise(price: number | null | undefined, quantity: number): number | null {
  if (price == null || !Number.isFinite(price) || price < 0) return null
  const paise = price * quantity * 100
  const tolerance = Number.EPSILON * paise
  const rounded = Math.round(paise + (tolerance < 0.5 ? tolerance : 0))
  return Number.isSafeInteger(rounded) ? rounded : null
}

/**
 * Optional reference prices are INR/kg keyed by commodity ID. Never substitute
 * asking prices or present a partial total. Invalid orders produce no slip.
 */
export function buildWhatsAppOrderSlip(
  draft: OrderDraft,
  vendor: VendorProfile,
  market: Market,
  commodities: readonly Commodity[],
  referencePrices?: Readonly<Record<string, number | null | undefined>>,
): string {
  const result = validateOrderDraft(draft, vendor, commodities)
  if (!result.ok || result.draft.marketId !== market.id) return ''

  const { locale, items } = result.draft
  // Match the digits used by the quantity template and the per-kg rate cards.
  const currency = new Intl.NumberFormat(locale + '-IN', {
    style: 'currency', currency: 'INR', numberingSystem: 'latn',
  })
  const reference = t(locale, 'badges.reference')
  const lines = [
    t(locale, 'whatsapp.demoHeader', { market: getLocalizedText(market.name, locale) }),
    getLocalizedText(vendor.displayName, locale),
    t(locale, 'whatsapp.greeting'),
  ]
  let totalPaise: number | null = 0
  for (const { commodityId, quantity, unit } of items) {
    const commodity = commodities.find(c => c.id === commodityId)!
    const item = t(locale, 'whatsapp.item', {
      name: getLocalizedText(commodity.name, locale), quantity, unit: t(locale, `common.units.${unit}`),
    })
    const paise = estimatePaise(referencePrices?.[commodityId], quantity)
    if (paise === null) {
      lines.push(item)
      totalPaise = null
      continue
    }
    const estimate = `${item} ≈ ${currency.format(paise / 100)}`
    lines.push(items.length === 1 ? `${estimate} (${reference})` : estimate)
    if (totalPaise !== null) totalPaise += paise
  }

  if (items.length > 1 && totalPaise !== null && Number.isSafeInteger(totalPaise)) {
    lines.push(`${reference} · Σ ≈ ${currency.format(totalPaise / 100)}`)
  }
  lines.push(t(locale, 'whatsapp.confirm'))
  return lines.join('\n')
}

/** Demo URL string for tests and previews only. The live handoff must be recipient-free. */
export function buildWhatsAppUrl(phone: string, message: string): string | null {
  if (!demoNumbers.has(phone) || typeof message !== 'string' || !message.trim()) return null
  try {
    return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
  } catch {
    // A lone UTF-16 surrogate cannot round-trip through encodeURIComponent.
    return null
  }
}
