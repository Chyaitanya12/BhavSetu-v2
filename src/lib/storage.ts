import { z } from 'zod'
import { CommunityReportSchema, ImportBatchSchema, RateEntrySchema, VendorProfileSchema } from './schemas'
import type { CommunityReport, Offering, VendorProfile } from '../types'

export const APP_STATE_KEY = 'bhavsetu:v1:state'

export const BASKET_KEY = 'bhavsetu:v1:basket'
const BasketSchema = z.array(z.tuple([z.string().min(1), z.number().finite().positive()]))

export function loadBasket() {
  try {
    const raw = globalThis.localStorage.getItem(BASKET_KEY)
    const saved = BasketSchema.parse(raw === null ? [] : JSON.parse(raw))
    return { quantities: Object.fromEntries(saved.map(([id, kg]) => [id, String(kg)])), error: false }
  } catch {
    return { quantities: {} as Record<string, string>, error: true }
  }
}

export function saveBasket(quantities: Record<string, string>): boolean {
  try {
    const entries = Object.entries(quantities).map(([id, value]) => [id, Number(value)] as const)
    const saved = BasketSchema.parse(entries.filter(([, kg]) => kg !== 0))
    if (saved.length) globalThis.localStorage.setItem(BASKET_KEY, JSON.stringify(saved))
    else globalThis.localStorage.removeItem(BASKET_KEY)
    return true
  } catch {
    return false
  }
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

// Seed provenance is restricted to reference snapshots. Local entries reuse the
// same price constraints without claiming that a user edit came from a mandi.
export const ManualRateSchema = CommunityReportSchema.shape.proposedRate.safeExtend({
  source: z.literal('manual'),
  // Normalized kg prices cannot recover fractional quintal endpoints.
  originalQuintalRange: z.tuple([RateEntrySchema.shape.minPrice, RateEntrySchema.shape.maxPrice]).optional(),
  sourceNote: RateEntrySchema.shape.sourceNote,
  verificationStatus: z.literal('unverified'),
  isSyntheticDemo: z.literal(false),
})
export const StoredRateSchema = z.union([RateEntrySchema, ManualRateSchema])
export type StoredRate = z.infer<typeof StoredRateSchema>

const timestamp = z.iso.datetime({ offset: true })
const sections = {
  rates: z.array(StoredRateSchema),
  vendors: z.array(VendorProfileSchema.extend({ isDemoContact: z.literal(true) })),
  communityReports: z.array(CommunityReportSchema),
  importBatches: z.array(ImportBatchSchema),
}
export const AppStateSchema = z.strictObject({
  version: z.literal(1), updatedAt: timestamp, ...sections,
})
export type AppState = z.infer<typeof AppStateSchema>

export function createAppState(updatedAt = new Date().toISOString()): AppState {
  return AppStateSchema.parse({
    version: 1, updatedAt, rates: [], vendors: [], communityReports: [], importBatches: [],
  })
}

export type LoadResult =
  | { status: 'ok', state: AppState }
  | { status: 'empty' | 'storage_unavailable' | 'unsupported_version' | 'corrupted', state: AppState }

export function loadAppState(storage?: StorageLike): LoadResult {
  let raw: string | null
  try {
    raw = (storage ?? globalThis.localStorage).getItem(APP_STATE_KEY)
  } catch {
    return { status: 'storage_unavailable', state: createAppState() }
  }
  if (raw === null) return { status: 'empty', state: createAppState() }

  try {
    const data: unknown = JSON.parse(raw)
    const header = z.object({ version: z.int() }).safeParse(data)
    if (header.success && header.data.version !== 1) {
      return { status: 'unsupported_version', state: createAppState() }
    }
    const parsed = AppStateSchema.safeParse(data)
    if (parsed.success) return { status: 'ok', state: parsed.data }

    // Recover independent v1 sections in memory. Leave the original bytes for backup.
    if (header.success) {
      const recovered = z.object({
        version: z.literal(1), updatedAt: timestamp.catch(() => new Date().toISOString()),
        rates: sections.rates.catch([]), vendors: sections.vendors.catch([]),
        communityReports: sections.communityReports.catch([]), importBatches: sections.importBatches.catch([]),
      }).parse(data)
      return { status: 'corrupted', state: recovered }
    }
  } catch {
    // Invalid JSON or an unreadable envelope.
  }
  return { status: 'corrupted', state: createAppState() }
}

type WriteFailure = { ok: false, errorCode: 'invalid_state' | 'quota_exceeded' | 'storage_unavailable' }

function writeFailure(error: unknown): WriteFailure {
  const quota = typeof error === 'object' && error !== null && 'name' in error &&
    (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED')
  return { ok: false, errorCode: quota ? 'quota_exceeded' : 'storage_unavailable' }
}

export function saveAppState(state: unknown, storage?: StorageLike): { ok: true, state: AppState } | WriteFailure {
  try {
    const parsed = AppStateSchema.safeParse(state)
    if (!parsed.success) return { ok: false, errorCode: 'invalid_state' }
    const target = storage ?? globalThis.localStorage
    target.setItem(APP_STATE_KEY, JSON.stringify(parsed.data))
    return { ok: true, state: parsed.data }
  } catch (error) {
    return writeFailure(error)
  }
}

export function resetDemoState(storage?: StorageLike): { ok: true } | WriteFailure {
  try {
    const target = storage ?? globalThis.localStorage
    target.removeItem(BASKET_KEY)
    target.removeItem(APP_STATE_KEY)
    return { ok: true }
  } catch (error) {
    return writeFailure(error)
  }
}

function upsert<T>(rows: readonly T[], value: T, matches: (row: T) => boolean): T[] {
  return [...rows.filter(row => !matches(row)), value]
}

export function rateKey(r: StoredRate) {
  return JSON.stringify([r.marketId, r.commodityId, r.priceType, r.observedDate, r.variety, r.grade, r.unit])
}

export function upsertRate(state: AppState, input: StoredRate, updatedAt: string, original?: StoredRate): AppState {
  const rate = StoredRateSchema.parse(input)
  const replaced = new Set([rateKey(rate)])
  if (original) replaced.add(rateKey(original))
  const rates = upsert(state.rates, rate, row => replaced.has(rateKey(row)))
  return AppStateSchema.parse({ ...state, rates, updatedAt })
}

export function updateVendorOffering(
  state: AppState, seed: VendorProfile, offering: Offering, updatedAt: string,
): AppState {
  const vendor = state.vendors.find(v => v.id === seed.id) ?? seed
  const offerings = upsert<Offering>(vendor.offerings, offering, o => o.commodityId === offering.commodityId)
  const updated = { ...vendor, offerings, updatedAt }
  const vendors = upsert<VendorProfile>(state.vendors, updated, v => v.id === vendor.id)
  return AppStateSchema.parse({ ...state, vendors, updatedAt })
}

export function appendCommunityReport(state: AppState, report: CommunityReport, updatedAt: string): AppState {
  return AppStateSchema.parse({ ...state, communityReports: [...state.communityReports, report], updatedAt })
}
