import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { approveRun, runAgent, RunTraceSchema } from './index'

const request = { goal: 'Compare', commodityId: 'onion', mode: 'byo_llm', model: 'test-model' }
const provider = { apiKey: 'mock-private-value', baseUrl: 'https://example.test/v1/' }
const fetchMock = vi.fn<typeof fetch>()
const run = () => runAgent(request, undefined, provider)
const reference = async () => (await runAgent({ goal: request.goal, commodityId: 'onion', mode: 'deterministic' })).proposal
function respond(content: string) {
  fetchMock.mockResolvedValue(Response.json({ choices: [{ message: { content } }] }))
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

it('posts only scoped price evidence, validates the response, and never exports credentials', async () => {
  const proposal = await reference()
  expect(fetchMock).not.toHaveBeenCalled()
  respond(JSON.stringify(proposal))
  const events: unknown[] = []
  const trace = await runAgent(request, event => { events.push(event) }, provider)
  expect(trace.request).toEqual(request)
  expect(trace.auditor.verdict).toBe('PASS')
  expect(approveRun(trace).approvalStatus).toBe('approved')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toBe('https://example.test/v1/chat/completions')
  expect(init).toMatchObject({ redirect: 'error', credentials: 'omit', method: 'POST',
    headers: { Authorization: 'Bearer ' + provider.apiKey } })
  const body = JSON.parse(String(init?.body))
  expect(body.tools).toBeUndefined()
  expect(JSON.parse(body.messages[1].content).prices).toEqual(trace.steps[2].payload)
  for (const data of [trace, events, body, localStorage, sessionStorage]) {
    expect(JSON.stringify(data)).not.toContain(provider.apiKey)
    expect(JSON.stringify(data)).not.toContain('Authorization')
  }
})

it.each(['count', 'market', 'bounds', 'freshness', 'schema', 'reflection'])('rejects %s violations', async kind => {
  const proposal = await reference()
  const example = proposal.example!
  const cases = {
    count: { ...proposal, count: 999 },
    market: { ...proposal, example: { ...example, marketId: 'unknown' } },
    bounds: { ...proposal, example: { ...example, modalPrice: 999, maxPrice: 999 } },
    freshness: { ...proposal, stale: !proposal.stale },
    schema: { ...proposal, extra: true },
    reflection: { ...proposal, example: { ...example, sourceNote: provider.apiKey } },
  }
  respond(JSON.stringify(cases[kind as keyof typeof cases]))
  const trace = await run()
  expect(trace.auditor.verdict).toBe('REJECT')
  expect(JSON.stringify(trace)).not.toContain(provider.apiKey)
  expect(RunTraceSchema.parse(JSON.parse(JSON.stringify(trace)))).toEqual(trace)
  expect(() => approveRun(trace)).toThrow(/PASS/)
})

it.each([[401, 'unauthorized'], [429, 'clientError'], [503, 'serverError']] as const)(
  'ignores HTTP %i bodies', async (status, code) => {
    fetchMock.mockResolvedValue(new Response(provider.apiKey, { status }))
    await expect(run()).rejects.toMatchObject({ code, message: code })
  })

it('sanitizes network errors and malformed JSON at both levels', async () => {
  fetchMock.mockRejectedValueOnce(new Error(provider.apiKey))
  await expect(run()).rejects.toMatchObject({ code: 'network', message: 'network' })
  fetchMock.mockResolvedValueOnce(new Response(provider.apiKey))
  await expect(run()).rejects.toMatchObject({ code: 'malformed', message: 'malformed' })
  respond(provider.apiKey)
  await expect(run()).rejects.toMatchObject({ code: 'malformed', message: 'malformed' })
})

it('blocks missing keys, unsafe endpoints and reflected credentials before dispatch', async () => {
  await expect(runAgent(request)).rejects.toMatchObject({ code: 'missingKey' })
  for (const baseUrl of ['http://example.test', 'https://example.test/?key=x', 'https://u:p@example.test']) {
    await expect(runAgent(request, undefined, { ...provider, baseUrl })).rejects.toMatchObject({ code: 'invalidConfig' })
  }
  await expect(runAgent({ ...request, model: provider.apiKey }, undefined, provider))
    .rejects.toMatchObject({ code: 'invalidConfig' })
  expect(fetchMock).not.toHaveBeenCalled()
})

it('aborts a slow request', async () => {
  fetchMock.mockImplementation((_, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error(provider.apiKey)))
  }))
  await expect(runAgent(request, undefined, { ...provider, timeoutMs: 5 })).rejects.toMatchObject({ code: 'timeout' })
})
