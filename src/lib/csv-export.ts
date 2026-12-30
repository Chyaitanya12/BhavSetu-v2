import { AppStateSchema, StoredRateSchema, type StoredRate } from './storage'

// Finite numbers (including negatives) stay numeric. Only text is neutralized.
// Leading tabs and line breaks are unsafe even without a formula marker.
const unsafeText = /^[\t\r\n]|^[\s\p{Cc}\p{Cf}]*[=+@-]/u

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value == null) return ''
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  if (typeof value === 'boolean') return String(value)
  const text = unsafeText.test(value) ? "'" + value : value
  return /[",\r\n]|^\s|\s$/.test(value) ? '"' + text.replaceAll('"', '""') + '"' : text
}

const columns = [
  'marketId', 'commodityId', 'variety', 'grade', 'priceType', 'observedDate',
  'originalPrice', 'originalUnit', 'unit', 'minPrice', 'modalPrice', 'maxPrice',
  'source', 'sourceNote', 'verificationStatus', 'isSyntheticDemo',
] as const satisfies readonly (keyof StoredRate)[]

export function serializeRatesToCsv(rates: readonly StoredRate[], { bom = true } = {}): string {
  const rows = rates.map(input => {
    StoredRateSchema.parse(input)
    // Preserve original whitespace for quoting and formula detection.
    return columns.map(key => escapeCsvCell(input[key])).join(',')
  })
  return (bom ? '\uFEFF' : '') + [columns.join(','), ...rows].join('\r\n') + '\r\n'
}

export function serializeBackupJson(state: unknown): string {
  return JSON.stringify(AppStateSchema.parse(state), null, 2)
}
