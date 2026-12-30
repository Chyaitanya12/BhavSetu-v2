import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import en from '../src/i18n/en.json'
import hi from '../src/i18n/hi.json'
import mr from '../src/i18n/mr.json'
import { t } from '../src/i18n'
import { serializeRatesToCsv } from '../src/lib/csv-export'
import { MAX_CSV_BYTES } from '../src/lib/csv-import'
import { seedRates } from '../src/lib/managedData'
import { APP_STATE_KEY, AppStateSchema, createAppState } from '../src/lib/storage'

const { manage, common } = en
const labels = manage.csvImport
const localeKey = 'bhavsetu:v1:locale'
const initialPath = location.href
const initialLang = document.documentElement.lang
const rate = { ...seedRates[0], observedDate: '2026-12-29', sourceNote: 'कांदा, "प्याज"' }
const csv = serializeRatesToCsv([rate])
const state = { ...createAppState('2026-12-28T00:00:00Z'), rates: [rate] }
const raw = () => localStorage.getItem(APP_STATE_KEY)
const saved = () => AppStateSchema.parse(JSON.parse(raw()!))
const button = (name: string) => screen.getByRole('button', { name })
const apply = () => button(manage.apply)
const url = 'https://docs.google.com/spreadsheets/d/e/example/pub?output=csv'

function open() {
  render(<App />)
  fireEvent.click(screen.getByRole('tab', { name: manage.import }))
}

function upload(text: string, read = async () => text) {
  const file = new File([text], 'rates.csv', { type: 'text/csv' })
  Object.defineProperty(file, 'text', { value: read })
  fireEvent.change(screen.getByLabelText(labels.file), { target: { files: [file] } })
}

function download(value = url) {
  fireEvent.change(screen.getByLabelText(labels.url), { target: { value } })
  fireEvent.click(button(manage.preview))
}

beforeEach(() => {
  history.replaceState(null, '', '/manage')
  vi.setSystemTime(new Date('2026-12-30T00:00:00Z'))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.removeItem(APP_STATE_KEY)
  localStorage.removeItem(localeKey)
  history.replaceState(null, '', initialPath)
  document.documentElement.lang = initialLang
})

describe('import preview and confirmation', () => {
  it('opens the fourth panel and wraps keyboard focus after Import', () => {
    open()
    const tabs = screen.getAllByRole('tab')
    expect(tabs).toHaveLength(4)
    expect(tabs[3]).toHaveAccessibleName(manage.import)
    expect(tabs[3]).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: manage.import })).toBeVisible()
    expect(apply()).toBeDisabled()
    fireEvent.keyDown(tabs[3], { key: 'ArrowRight' })
    expect(tabs[0]).toHaveFocus()
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
  })

  it('reads BOM and quoted Devanagari without writing before confirmation', async () => {
    open()
    const write = vi.spyOn(Storage.prototype, 'setItem')
    upload(csv)
    expect(await screen.findByText(rate.sourceNote)).toBeVisible()
    expect(screen.getByText(t('en', 'manage.csvImport.summary',
      { valid: 1, invalid: 0, existing: 0, repeated: 0 }))).toBeVisible()
    expect(write).not.toHaveBeenCalled()
    fireEvent.click(apply())
    expect(saved().rates).toEqual([rate])
    expect(screen.getByText(t('en', 'manage.csvImport.done', { added: 1, overwritten: 0, skipped: 0 }))).toBeVisible()
    expect(apply()).toBeDisabled()
  })

  it('blocks future dates and excludes them when applying a mixed file', async () => {
    open()
    const future = { ...rate, observedDate: '2099-12-31' }
    upload(serializeRatesToCsv([future]))
    expect(await screen.findByText(en.validation.futureDate)).toBeVisible()
    expect(apply()).toBeDisabled()
    expect(raw()).toBeNull()
    upload(serializeRatesToCsv([future, rate]))
    await screen.findByText(rate.sourceNote)
    expect(screen.getByText(en.validation.futureDate)).toBeVisible()
    fireEvent.click(apply())
    expect(saved().rates).toEqual([rate])
  })

  it('identifies invalid spreadsheet rows and persists only the valid row', async () => {
    open()
    const line = csv.split('\r\n')[1]
    upload(csv + [line.replace(',85,85,85,', ',99,85,85,'), line.replace(rate.observedDate, '2026-02-30'),
      line.replace(rate.marketId, 'unknown')].join('\r\n'))
    await screen.findByRole('table')
    for (const [index, error] of [en.validation.priceRange, en.validation.date, labels.unknown_market].entries()) {
      const row = screen.getByRole('row', { name: new RegExp('Row ' + (index + 3)) })
      expect(row).toHaveTextContent(error)
      expect(row).toHaveTextContent(labels.invalid)
    }
    expect(raw()).toBeNull()
    fireEvent.click(apply())
    expect(saved().rates).toEqual([rate])
  })

  it('blocks malformed headers and all-invalid files', async () => {
    open()
    upload(csv.replace('marketId', 'commodityId'))
    expect(await screen.findByText(t('en', 'manage.csvImport.missing_header', { column: 'marketId' }))).toBeVisible()
    expect(apply()).toBeDisabled()
    upload(csv.replace('onion', 'unknown'))
    expect(await screen.findByText(labels.unknown_commodity)).toBeVisible()
    expect(apply()).toBeDisabled()
    expect(raw()).toBeNull()
  })

  it.each(['skip', 'overwrite'])('%s resolves existing and intra-file duplicates and refreshes Home', async policy => {
    localStorage.setItem(APP_STATE_KEY, JSON.stringify(state))
    open()
    const replacement = { ...rate, originalPrice: 49, minPrice: 49, modalPrice: 49, maxPrice: 49 }
    const fresh = { ...seedRates[1], observedDate: rate.observedDate }
    upload(serializeRatesToCsv([rate, replacement, fresh]))
    await screen.findByRole('table')
    const select = screen.getByRole('combobox', { name: labels.policy })
    expect(select).toHaveValue('skip')
    expect(screen.getByText(t('en', 'manage.csvImport.summary',
      { valid: 3, invalid: 0, existing: 2, repeated: 1 }))).toBeVisible()
    const overwrite = policy === 'overwrite'
    fireEvent.change(select, { target: { value: policy } })
    const counts = { added: 1, overwritten: overwrite ? 1 : 0, skipped: overwrite ? 1 : 2 }
    expect(screen.getByText(t('en', 'manage.csvImport.plan', counts))).toBeVisible()
    expect(saved()).toEqual(state)
    fireEvent.click(apply())
    expect(saved().rates).toEqual([overwrite ? replacement : rate, fresh])
    expect(screen.getByText(t('en', 'manage.csvImport.done', counts))).toBeVisible()
    fireEvent.click(screen.getByRole('link', { name: manage.home }))
    const onion = within(screen.getByRole('article', { name: 'Onion' }))
    expect(onion.getByText(overwrite ? '₹49/kg' : '₹85/kg')).toBeVisible()
  })

  it('requires opt-in to normalize a raw quintal price exactly once', async () => {
    open()
    upload(csv.replace('85,kg,kg,85,85,85', '3114,quintal,quintal,3100,3114,3200'))
    expect(await screen.findByText('₹3114/quintal')).toBeVisible()
    expect(apply()).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: labels.convert }))
    expect(screen.getByText('₹31.14/kg')).toBeVisible()
    fireEvent.click(apply())
    expect(saved().rates).toMatchObject([{ originalPrice: 3114, originalUnit: 'quintal', unit: 'kg', modalPrice: 31.14 }])
  })

  it('clears a preview without touching locale or stored data', async () => {
    localStorage.setItem(APP_STATE_KEY, JSON.stringify(state))
    open()
    upload(csv)
    await screen.findByRole('table')
    expect(apply()).toBeDisabled()
    fireEvent.click(button(common.languages.mr))
    fireEvent.click(button(mr.common.clear))
    expect(screen.queryByRole('table')).toBeNull()
    expect(button(mr.manage.apply)).toBeDisabled()
    expect(localStorage.getItem(localeKey)).toBe('mr')
    expect(raw()).toEqual(JSON.stringify(state))
  })

  it('translates the panel, status, policy and errors during preview', async () => {
    open()
    upload(csv + csv.split('\r\n')[1].replace(rate.observedDate, '2026-02-30'))
    await screen.findByRole('table')
    for (const [locale, dict] of [['en', en], ['hi', hi], ['mr', mr]] as const) {
      fireEvent.click(button(common.languages[locale]))
      const l = dict.manage.csvImport
      expect(screen.getByRole('tab', { name: dict.manage.import })).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByLabelText(l.file)).toBeVisible()
      expect(screen.getByLabelText(l.url)).toBeVisible()
      expect(screen.getByText(l.new)).toBeVisible()
      expect(screen.getByText(l.invalid)).toBeVisible()
      expect(screen.getByText(dict.validation.date)).toBeVisible()
      const policy = within(screen.getByRole('combobox', { name: l.policy }))
      for (const name of [l.skip, l.overwrite]) expect(policy.getByRole('option', { name })).toBeInTheDocument()
    }
  })

  it('warns on quota errors without claiming a successful save', async () => {
    open()
    upload(csv)
    await screen.findByRole('table')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('', 'QuotaExceededError') })
    fireEvent.click(apply())
    expect(screen.getByText(manage.quota_exceeded)).toBeVisible()
    expect(raw()).toBeNull()
  })

  it('rejects large files before reading, and handles file read failures', async () => {
    open()
    const read = vi.fn(async () => { throw new Error('unreadable') })
    upload('a'.repeat(MAX_CSV_BYTES + 1), read)
    expect(screen.getByText(labels.too_large)).toBeVisible()
    expect(read).not.toHaveBeenCalled()
    upload(csv, read)
    expect(await screen.findByText(labels.read)).toBeVisible()
    expect(apply()).toBeDisabled()
  })
})

describe('published CSV preview', () => {
  it('blocks HTTP before fetch', () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    open()
    download('http://example.org/file.csv')
    expect(fetch).not.toHaveBeenCalled()
    expect(screen.getByText(en.validation.sheetUrl)).toBeVisible()
  })

  it('shows loading then previews valid HTTPS CSV without writing', async () => {
    vi.stubGlobal('fetch', async () => new Response(csv))
    open()
    download()
    expect(screen.getByText(labels.loading)).toBeVisible()
    expect(await screen.findByText(rate.sourceNote)).toBeVisible()
    expect(raw()).toBeNull()
    expect(apply()).toBeEnabled()
  })

  it('ignores a late response after Clear', async () => {
    let finish!: (r: Response) => void
    vi.stubGlobal('fetch', () => new Promise<Response>(resolve => { finish = resolve }))
    open()
    download()
    fireEvent.click(button(common.clear))
    await act(async () => finish(new Response(csv)))
    expect(screen.queryByRole('table')).toBeNull()
    expect(apply()).toBeDisabled()
  })

  it.each([
    [() => new Response('login', { headers: { 'content-type': 'text/html' } }), labels.html],
    [() => new Response('<html>'), labels.html],
    [() => new Response('', { status: 403 }), t('en', 'manage.csvImport.http_error', { status: 403 })],
    [() => new Response(''), labels.empty_file],
    [() => new Response('', { headers: { 'content-length': String(MAX_CSV_BYTES + 1) } }), labels.too_large],
    [() => { throw new TypeError('offline') }, en.errors.sheetUnavailable],
  ] as const)('handles failed fetch %#', async (response, message) => {
    vi.stubGlobal('fetch', response)
    open()
    download()
    expect(await screen.findByText(message)).toBeVisible()
    expect(apply()).toBeDisabled()
    expect(raw()).toBeNull()
  })
})
