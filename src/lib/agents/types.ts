import { z } from 'zod'
import { CommoditySchema, CommunityReportSchema, MarketSchema, TrendPointSchema } from '../schemas'
import { StoredRateSchema } from '../storage'

const id = z.string().trim().min(1)
const scope = z.strictObject({ marketId: id.optional(), commodityId: id.optional() })
export const AgentRunRequestSchema = z.discriminatedUnion('mode', [
  scope.extend({ goal: id, mode: z.literal('deterministic'), simulateAuditFailure: z.boolean().optional() }),
  scope.extend({ goal: id, mode: z.literal('byo_llm'), model: id }),
])
export type AgentRunRequest = z.infer<typeof AgentRunRequestSchema>

export const ToolStepSchema = scope.extend({
  tool: z.enum(['markets', 'commodities', 'prices', 'anomalies', 'trends']),
})
export type ToolStep = z.infer<typeof ToolStepSchema>
export const ExecutionPlanSchema = z.strictObject({
  steps: z.array(ToolStepSchema).min(1),
})
export type ExecutionPlan = z.infer<typeof ExecutionPlanSchema>

const payload = z.discriminatedUnion('tool', [
  z.strictObject({ tool: z.literal('markets'), rows: z.array(MarketSchema) }),
  z.strictObject({ tool: z.literal('commodities'), rows: z.array(CommoditySchema) }),
  z.strictObject({ tool: z.literal('prices'), rows: z.array(StoredRateSchema) }),
  z.strictObject({ tool: z.literal('anomalies'), rows: z.array(CommunityReportSchema) }),
  z.strictObject({
    tool: z.literal('trends'), isSyntheticDemo: z.literal(true),
    verificationStatus: z.literal('synthetic_demo'), unit: z.literal('kg'), currency: z.literal('INR'),
    rows: z.array(z.strictObject({ marketId: id, commodityId: id, points: z.array(TrendPointSchema).max(7) })),
  }),
])
const timing = {
  startedAt: z.iso.datetime(), endedAt: z.iso.datetime(), latencyMs: z.number().nonnegative(),
}
export const ToolResultSchema = z.strictObject({
  ...timing, step: ToolStepSchema, payload: payload.nullable(), errors: z.array(id),
}).refine(r => r.payload ? r.payload.tool === r.step.tool && !r.errors.length : r.errors.length > 0)
export type ToolResult = z.infer<typeof ToolResultSchema>

// A count and one attributable example avoid aggregating incomparable quotes.
export const ProposalSchema = z.strictObject({
  count: z.int().nonnegative(), example: StoredRateSchema.nullable(), stale: z.boolean().nullable(),
})
export type Proposal = z.infer<typeof ProposalSchema>
export const AuditCheckSchema = z.strictObject({
  ruleId: id, passed: z.boolean(), reason: id,
})
export type AuditCheck = z.infer<typeof AuditCheckSchema>
export const AuditorVerdictSchema = z.strictObject({
  verdict: z.enum(['PASS', 'REJECT']), checks: z.array(AuditCheckSchema).min(1),
  remediation: z.array(id),
}).refine(a => (a.verdict === 'PASS') === a.checks.every(c => c.passed))
export type AuditorVerdict = z.infer<typeof AuditorVerdictSchema>
export const RunTraceSchema = z.strictObject({
  ...timing, runId: z.uuid(), request: AgentRunRequestSchema, plan: ExecutionPlanSchema,
  storageStatus: z.enum(['ok', 'empty', 'corrupted', 'unsupported_version', 'storage_unavailable']),
  steps: z.array(ToolResultSchema), proposal: z.union([
    ProposalSchema, z.strictObject({ count: z.null(), example: z.null(), stale: z.null() }),
  ]), auditor: AuditorVerdictSchema,
  approvalStatus: z.enum(['pending', 'approved', 'rejected']),
}).refine(t => (t.proposal.count !== null || t.auditor.verdict === 'REJECT') &&
  t.steps.length === t.plan.steps.length &&
  t.steps.every((r, i) => JSON.stringify(r.step) === JSON.stringify(t.plan.steps[i])) &&
  (t.approvalStatus !== 'approved' || t.auditor.verdict === 'PASS'))
export type RunTrace = z.infer<typeof RunTraceSchema>
