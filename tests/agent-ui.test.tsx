import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
