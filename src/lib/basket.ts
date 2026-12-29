import type { z } from 'zod'
import type { PricingComparisonRow } from './pricing'
import { OrderDraftSchema } from './schemas'

const orderLine = OrderDraftSchema.shape.items.element
const basketItemSchema = orderLine.pick({ commodityId: true }).extend({
  quantityKg: orderLine.shape.quantity,
})

export type BasketItem = z.infer<typeof basketItemSchema>

export interface BasketLine extends BasketItem {
  retailTotal: number | null
  wholesaleTotal: number | null
  savings: number | null
  markupPct: number | null
  hasDateMismatch: boolean
}

export function sanitizeBasketItems(items: readonly unknown[]): BasketItem[] {
  return items.flatMap(item => {
    const result = basketItemSchema.safeParse(item)
    return result.success ? [result.data] : []
  })
}

// Round once per line, after applying the quantity. Sum integer paise so the
// displayed lines add up to the displayed totals, including half-paise ties.
function linePaise(pricePerKg: number | undefined, quantityKg: number): number | null {
  if (pricePerKg === undefined || pricePerKg < 0) return null
  const paise = pricePerKg * quantityKg * 100
  const tolerance = Number.EPSILON * paise
  const rounded = Math.round(paise + (tolerance < 0.5 ? tolerance : 0))
  return Number.isSafeInteger(rounded) ? rounded : null
}

/** Pass the active market's comparison rows before applying any search filter. */
export function calculateBasket(items: readonly BasketItem[], rows: readonly PricingComparisonRow[]) {
  const byCommodity = new Map(rows.map(row => [row.commodity.id, row]))
  const lines: BasketLine[] = []
  const missingRetailIds: string[] = []
  const missingWholesaleIds: string[] = []
  let retailPaise = 0
  let wholesalePaise = 0
  let comparableRetailPaise = 0
  let comparableWholesalePaise = 0
  let comparableCount = 0

  for (const item of sanitizeBasketItems(items)) {
    const row = byCommodity.get(item.commodityId)
    const retail = linePaise(row?.retail?.modalPrice, item.quantityKg)
    const wholesale = linePaise(row?.wholesale?.modalPrice, item.quantityKg)
    if (retail === null) missingRetailIds.push(item.commodityId)
    else retailPaise += retail
    if (wholesale === null) missingWholesaleIds.push(item.commodityId)
    else wholesalePaise += wholesale

    // F1 computes markup on comparable unit prices. A missing markup also
    // excludes zero wholesale and date gaps too small to trigger a warning.
    const line: BasketLine = {
      ...item,
      retailTotal: retail === null ? null : retail / 100,
      wholesaleTotal: wholesale === null ? null : wholesale / 100,
      savings: null,
      markupPct: null,
      hasDateMismatch: row?.hasDateMismatch ?? false,
    }
    if (row && !row.hasDateMismatch && Number.isFinite(row.markupPct) &&
        retail !== null && wholesale !== null) {
      line.markupPct = row.markupPct
      line.savings = (retail - wholesale) / 100
      comparableRetailPaise += retail
      comparableWholesalePaise += wholesale
      comparableCount++
    }
    lines.push(line)
  }

  return {
    items: lines,
    itemCount: lines.length,
    totalRetail: retailPaise / 100,
    totalWholesale: wholesalePaise / 100,
    totalComparableRetail: comparableRetailPaise / 100,
    totalComparableWholesale: comparableWholesalePaise / 100,
    totalSavings: comparableCount ? (comparableRetailPaise - comparableWholesalePaise) / 100 : null,
    pricedRetailCount: lines.length - missingRetailIds.length,
    pricedWholesaleCount: lines.length - missingWholesaleIds.length,
    comparableCount,
    missingRetailIds,
    missingWholesaleIds,
    hasDateMismatch: lines.some(line => line.hasDateMismatch),
  }
}
