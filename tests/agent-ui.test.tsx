import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../src/App'
import en from '../src/i18n/en.json'
import hi from '../src/i18n/hi.json'
import mr from '../src/i18n/mr.json'
import { RunTraceSchema } from '../src/lib/agents'

const { agent } = en
const button = (name: string) => screen.getByRole('button', { name })
const goal = 'Check trends and outliers'
const run = () => fireEvent.click(button(agent.run))
const trace = () => RunTraceSchema.parse(JSON.parse(document.querySelector('pre')!.textContent!))
const originalPath = location.href
const originalLang = document.documentElement.lang

beforeEach(async () => {
  history.replaceState(null, '', '/agent')
  render(<App />)
  fireEvent.change(await screen.findByLabelText(agent.goal), { target: { value: goal } })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.removeItem('bhavsetu:v1:locale')
  history.replaceState(null, '', originalPath)
  document.documentElement.lang = originalLang
})

it('streams scoped tool results, shows exact timings and exposes a validated approval trace', async () => {
  expect(screen.getByRole('link', { name: en.nav.agent })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByText(agent.local)).toBeVisible()
  const [market, commodity] = screen.getAllByRole('combobox')
  expect(within(market).getAllByRole('option')).toHaveLength(24)
  expect(within(commodity).getAllByRole('option')).toHaveLength(8)
  fireEvent.change(market, { target: { value: 'itwara-bazar' } })
  fireEvent.change(commodity, { target: { value: 'onion' } })
  run()
  expect(screen.getByText(agent.planner)).toBeVisible()
  expect(screen.getByText(agent.runner)).toBeVisible()
  expect(screen.queryByText(agent.auditor)).toBeNull()
  expect(await screen.findByText(agent.pending)).toBeVisible()
  expect(screen.getByText(agent.auditor)).toBeVisible()
  expect(screen.getAllByText(agent.PASS)).toHaveLength(8)
  expect(screen.getAllByText(/\d+\.\d{2} ms$/)).toHaveLength(6)
  expect(button(agent.reject)).toBeEnabled()
  fireEvent.click(screen.getByText(agent.json))
  expect(document.querySelector('pre')).toBeVisible()
  const record = trace()
  expect(record.request).toMatchObject({ goal, marketId: 'itwara-bazar', commodityId: 'onion' })
  expect(record.steps.map(r => r.step.tool)).toEqual(['markets', 'commodities', 'prices', 'anomalies', 'trends'])
  fireEvent.click(button(agent.approve))
  expect(trace()).toEqual({ ...record, approvalStatus: 'approved' })
  expect(button(agent.reject)).toBeDisabled()
})

it('blocks both actions on REJECT and supports a clean retry and human rejection without writes', async () => {
  const write = vi.spyOn(Storage.prototype, 'setItem')
  const simulation = screen.getByLabelText(agent.simulate)
  fireEvent.click(simulation)
  run()
  expect(await screen.findByText(agent.blocked)).toBeVisible()
  const rule = within(screen.getByText(agent.grounding).closest('li')!)
  expect(rule.getByText(agent.REJECT)).toBeVisible()
  expect(rule.getByText(agent.groundingFix)).toBeVisible()
  expect(button(agent.approve)).toBeDisabled()
  expect(button(agent.reject)).toBeDisabled()
  fireEvent.click(simulation)
  run()
  await screen.findByText(agent.pending)
  expect(screen.queryByText(agent.groundingFix)).toBeNull()
  fireEvent.click(button(agent.reject))
  expect(screen.getByText(agent.rejected)).toBeVisible()
  expect(screen.getByText(agent.safe)).toBeVisible()
  expect(write).not.toHaveBeenCalled()
})

it('switches navigation, rule labels and remediation between all three languages', async () => {
  fireEvent.click(screen.getByLabelText(agent.simulate))
  run()
  await screen.findByText(agent.blocked)
  for (const [language, dict] of [['hi', hi], ['mr', mr], ['en', en]] as const) {
    fireEvent.click(button(en.common.languages[language]))
    expect(screen.getByRole('link', { name: dict.nav.agent })).toBeVisible()
    expect(screen.getByText(dict.agent.groundingFix)).toBeVisible()
    expect(screen.getByText(dict.agent.grounding)).toBeVisible()
  }
})

it('keeps BYO credentials masked and ephemeral across locales, clear, and mode changes', () => {
  expect(screen.getByLabelText(agent.local)).toBeChecked()
  fireEvent.click(screen.getByLabelText(agent.byo))
  const key = screen.getByLabelText(agent.key)
  expect(key).toHaveAttribute('type', 'password')
  expect(screen.getByLabelText(agent.model)).toHaveValue('gpt-4o-mini')
  expect(screen.getByLabelText(agent.baseUrl)).toHaveValue('https://api.openai.com/v1')
  fireEvent.change(key, { target: { value: 'mock-private-value' } })
  for (const [language, dict] of [['hi', hi], ['mr', mr], ['en', en]] as const) {
    fireEvent.click(button(en.common.languages[language]))
    expect(screen.getByText(dict.agent.privacy)).toBeVisible()
    expect(button(dict.agent.clearKey)).toBeEnabled()
  }
  fireEvent.click(button(agent.clearKey))
  expect(key).toHaveValue('')
  fireEvent.change(key, { target: { value: 'mock-private-value' } })
  fireEvent.click(screen.getByLabelText(agent.local))
  fireEvent.click(screen.getByLabelText(agent.byo))
  expect(screen.getByLabelText(agent.key)).toHaveValue('')
  expect(JSON.stringify(localStorage)).not.toContain('mock-private-value')
})

it('blocks approval of a hallucinated model count and recovers from provider errors locally', async () => {
  const secret = 'mock-private-value'
  const content = JSON.stringify({ count: 999, example: null, stale: null })
  const fetchMock = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content } }] }))
    .mockResolvedValueOnce(new Response(secret, { status: 401 }))
  fireEvent.click(screen.getByLabelText(agent.byo))
  fireEvent.change(screen.getByLabelText(agent.key), { target: { value: secret } })
  run()
  await screen.findByText(agent.blocked)
  expect(button(agent.approve)).toBeDisabled()
  expect(trace().request).toMatchObject({ mode: 'byo_llm', model: 'gpt-4o-mini' })
  expect(JSON.stringify(trace())).not.toContain(secret)
  run()
  expect(await screen.findByRole('alert')).toHaveTextContent(agent.unauthorized)
  expect(document.body.textContent).not.toContain(secret)
  fireEvent.click(screen.getByLabelText(agent.local))
  run()
  await screen.findByText(agent.pending)
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it.each(['cancel', 'unmount'])('aborts an active provider request on %s and clears the key', async action => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((_, init) =>
    new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
    }))
  fireEvent.click(screen.getByLabelText(agent.byo))
  fireEvent.change(screen.getByLabelText(agent.key), { target: { value: 'mock-private-value' } })
  run()
  await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
  const signal = fetchMock.mock.calls[0][1]?.signal
  expect(signal?.aborted).toBe(false)
  if (action === 'cancel') {
    fireEvent.click(button(en.common.cancel))
  } else {
    fireEvent.click(screen.getByRole('link', { name: en.nav.manage }))
    fireEvent.click(screen.getByRole('link', { name: en.nav.agent }))
    fireEvent.click(await screen.findByLabelText(agent.byo))
  }
  expect(signal?.aborted).toBe(true)
  expect(screen.getByLabelText(agent.key)).toHaveValue('')
  expect(screen.queryByRole('alert')).toBeNull()
})
