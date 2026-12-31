import { ByoError, proposeWithLlm, validateProvider, type ByoOptions } from './byoLlm'
import { isRateStale, nandedDate } from '../pricing'
import { auditRun } from './auditor'
import { planRun } from './planner'
import { createToolRunner } from './toolRunner'
import {
  AgentRunRequestSchema, RunTraceSchema, type AuditorVerdict, type ExecutionPlan,
  type RunTrace, type ToolResult,
} from './types'

export type AgentEvent =
  | { type: 'planned', plan: ExecutionPlan }
  | { type: 'step', result: ToolResult }
  | { type: 'audited', auditor: AuditorVerdict, proposal: RunTrace['proposal'] }
  | { type: 'pending', trace: RunTrace }

export async function runAgent(input: unknown, onEvent?: (event: AgentEvent) => void | Promise<void>,
  provider?: ByoOptions) {
  const start = performance.now()
  const now = Date.now()
  const today = nandedDate(now)
  const request = AgentRunRequestSchema.parse(input)
  const options = request.mode === 'byo_llm' ? validateProvider(provider, request) : undefined
  const plan = planRun(request)
  const runner = createToolRunner()
  const emit = (event: AgentEvent) => {
    if (options && JSON.stringify(event).includes(options.apiKey)) throw new ByoError('invalidConfig')
    return onEvent?.(structuredClone(event))
  }
  await emit({ type: 'planned', plan })
  const steps: ToolResult[] = []
  for (const step of plan.steps) {
    const result = runner.run(step)
    steps.push(result)
    await emit({ type: 'step', result })
  }
  const prices = steps.find(r => r.payload?.tool === 'prices')?.payload
  const rows = prices?.tool === 'prices' ? prices.rows : []
  const example = rows[0] ?? null
  const proposal = request.mode === 'deterministic'
    ? {
        count: rows.length + (request.simulateAuditFailure ? 1 : 0),
        example, stale: example ? isRateStale(example.observedDate, today) : null,
      }
    : await proposeWithLlm(options, request.model, request.goal, prices ?? null, today)
  const auditor = auditRun(request, steps, proposal, runner, today)
  await emit({ type: 'audited', auditor, proposal })
  const trace = RunTraceSchema.parse({
    runId: crypto.randomUUID(), startedAt: new Date(now).toISOString(), endedAt: new Date().toISOString(),
    latencyMs: performance.now() - start, storageStatus: runner.status,
    request, plan, steps, proposal, auditor, approvalStatus: 'pending',
  })
  await emit({ type: 'pending', trace })
  return trace
}

function decide(input: RunTrace, approvalStatus: 'approved' | 'rejected') {
  const trace = RunTraceSchema.parse(input)
  if (trace.approvalStatus !== 'pending') throw new Error('Run already decided')
  if (approvalStatus === 'approved' && (trace.auditor.verdict !== 'PASS' ||
    auditRun(trace.request, trace.steps, trace.proposal).verdict !== 'PASS')) {
    throw new Error('Approval requires a current PASS')
  }
  return RunTraceSchema.parse({ ...trace, approvalStatus })
}

export const approveRun = (trace: RunTrace) => decide(trace, 'approved')
export const rejectRun = (trace: RunTrace) => decide(trace, 'rejected')
