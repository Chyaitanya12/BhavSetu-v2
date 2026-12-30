import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import en from '../src/i18n/en.json'
import hi from '../src/i18n/hi.json'
import mr from '../src/i18n/mr.json'
import { t } from '../src/i18n'
import { APP_STATE_KEY, AppStateSchema, BASKET_KEY } from '../src/lib/storage'
import { vendors } from '../data/vendors-seed.json'
import { rates } from '../data/rates-seed.json'

const localeKey = 'bhavsetu:v1:locale'
const originalLang = document.documentElement.lang
const originalPath = location.href
const { manage, common } = en
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const link = (name: string) => screen.getByRole('link', { name })
const tab = (name: string) => screen.getByRole('tab', { name })
const change = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } })
const saved = () => AppStateSchema.parse(JSON.parse(localStorage.getItem(APP_STATE_KEY)!))
const onion = () => within(screen.getByRole('article', { name: 'Onion' }))

beforeEach(() => {
  // Keep the observation date just after the retail reference, regardless of CI time zone.
  vi.setSystemTime(new Date('2026-12-29T06:00:00Z'))
  history.replaceState(null, '', '/manage')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.removeItem(APP_STATE_KEY)
  localStorage.removeItem(BASKET_KEY)
  localStorage.removeItem(localeKey)
  localStorage.removeItem('unrelated')
  history.replaceState(null, '', originalPath)
  document.documentElement.lang = originalLang
})

function selectItwara() {
  change(screen.getByRole('combobox', { name: en.market.select }), 'itwara-bazar')
}

function prices(min = '40', modal = '41', max = '42') {
  change(screen.getByLabelText(manage.min), min)
  change(screen.getByLabelText(manage.modal), modal)
  change(screen.getByLabelText(manage.max), max)
}

describe('app navigation', () => {
  it('normalizes unknown paths, pushes both routes and responds to back and forward', () => {
    history.replaceState(null, '', '/unknown')
    render(<App />)
    function current(path: string) {
      expect(location.pathname).toBe(path)
      const home = path === '/'
      expect(link(home ? manage.home : en.nav.manage)).toHaveAttribute('aria-current', 'page')
      expect(link(home ? en.nav.manage : manage.home)).not.toHaveAttribute('aria-current')
      expect(Boolean(screen.queryByRole('tablist'))).toBe(!home)
    }
    current('/')
    fireEvent.click(link(en.nav.manage))
    current('/manage')
    fireEvent.click(link(manage.home))
    current('/')
    for (const path of ['/manage', '/']) {
      history.replaceState(null, '', path)
      fireEvent(window, new PopStateEvent('popstate'))
      current(path)
    }
  })

  it('exposes four ordered tabs and wraps keyboard focus in both directions', () => {
    render(<App />)
    const tabs = within(screen.getByRole('tablist', { name: manage.title })).getAllByRole('tab')
    const names = [manage.adminTab, manage.vendorTab, manage.communityTab, manage.import]
    expect(tabs).toHaveLength(4)
    for (const [index, name] of names.entries()) {
      expect(tabs[index]).toHaveAccessibleName(name)
      fireEvent.click(tab(name))
      for (const item of tabs) expect(item).toHaveAttribute('aria-selected', String(item === tab(name)))
      expect(screen.getByRole('tabpanel', { name })).toHaveAttribute('id', tab(name).getAttribute('aria-controls'))
    }
    fireEvent.click(tab(manage.adminTab))
    tab(manage.adminTab).focus()
    function move(key: 'ArrowRight' | 'ArrowLeft', name: string) {
      fireEvent.keyDown(document.activeElement!, { key })
      expect(tab(name)).toHaveFocus()
      expect(tab(name)).toHaveAttribute('aria-selected', 'true')
    }
    move('ArrowRight', manage.vendorTab)
    move('ArrowRight', manage.communityTab)
    move('ArrowRight', manage.import)
    fireEvent.keyDown(tab(manage.import), { key: 'ArrowRight' })
    expect(tab(manage.adminTab)).toHaveFocus()
    expect(tab(manage.adminTab)).toHaveAttribute('aria-selected', 'true')
    for (const name of [...names].reverse()) move('ArrowLeft', name)
  })
})

describe('manual entries and backups', () => {
  it.each([
    ['45', '41', '42', en.validation.priceRange],
    ['40', '43', '42', en.validation.priceRange],
    ['-1', '41', '42', en.validation.price],
    ['40', '1e999', '42', en.validation.price],
  ])('rejects %s / %s / %s without writing', (min, modal, max, error) => {
    render(<App />)
    prices(min, modal, max)
    click(common.save)
    expect(screen.getByRole('status')).toHaveTextContent(error)
    expect(localStorage.getItem(APP_STATE_KEY)).toBeNull()
  })

  it('replaces the original key on successive date edits', () => {
    render(<App />)
    prices()
    click(common.save)
    fireEvent.click(screen.getByText(manage.edit))
    for (const date of ['2026-12-28', '2026-12-27']) {
      change(screen.getByLabelText(manage.date), date)
      click(common.save)
      expect(saved().rates.map(r => r.observedDate)).toEqual([date])
    }
  })

  it('retains fractional quintal prices through editing and resaving', () => {
    render(<App />)
    click('₹/quintal')
    prices('2000.12', '2000.34', '2000.47')
    click(common.save)
    const original = saved().rates
    expect(original).toMatchObject([{ originalPrice: 2000.34, modalPrice: 20 }])
    fireEvent.click(screen.getByText(manage.edit))
    expect(screen.getByLabelText(manage.min)).toHaveValue(2000.12)
    expect(screen.getByLabelText(manage.modal)).toHaveValue(2000.34)
    expect(screen.getByLabelText(manage.max)).toHaveValue(2000.47)
    click(common.save)
    expect(saved().rates).toEqual(original)
  })

  it('keeps the original modal quote when a v1 record has no raw endpoints', () => {
    const view = render(<App />)
    click('₹/quintal')
    prices('2110.75', '2110.75', '2110.75')
    click(common.save)
    const state = saved()
    const rate = state.rates[0]
    if (rate.source === 'manual') delete rate.originalQuintalRange
    view.unmount()
    localStorage.setItem(APP_STATE_KEY, JSON.stringify(state))
    render(<App />)
    fireEvent.click(screen.getByText(manage.edit))
    expect(screen.getByLabelText(manage.modal)).toHaveValue(2110.75)
    click(common.save)
    expect(screen.getByText(manage.saved)).toBeVisible()
    expect(saved().rates[0]).toMatchObject({ originalPrice: 2110.75, modalPrice: 21.11 })
  })

  it('overlays the same seed key on Home immediately and after a fresh mount', () => {
    const view = render(<App />)
    selectItwara()
    change(screen.getByLabelText(manage.date), '2026-12-28')
    prices()
    click(common.save)
    expect(saved().rates).toMatchObject([{ marketId: 'itwara-bazar', commodityId: 'onion',
      modalPrice: 41, source: 'manual', verificationStatus: 'unverified' }])
    fireEvent.click(link(manage.home))
    function checkOverlay() {
      expect(onion().getByText('₹41/kg')).toBeVisible()
      expect(onion().getByText(manage.manual)).toBeVisible()
      expect(onion().getByText(en.badges.unverified)).toBeVisible()
      expect(onion().queryByText('₹85/kg')).toBeNull()
    }
    checkOverlay()
    view.unmount()
    render(<App />)
    checkOverlay()
    expect(rates.find(r => r.commodityId === 'onion' && r.priceType === 'retail')?.modalPrice).toBe(85)
  })

  it('downloads protected CSV and round-trip JSON and revokes both object URLs', async () => {
    render(<App />)
    prices()
    change(screen.getByLabelText(manage.note), '=SUM(A1)')
    click(common.save)
    const blobs: Blob[] = []
    const revoke = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL(blob: Blob) { return 'blob:export-' + blobs.push(blob) }
      static revokeObjectURL = revoke
    })
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    click(manage.csv)
    click(manage.json)
    expect(download).toHaveBeenCalledTimes(2)
    act(() => vi.advanceTimersByTime(1000))
    expect(revoke.mock.calls).toEqual([['blob:export-1'], ['blob:export-2']])
    vi.useRealTimers()
    expect(blobs[0]).toBeInstanceOf(Blob)
    expect(blobs[0].type).toMatch(/^text\/csv/)
    expect(await blobs[0].text()).toContain(",'=SUM(A1),")
    expect(blobs[1].type).toBe('application/json')
    expect(JSON.parse(await blobs[1].text())).toEqual(saved())
  })

  it('requires inline confirmation and preserves locale and unrelated keys', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    localStorage.setItem(BASKET_KEY, '[["onion",0.5]]')
    localStorage.setItem('unrelated', 'keep')
    render(<App />)
    prices()
    click(common.save)
    click(common.languages.mr)
    click(mr.manage.resetDemo)
    expect(screen.getByText(mr.manage.confirmReset)).toBeVisible()
    click(mr.common.cancel)
    expect(saved().rates).toHaveLength(1)
    click(mr.manage.resetDemo)
    expect(localStorage.getItem(BASKET_KEY)).not.toBeNull()
    click(mr.common.confirm)
    expect(localStorage.getItem(BASKET_KEY)).toBeNull()
    expect(localStorage.getItem(APP_STATE_KEY)).toBeNull()
    expect(localStorage.getItem(localeKey)).toBe('mr')
    expect(localStorage.getItem('unrelated')).toBe('keep')
    expect(screen.getByText(mr.manage.resetDone)).toBeVisible()
    expect(confirm).not.toHaveBeenCalled()
    expect(alert).not.toHaveBeenCalled()
  })
})

describe('local listings and reports', () => {
  it.each(['out_of_stock', 'low'] as const)('persists %s and updates the directory', status => {
    const view = render(<App />)
    fireEvent.click(tab(manage.vendorTab))
    const qty = screen.getByLabelText(manage.qty)
    change(qty, '3')
    change(screen.getByRole('combobox', { name: manage.stock }), status)
    const soldOut = status === 'out_of_stock'
    expect(qty).toHaveValue(soldOut ? 0 : 3)
    if (soldOut) expect(qty).toBeDisabled()
    click(common.save)
    const seller = vendors[0]
    expect(saved().vendors).toMatchObject([{ id: seller.id, isDemoContact: true,
      whatsappNumber: seller.whatsappNumber, offerings: [{ availabilityStatus: status, availableQty: soldOut ? 0 : 3 }] }])
    function checkSeller() {
      const card = screen.getByRole('button', { name: new RegExp(seller.displayName.en) })
      expect(card).toHaveTextContent(en.vendors.availability[status])
      expect(card).toHaveProperty('disabled', soldOut)
    }
    fireEvent.click(link(manage.home))
    checkSeller()
    view.unmount()
    render(<App />)
    checkSeller()
  })

  it('uses the seed only as fallback until three local observations qualify', () => {
    render(<App />)
    function recordRate(date: string) {
      fireEvent.click(tab(manage.adminTab))
      selectItwara()
      change(screen.getByLabelText(manage.date), date)
      prices('20', '20', '20')
      click(common.save)
    }
    function reportOnion() {
      fireEvent.click(tab(manage.communityTab))
      selectItwara()
      change(screen.getByLabelText(manage.proposal), '85')
      click(common.save)
      return saved().communityReports.at(-1)
    }

    recordRate('2026-12-26')
    recordRate('2026-12-27')
    expect(reportOnion()).toMatchObject({
      baselineSource: 'seed_modal', baseline: 85, deviationPct: 0, isOutlier: false,
    })
    recordRate('2026-12-25')
    expect(reportOnion()).toMatchObject({
      baselineSource: 'market_median', baseline: 20, deviationPct: 325, isOutlier: true,
    })
  })

  it.each([['170', '+100'], ['17', '-80']])('flags ₹%s and keeps reports out of rates', (value, deviation) => {
    render(<App />)
    fireEvent.click(tab(manage.communityTab))
    selectItwara()
    change(screen.getByLabelText(manage.proposal), value)
    expect(screen.getByText(t('en', 'rates.source', { source: manage.seed_modal }))).toBeVisible()
    expect(screen.getByText('₹85/kg')).toBeVisible()
    expect(screen.getByText(t('en', 'manage.deviation', { deviation }))).toBeVisible()
    click(common.save)
    expect(screen.getByText(manage.flagged)).toBeVisible()
    expect(screen.getByText(manage.pending_review)).toBeVisible()
    expect(saved().communityReports).toMatchObject([{ baseline: 85, baselineSource: 'seed_modal',
      deviationPct: Number(deviation), isOutlier: true, reviewStatus: 'pending_review' }])
    expect(saved().rates).toEqual([])
    fireEvent.click(link(manage.home))
    expect(onion().getByText('₹85/kg')).toBeVisible()
  })

  it('translates navigation, tabs, validation and saved report badges together', () => {
    render(<App />)
    fireEvent.click(tab(manage.communityTab))
    selectItwara()
    change(screen.getByLabelText(manage.proposal), '170')
    click(common.save)
    click(common.save)
    for (const dict of [en, hi, mr]) {
      if (dict !== en) click(common.languages[dict === hi ? 'hi' : 'mr'])
      expect(link(dict.nav.manage)).toHaveAttribute('aria-current', 'page')
      expect(link(dict.manage.home)).toBeVisible()
      expect(tab(dict.manage.adminTab)).toBeVisible()
      expect(tab(dict.manage.vendorTab)).toBeVisible()
      expect(tab(dict.manage.communityTab)).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByLabelText(dict.manage.proposal)).toBeVisible()
      expect(screen.getByText(dict.validation.price)).toBeVisible()
      expect(screen.getByText(dict.manage.flagged)).toBeVisible()
      expect(screen.getByText(dict.manage.pending_review)).toBeVisible()
    }
  })
})

describe('storage recovery', () => {
  it.each([
    ['{broken', hi.manage.corrupted],
    ['{"version":99}', hi.manage.unsupported_version],
  ])('warns without replacing %s even after a local edit', (raw, notice) => {
    localStorage.setItem(APP_STATE_KEY, raw)
    localStorage.setItem(localeKey, 'hi')
    render(<App />)
    expect(screen.getByText(notice)).toBeVisible()
    click(hi.common.close)
    expect(screen.queryByText(notice)).toBeNull()
    for (const label of [hi.manage.min, hi.manage.modal, hi.manage.max]) change(screen.getByLabelText(label), '40')
    click(hi.common.save)
    expect(localStorage.getItem(APP_STATE_KEY)).toBe(raw)
    expect(screen.getByText(hi.manage.localRates)).toBeVisible()
  })
})
