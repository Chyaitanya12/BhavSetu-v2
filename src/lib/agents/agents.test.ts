import { afterEach, expect, it, vi } from 'vitest'
import { ZodError } from 'zod'
import { APP_STATE_KEY, createAppState } from '../storage'
import {
  approveRun, auditRun, createToolRunner, rejectRun, runAgent, RunTraceSchema, type AuditorVerdict,
} from './index'

const request = { mode: 'deterministic', goal: 'Check trends and anomalies', commodityId: 'onion' }
const failures = (audit: AuditorVerdict) => audit.checks.filter(c => !c.passed).map(c => c.ruleId)

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.removeItem(APP_STATE_KEY)
})

it('streams isolated events in order and returns a serializable scoped PASS', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch')
  const events: string[] = []
  const trace = await runAgent(request, event => {
    events.push(event.type)
    if (event.type === 'planned') event.plan.steps.length = 0
  })
  expect(events).toEqual(['planned', 'step', 'step', 'step', 'step', 'step', 'audited', 'pending'])
  expect(trace.steps.map(r => r.payload?.tool)).toEqual(['markets', 'commodities', 'prices', 'anomalies', 'trends'])
  expect(trace.steps[4].payload).toMatchObject({ isSyntheticDemo: true, verificationStatus: 'synthetic_demo' })
  expect(trace.proposal.example?.commodityId).toBe('onion')
  expect(trace.auditor.verdict).toBe('PASS')
  expect(trace.approvalStatus).toBe('pending')
  for (const result of [trace, ...trace.steps]) expect(result.latencyMs).toBeGreaterThanOrEqual(0)
  expect(RunTraceSchema.parse(JSON.parse(JSON.stringify(trace)))).toEqual(trace)
  expect(fetchSpy).not.toHaveBeenCalled()
})

it('rejects a fabricated count and prevents approval', async () => {
  const trace = await runAgent({ ...request, simulateAuditFailure: true })
  expect(trace.auditor.verdict).toBe('REJECT')
  expect(failures(trace.auditor)).toEqual(['grounding'])
  expect(trace.auditor.remediation[0]).toMatch(/Recount/)
  expect(() => approveRun(trace)).toThrow(/PASS/)
  expect(rejectRun(trace).approvalStatus).toBe('rejected')
})

it('rejects unknown scopes without silently widening them', async () => {
  const trace = await runAgent({ ...request, marketId: 'unknown', commodityId: 'unknown' })
  expect(trace.proposal.count).toBe(0)
  expect(failures(trace.auditor)).toEqual(['known-market', 'known-commodity'])
})

it('checks exact bounds, provenance, stale flags, schemas and tool evidence', async () => {
  const { steps, proposal } = await runAgent(request)
  const audit = (value: unknown) => failures(auditRun(request, steps, value))
  const example = proposal.example!
  expect(audit({ ...proposal, example: { ...example, modalPrice: 99999, maxPrice: 99999 } }))
    .toEqual(['bounds', 'grounding'])
  expect(audit({ ...proposal, example: { ...example, sourceNote: 'invented' } })).toContain('grounding')
  expect(audit({ ...proposal, stale: !proposal.stale })).toContain('freshness')
  expect(audit({ count: -1 })).toContain('schema')
  const prices = steps[2].payload
  if (prices?.tool === 'prices') prices.rows.pop()
  expect(audit(proposal)).toContain('data-source')
})

it('supports immutable one-way decisions without writing even on corrupt storage', async () => {
  localStorage.setItem(APP_STATE_KEY, '{')
  const write = vi.spyOn(Storage.prototype, 'setItem')
  const trace = await runAgent({ ...request, goal: 'prices' })
  expect(trace.storageStatus).toBe('corrupted')
  expect(trace.steps).toHaveLength(3)
  expect(approveRun(trace).approvalStatus).toBe('approved')
  const rejected = rejectRun(trace)
  expect(rejected.approvalStatus).toBe('rejected')
  expect(() => approveRun(rejected)).toThrow(/decided/)
  expect(trace.approvalStatus).toBe('pending')
  expect(write).not.toHaveBeenCalled()
  expect(localStorage.getItem(APP_STATE_KEY)).toBe('{')
})

it('pins local rates during streaming and rechecks changed data before approval', async () => {
  const quote = (await runAgent(request)).proposal.example!
  const state = createAppState()
  state.rates.push({ ...quote, source: 'manual', verificationStatus: 'unverified' })
  localStorage.setItem(APP_STATE_KEY, JSON.stringify(state))
  const trace = await runAgent(request, event => {
    if (event.type === 'planned') localStorage.removeItem(APP_STATE_KEY)
  })
  expect(trace.proposal.example?.source).toBe('manual')
  expect(trace.auditor.verdict).toBe('PASS')
  expect(() => approveRun(trace)).toThrow(/PASS/)
})

it.each([{ goal: ' ' }, { mode: 'remote' }, { marketId: 1 }, { tool: 'write' }])(
  'rejects malformed requests %j', async fields => {
    await expect(runAgent({ ...request, ...fields })).rejects.toThrow(ZodError)
  },
)

it('rejects tools outside the allowlist', () => {
  expect(() => createToolRunner().run({ tool: 'write' })).toThrow(ZodError)
})
