import { z } from 'zod'
import { commodities, markets } from '../managedData'
import { isRateStale, nandedDate } from '../pricing'
import { planRun } from './planner'
import { createToolRunner } from './toolRunner'
import {
  AgentRunRequestSchema, AuditorVerdictSchema, ProposalSchema, ToolResultSchema, type AuditCheck,
} from './types'

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export function auditRun(input: unknown, results: unknown, proposal: unknown,
  runner = createToolRunner(), today = nandedDate(Date.now())) {
  const request = AgentRunRequestSchema.parse(input)
  const parsed = z.array(ToolResultSchema).safeParse(results)
  const claim = ProposalSchema.safeParse(proposal)
  const checks: AuditCheck[] = []
  function check(ruleId: string, passed: boolean, failure: string) {
    checks.push({ ruleId, passed, reason: passed ? 'OK' : failure })
  }
  check('schema', parsed.success && claim.success, 'Correct invalid tool results or proposal fields.')
  const expected = planRun(request).steps.map(runner.run)
  const actual = parsed.data ?? []
  check('data-source', expected.length === actual.length && expected.every((r, i) =>
    r.payload !== null && equal(r.step, actual[i].step) && equal(r.payload, actual[i].payload)),
  'Restore the planned tool order and exact local records, including source metadata.')

  const prices = expected.find(r => r.step.tool === 'prices')?.payload
  const rows = prices?.tool === 'prices' ? prices.rows : []
  const example = claim.data?.example
  const scopes: { marketId?: string, commodityId?: string }[] = [request, ...(example ? [example] : [])]
  for (const { payload } of actual) {
    if (payload?.tool === 'prices' || payload?.tool === 'trends') {
      for (const row of payload.rows) scopes.push(row)
    }
    if (payload?.tool === 'anomalies') {
      for (const row of payload.rows) scopes.push(row.proposedRate)
    }
  }
  check('known-market', scopes.every(s => !s.marketId || markets.some(m => m.id === s.marketId)),
    'Unknown market. Use a Nanded market ID.')
  check('known-commodity', scopes.every(s => !s.commodityId || commodities.some(c => c.id === s.commodityId)),
    'Unknown commodity. Use a catalog vegetable ID.')
  check('bounds', example ? rows.some(r => r.marketId === example.marketId &&
    r.commodityId === example.commodityId && r.priceType === example.priceType &&
    r.observedDate === example.observedDate && r.grade === example.grade && r.variety === example.variety &&
    example.modalPrice >= r.minPrice && example.modalPrice <= r.maxPrice) : !rows.length,
  'Use a modal price within the matching local quote range.')
  check('grounding', claim.data?.count === rows.length &&
    (rows.length ? rows.some(r => equal(r, example)) : example === null),
  'Recount scoped quotes and cite an exact local observation.')
  check('freshness', rows.every(r => r.observedDate <= today) &&
    claim.data?.stale === (example ? isRateStale(example.observedDate, today) : null),
  'Remove future quotes and label observations over two IST days old as stale.')
  const remediation = checks.filter(c => !c.passed).map(c => c.reason)
  return AuditorVerdictSchema.parse({ checks, remediation, verdict: remediation.length ? 'REJECT' : 'PASS' })
}
