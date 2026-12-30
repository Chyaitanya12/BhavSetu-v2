import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import rateSeed from '../data/rates-seed.json'
import { BasketCalculator } from '../src/components/BasketCalculator'
import { RateBoard } from '../src/components/RateBoard'
import { I18nProvider } from '../src/i18n/I18nContext'
import en from '../src/i18n/en.json'
import hi from '../src/i18n/hi.json'
import mr from '../src/i18n/mr.json'
import { t } from '../src/i18n'
import { buildComparisonRows } from '../src/lib/pricing'
import { BASKET_KEY } from '../src/lib/storage'
import { RatesSeedSchema } from '../src/lib/schemas'

const referenceDate = '2026-12-29'
const originalLang = document.documentElement.lang

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.removeItem(BASKET_KEY)
  window.localStorage.removeItem('bhavsetu:v1:locale')
  document.documentElement.lang = originalLang
})

function renderBoard(date = referenceDate) {
  render(<RateBoard referenceDate={date} />, { wrapper: I18nProvider })
  return {
    basket: within(screen.getByRole('region', { name: en.basket.title })),
    trends: within(screen.getByRole('region', { name: t('en', 'trends.title', { name: 'Onion' }) })),
  }
}

function edit(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } })
}

function quantity(name: string) {
  return screen.getByRole('spinbutton', { name: t('en', 'basket.weight', { name }) })
}

function expectTotal(label: string, value: string) {
  const totals = screen.getByRole('region', { name: en.basket.title }).querySelector('dl')!
  expect(within(totals).getByText(label).nextElementSibling?.textContent).toBe(value)
}

describe('household basket UI', () => {
  it('restores fractional quantities after remount and clears them on basket reset', () => {
    renderBoard()
    edit(quantity('Onion'), '0.5')
    cleanup()
    const { basket } = renderBoard()
    expect(quantity('Onion')).toHaveValue(0.5)
    expectTotal(en.basket.retailTotal, '₹42.50')
    fireEvent.click(basket.getByRole('button', { name: en.basket.reset }))
    expect(localStorage.getItem(BASKET_KEY)).toBeNull()
  })

  it('rejects invalid stored quantities and keeps working when writes fail', () => {
    localStorage.setItem(BASKET_KEY, '[["onion",-1]]')
    const { basket } = renderBoard()
    expect(basket.getByText(en.basket.empty)).toBeVisible()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    edit(quantity('Onion'), '1')
    expectTotal(en.basket.retailTotal, '₹85.00')
    expect(basket.getByText(en.errors.storage)).toBeVisible()
  })

  it('prices fractional kilograms and explains why the seed snapshots cannot show savings', () => {
    const { basket } = renderBoard()
    expect(basket.getByText(en.basket.empty)).toBeVisible()
    edit(quantity('Onion'), '0.5')
    const onion = within(basket.getAllByRole('listitem')[0])
    expect(onion.getByText('₹42.50')).toBeVisible()
    expect(onion.getByText('₹15.57')).toBeVisible()
    expect(onion.getByText(en.basket.difference).nextElementSibling).toHaveTextContent('N/A')
    expect(onion.getByText(en.rates.markupLabel).nextElementSibling).toHaveTextContent('N/A')
    expect(basket.getByText(/Different markets.*6-day gap.*Comparable pairs: 0/)).toBeVisible()
    expect(basket.getByText(en.basket.comparisonNote)).toBeVisible()
    edit(quantity('Potato'), '1')
    expectTotal(en.basket.retailTotal, '₹67.50')
    expectTotal(en.basket.wholesaleTotal, '₹37.04')
    expectTotal(en.basket.savings, 'N/A')
  })

  it('steps by a quarter kg, removes at zero and resets every quantity', () => {
    const { basket } = renderBoard()
    const plus = basket.getByRole('button', { name: 'Increase Onion quantity' })
    const minus = basket.getByRole('button', { name: 'Decrease Onion quantity' })
    expect(minus).toBeDisabled()
    fireEvent.click(plus)
    expect(quantity('Onion')).toHaveValue(0.25)
    expectTotal(en.basket.retailTotal, '₹21.25')
    expectTotal(en.basket.wholesaleTotal, '₹7.79')
    fireEvent.click(minus)
    expect(basket.getByText(en.basket.empty)).toBeVisible()
    fireEvent.click(plus)
    edit(quantity('Tomato'), '1.5')
    fireEvent.click(basket.getByRole('button', { name: en.basket.reset }))
    for (const input of basket.getAllByRole('spinbutton')) expect(input).toHaveValue(0)
    expectTotal(en.basket.retailTotal, '₹0.00')
    expectTotal(en.basket.wholesaleTotal, '₹0.00')
    expectTotal(en.basket.savings, 'N/A')
    expect(basket.queryByText(en.basket.comparisonNote)).not.toBeInTheDocument()
  })

  it('keeps quarter-kg adjustments accurate after a manual decimal edit', () => {
    const { basket } = renderBoard()
    const input = quantity('Onion')
    edit(input, '0.3')
    fireEvent.click(basket.getByRole('button', { name: 'Decrease Onion quantity' }))
    expect(input).toHaveValue(0.05)
    expect(input).toBeValid()
    expectTotal(en.basket.retailTotal, '₹4.25')
    fireEvent.click(basket.getByRole('button', { name: 'Increase Onion quantity' }))
    expect(input).toHaveValue(0.3)
  })

  it('excludes invalid or negative edits and accepts a subsequent valid quantity', () => {
    const { basket } = renderBoard()
    const input = quantity('Onion')
    for (const invalid of ['-1', 'NaN', 'Infinity', '1e999', '']) {
      edit(input, '1')
      edit(input, invalid)
      fireEvent.blur(input)
      expect(input).toHaveValue(0)
      expectTotal(en.basket.retailTotal, '₹0.00')
      expect(basket.getByRole('list')).not.toHaveTextContent(/NaN|Infinity/)
    }
    edit(input, '0.5')
    expectTotal(en.basket.retailTotal, '₹42.50')
  })

  it('preserves quantities during searches and reprices missing sides when changing markets', () => {
    const { basket } = renderBoard()
    edit(quantity('Onion'), '1')
    edit(screen.getByRole('searchbox'), 'batata')
    expectTotal(en.basket.retailTotal, '₹85.00')
    const market = screen.getByRole('combobox', { name: en.market.select })
    edit(market, 'itwara-bazar')
    expectTotal(en.basket.retailTotal, '₹85.00')
    expectTotal(en.basket.wholesaleTotal, 'N/A')
    expect(basket.getByText(t('en', 'basket.missing', { retail: 0, wholesale: 1 }))).toBeVisible()
    edit(market, 'apmc-hadgaon-tamsa')
    expectTotal(en.basket.retailTotal, 'N/A')
    expectTotal(en.basket.wholesaleTotal, '₹31.14')
    expect(basket.getByText(t('en', 'basket.missing', { retail: 1, wholesale: 0 }))).toBeVisible()
    edit(market, 'vazirabad')
    expect(quantity('Onion')).toHaveValue(1)
    expectTotal(en.basket.wholesaleTotal, 'N/A')
    expectTotal(en.basket.savings, 'N/A')
    expect(basket.getByText(t('en', 'basket.missing', { retail: 1, wholesale: 1 }))).toBeVisible()
  })

  it('shows savings and percentage markup only for a comparable pair', () => {
    const { rates, commodities } = RatesSeedSchema.parse(rateSeed)
    const quotes = rates.filter(r => r.commodityId === 'onion').map(rate => {
      const price = rate.priceType === 'retail' ? 30 : 20
      return {
        ...rate, marketId: 'apmc-nanded', observedDate: referenceDate,
        minPrice: price, modalPrice: price, maxPrice: price,
        originalPrice: rate.originalUnit === 'quintal' ? price * 100 : price,
      }
    })
    const rows = buildComparisonRows(commodities, quotes, referenceDate)
    render(<BasketCalculator rows={rows} marketName={en.market.all} />, { wrapper: I18nProvider })
    edit(quantity('Onion'), '0.5')
    expectTotal(en.basket.savings, '₹5.00')
    expect(screen.getByText('50%')).toBeVisible()
    expect(screen.queryByText(en.basket.comparisonNote)).not.toBeInTheDocument()
  })
})

describe('price trend UI', () => {
  it('renders both Recharts lines, flags the simulation and changes windows and statistics', async () => {
    // ResponsiveContainer measures client dimensions when ResizeObserver is available.
    vi.stubGlobal('ResizeObserver', class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    })
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(294)
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(230)
    const { trends } = renderBoard()
    expect(trends.getByText(en.badges.synthetic_demo)).toBeVisible()
    expect(trends.getByText(t('en', 'trends.demoNotice', { days: 7 }))).toBeVisible()
    const plot = await trends.findByRole('application', {}, { timeout: 4000 })
    await waitFor(() => expect(plot.querySelectorAll('.recharts-line-curve')).toHaveLength(2))
    const controls = within(trends.getByRole('group', { name: en.trends.range }))
    const week = controls.getByRole('button', { name: '7D', pressed: true })
    const month = controls.getByRole('button', { name: '30D', pressed: false })
    const stats = within(trends.getByRole('table', { name: en.trends.perKg }))
    expect(stats.getByText('₹77.34')).toBeVisible()
    expect(stats.getByText('₹31.50')).toBeVisible()
    expect(stats.getByText('+₹7.66')).toBeVisible()
    expect(stats.getByText('-1.14%')).toBeVisible()
    fireEvent.click(trends.getByText(en.trends.table))
    const daily = within(trends.getByRole('table', { name: en.trends.table }))
    expect(daily.getAllByRole('row')).toHaveLength(8)
    fireEvent.click(month)
    expect(month).toHaveAttribute('aria-pressed', 'true')
    expect(week).toHaveAttribute('aria-pressed', 'false')
    expect(stats.getByText('₹71.71')).toBeVisible()
    expect(stats.getByText('₹31.08')).toBeVisible()
    expect(stats.getByText('+18.53%')).toBeVisible()
    expect(daily.getAllByRole('row')).toHaveLength(31)
    fireEvent.click(week)
    expect(week).toHaveAttribute('aria-pressed', 'true')
    expect(daily.getAllByRole('row')).toHaveLength(8)
  })

  it('selects only demo commodities and updates the title, prices and market availability', () => {
    const { trends } = renderBoard()
    expect(trends.getAllByRole('radio')).toHaveLength(3)
    fireEvent.click(trends.getByRole('radio', { name: 'Tomato' }))
    expect(trends.getByRole('heading', { name: 'Price trends for Tomato' })).toBeVisible()
    const stats = within(trends.getByRole('table', { name: en.trends.perKg }))
    expect(stats.getByText('₹45.57')).toBeVisible()
    expect(stats.getByText('₹18.36')).toBeVisible()
    edit(screen.getByRole('combobox'), 'itwara-bazar')
    expect(trends.getByText(en.trends.insufficient)).toBeVisible()
    expect(trends.queryByRole('table')).not.toBeInTheDocument()
    edit(screen.getByRole('combobox'), 'apmc-nanded')
    expect(trends.getByRole('radio', { name: 'Tomato' })).toBeChecked()
    expect(trends.getByRole('table', { name: en.trends.perKg })).toHaveTextContent('₹45.57')
  })

  it('does not reveal demo points after an earlier board date', () => {
    const { trends } = renderBoard('2026-12-21')
    fireEvent.click(trends.getByText(en.trends.table))
    const daily = trends.getByRole('table', { name: en.trends.table })
    expect(daily.querySelector('tbody tr:last-child time')).toHaveAttribute('datetime', '2026-12-21')
    expect(daily).not.toHaveTextContent('₹85.00')
  })

  it('switches basket and chart text together while retaining quantity, commodity and range', () => {
    const { trends } = renderBoard()
    edit(quantity('Onion'), '0.5')
    fireEvent.click(trends.getByRole('radio', { name: 'Potato' }))
    fireEvent.click(trends.getByRole('button', { name: '30D' }))
    for (const [locale, dict, onion, potato] of [
      ['en', en, 'Onion', 'Potato'], ['hi', hi, 'प्याज', 'आलू'], ['mr', mr, 'कांदा', 'बटाटा'],
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name: dict.common.languages[locale] }))
      const basket = within(screen.getByRole('region', { name: dict.basket.title }))
      expect(basket.getByRole('spinbutton', { name: t(locale, 'basket.weight', { name: onion }) })).toHaveValue(0.5)
      expect(basket.getByText(dict.basket.comparisonNote)).toBeVisible()
      expect(trends.getByRole('radio', { name: potato, checked: true })).toBeInTheDocument()
      expect(trends.getByRole('heading', { name: t(locale, 'trends.title', { name: potato }) })).toBeVisible()
      expect(trends.getByRole('button', { name: t(locale, 'trends.daysShort', { days: 30 }), pressed: true })).toBeVisible()
      expect(trends.getByText(dict.badges.synthetic_demo)).toBeVisible()
      expect(trends.getByText(dict.trends.min)).toBeVisible()
    }
  })
})
