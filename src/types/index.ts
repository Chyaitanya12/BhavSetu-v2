import type { z } from 'zod'
import type {
  CommoditySchema,
  CommunityReportSchema,
  ImportBatchSchema,
  MarketSchema,
  MarketsSeedSchema,
  OfferingSchema,
  OrderDraftSchema,
  RateEntrySchema,
  RatesSeedSchema,
  SeedDataSchema,
  TrendPointSchema,
  TrendSeriesSchema,
  TrendsDemoSchema,
  VendorProfileSchema,
  VendorsSeedSchema,
} from '../lib/schemas'

export type Market = z.infer<typeof MarketSchema>
export type Commodity = z.infer<typeof CommoditySchema>
export type RateEntry = z.infer<typeof RateEntrySchema>
export type VendorProfile = z.infer<typeof VendorProfileSchema>
export type Offering = z.infer<typeof OfferingSchema>
export type OrderDraft = z.infer<typeof OrderDraftSchema>
export type CommunityReport = z.infer<typeof CommunityReportSchema>
export type ImportBatch = z.infer<typeof ImportBatchSchema>
export type TrendPoint = z.infer<typeof TrendPointSchema>
export type TrendSeries = z.infer<typeof TrendSeriesSchema>

export type MarketsSeed = z.infer<typeof MarketsSeedSchema>
export type RatesSeed = z.infer<typeof RatesSeedSchema>
export type VendorsSeed = z.infer<typeof VendorsSeedSchema>
export type TrendsDemo = z.infer<typeof TrendsDemoSchema>
export type SeedData = z.infer<typeof SeedDataSchema>
