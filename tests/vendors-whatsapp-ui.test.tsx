import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import marketSeed from '../data/markets.json'
import rateSeed from '../data/rates-seed.json'
import vendorSeed from '../data/vendors-seed.json'
import { RateBoard } from '../src/components/RateBoard'
import { SellerOrder } from '../src/components/VendorDirectory'
import { I18nProvider } from '../src/i18n/I18nContext'
import en from '../src/i18n/en.json'
import hi from '../src/i18n/hi.json'
import mr from '../src/i18n/mr.json'
import { t } from '../src/i18n'
import { MarketsSeedSchema, RatesSeedSchema, VendorsSeedSchema } from '../src/lib/schemas'
import * as whatsapp from '../src/lib/whatsapp'
import type { VendorProfile } from '../src/types'

const referenceDate = '2026-12-29'
const { markets } = MarketsSeedSchema.parse(marketSeed)
const { commodities, rates } = RatesSeedSchema.parse(rateSeed)
const { vendors } = VendorsSeedSchema.parse(vendorSeed)
const farmer = vendors.find(v => v.id === 'demo-farmer-1')!
const originalLang = document.documentElement.lang

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  window.localStorage.removeItem('bhavsetu:v1:locale')
  document.documentElement.lang = originalLang
})

function board(date = referenceDate) {
  render(<RateBoard referenceDate={date} />, { wrapper: I18nProvider })
  return within(screen.getByRole('region', { name: en.nav.vendors }))
}

function seller(overrides: Partial<VendorProfile> = {}) {
  const vendor = { ...farmer, ...overrides }
  const market = markets.find(m => m.id === vendor.marketId)!
  const view = render(
    <SellerOrder vendor={vendor} market={market} commodities={commodities} rates={rates} referenceDate={referenceDate} />,
    { wrapper: I18nProvider },
  )
  return within(view.container)
}

function edit(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } })
}

function expectDisabled() {
  expect(screen.queryByRole('link', { name: en.whatsapp.open })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: en.whatsapp.open })).toBeDisabled()
  expect(screen.getByRole('button', { name: en.whatsapp.copy })).toBeDisabled()
  expect(document.querySelector('pre')).toBeNull()
}

function checkedSlip(phone: string, label = en.whatsapp.open) {
  const link = screen.getByRole('link', { name: label })
  const text = document.querySelector('pre')!.textContent!
  const href = link.getAttribute('href')!
  expect(link).toHaveAttribute('target', '_blank')
  expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  expect(href).not.toContain(phone)
  expect(href).toBe(`https://wa.me/?text=${encodeURIComponent(text)}`)
  expect(decodeURIComponent(href.split('?text=')[1])).toBe(text)
  expect(text).not.toMatch(/NaN|Infinity|undefined|\{\{/)
  return text
}

describe('demo seller directory', () => {
  it('shows just the three sample numbers with roles, markets, stock and fulfillment modes', () => {
    const directory = board()
    const list = directory.getByRole('list')
    expect(list.textContent?.match(/\d{12}/g)).toEqual(['919000000001', '919000000002', '919000000003'])
    expect(directory.getByText(en.vendors.demoNotice)).toBeVisible()
    expect(directory.getAllByText(en.vendors.contact)).toHaveLength(3)
    for (const vendor of vendors) {
      const card = within(within(list).getByText(vendor.displayName.en).closest('button')!)
      const offer = vendor.offerings[0]
      const market = markets.find(m => m.id === vendor.marketId)!
      expect(card.getByText(market.name.en)).toBeVisible()
      expect(card.getByText(en.vendors[vendor.role])).toBeVisible()
      expect(card.getByText(vendor.whatsappNumber)).toBeVisible()
      expect(card.getByText(en.vendors.availability[offer.availabilityStatus])).toBeVisible()
      expect(card.getByText(`${offer.availableQty} kg`)).toBeVisible()
      expect(card.getByText(en.vendors.delivery[vendor.deliveryModes[0]])).toBeVisible()
      expect(card.getByText('Minimum order: 1 kg')).toBeVisible()
      expect(card.getByText(/Updated on/)).toHaveAttribute('datetime', vendor.updatedAt)
    }
  })

  it('blocks sold-out sellers and disables ordering in a sold-out market', () => {
    const directory = board()
    const tomato = directory.getByRole('button', { name: /Demo Tomato Stall/ })
    expect(tomato).toBeDisabled()
    fireEvent.click(tomato)
    expect(directory.getByRole('button', { name: /Demo Onion Farm/ })).toHaveAttribute('aria-pressed', 'true')
    edit(screen.getByRole('combobox'), 'vazirabad')
    expect(directory.getByRole('spinbutton')).toBeDisabled()
    expect(directory.getByRole('radio')).toBeDisabled()
    expect(directory.getByRole('button', { name: 'Increase Tomato quantity' })).toBeDisabled()
    expectDisabled()
  })

  it('also disables zero stock independently of the status label', () => {
    const order = seller({ offerings: [{ ...farmer.offerings[0], availableQty: 0 }] })
    expect(order.getByRole('spinbutton')).toBeDisabled()
    expect(order.getByRole('button', { name: 'Increase Onion quantity' })).toBeDisabled()
    expectDisabled()
  })

  it('matches aliases, market and empty results using the board filters', () => {
    const directory = board()
    edit(screen.getByRole('searchbox'), 'batata')
    expect(directory.getAllByRole('listitem')).toHaveLength(1)
    expect(directory.getByRole('button', { name: /Demo Potato Stall/ })).toBeVisible()
    edit(screen.getByRole('combobox'), 'apmc-hadgaon-tamsa')
    expect(directory.getByText(en.vendors.noResults)).toBeVisible()
    expect(directory.queryByRole('spinbutton')).toBeNull()
    edit(screen.getByRole('searchbox'), '')
    expect(directory.getByRole('button', { name: /Demo Onion Farm/ })).toBeVisible()
  })
})

describe('localized order preview', () => {
  it('blocks empty, nonpositive, below-minimum and over-stock drafts, then accepts exact stock', () => {
    const directory = board()
    const input = directory.getByRole('spinbutton')
    expect(directory.getByText(en.whatsapp.empty)).toBeVisible()
    expectDisabled()
    for (const [value, feedback] of [
      ['0', en.validation.quantity], ['-1', en.validation.quantity],
      ['0.5', 'Minimum order: 1 kg'], ['40.5', 'Only 40 kg available. Reduce the quantity to continue.'],
    ]) {
      edit(input, value)
      expect(input).toHaveAttribute('aria-invalid', 'true')
      expect(directory.getByRole('region', { name: en.whatsapp.preview })).toHaveTextContent(feedback)
      expectDisabled()
    }
    edit(input, '40')
    expect(checkedSlip(farmer.whatsappNumber)).toContain('Onion — 40 kg')
    edit(input, '')
    expectDisabled()
  })

  it('resets the order on a seller change and uses only the seller’s market reference', () => {
    const directory = board()
    const plus = directory.getByRole('button', { name: 'Increase Onion quantity' })
    fireEvent.click(plus)
    fireEvent.click(plus)
    expect(directory.getByRole('spinbutton')).toHaveValue(1.25)
    expect(checkedSlip(farmer.whatsappNumber)).toContain('Onion — 1.25 kg ≈ ₹38.93')
    fireEvent.click(directory.getByRole('button', { name: /Demo Potato Stall/ }))
    expect(directory.getByRole('group', { name: 'Demo Potato Stall' })).toHaveFocus()
    expect(directory.getByRole('radio', { name: en.vendors.delivery.local_delivery })).toBeChecked()
    expect(directory.queryByRole('radio', { name: en.vendors.delivery.pickup })).toBeNull()
    expect(directory.getByRole('spinbutton')).toHaveValue(null)
    expectDisabled()
    edit(directory.getByRole('spinbutton'), '3')
    const message = checkedSlip('919000000002')
    expect(message).toContain('Potato — 3 kg ≈ ₹75.00')
    expect(message).toContain('Itwara Vegetable Market')
    expect(message).not.toContain('Onion')
    edit(directory.getByRole('spinbutton'), '4')
    expectDisabled()
  })

  it('includes the chosen fulfillment mode in the encoded message', () => {
    const order = seller({ deliveryModes: ['pickup', 'local_delivery'] })
    edit(order.getByRole('spinbutton'), '2')
    expect(checkedSlip(farmer.whatsappNumber)).toContain(en.vendors.delivery.pickup)
    fireEvent.click(order.getByRole('radio', { name: en.vendors.delivery.local_delivery }))
    const slip = checkedSlip(farmer.whatsappNumber)
    expect(slip).toContain(en.vendors.delivery.local_delivery)
    expect(slip).not.toContain(en.vendors.delivery.pickup)
  })

  it('omits estimates before the first reference date', () => {
    const directory = board('2026-12-21')
    edit(directory.getByRole('spinbutton'), '1')
    expect(checkedSlip(farmer.whatsappNumber)).not.toContain('₹')
  })

  it('blocks unapproved demo contacts even with valid quantities', () => {
    const order = seller({ isDemoContact: false })
    edit(order.getByRole('spinbutton'), '2')
    expect(order.getByText(en.whatsapp.blocked)).toBeVisible()
    expectDisabled()
  })

  it('keeps copy available when the URL helper declines a valid slip', () => {
    vi.spyOn(whatsapp, 'buildWhatsAppUrl').mockReturnValue(null)
    const order = seller()
    edit(order.getByRole('spinbutton'), '2')
    expect(order.queryByRole('link')).toBeNull()
    expect(order.getByRole('button', { name: en.whatsapp.open })).toBeDisabled()
    expect(order.getByText(en.errors.whatsapp)).toBeVisible()
    expect(order.getByRole('button', { name: en.whatsapp.copy })).toBeEnabled()
  })

  it('switches names, badges, controls, preview and encoded Devanagari text together', () => {
    const directory = board()
    edit(directory.getByRole('spinbutton'), '1.5')
    for (const [locale, dict, onion] of [['en', en, 'Onion'], ['hi', hi, 'प्याज'], ['mr', mr, 'कांदा']] as const) {
      fireEvent.click(screen.getByRole('button', { name: dict.common.languages[locale] }))
      expect(directory.getByRole('heading', { name: farmer.displayName[locale] })).toBeVisible()
      expect(directory.getByRole('spinbutton', { name: t(locale, 'vendors.quantity', { name: onion, unit: dict.common.units.kg }) })).toHaveValue(1.5)
      expect(directory.getByText(dict.whatsapp.previewOnly)).toBeVisible()
      expect(directory.getByRole('button', { name: dict.whatsapp.copy })).toBeEnabled()
      for (const status of Object.values(dict.vendors.availability)) expect(directory.getByText(status)).toBeVisible()
      const slip = checkedSlip(farmer.whatsappNumber, dict.whatsapp.open)
      const market = markets.find(m => m.id === farmer.marketId)!
      expect(slip).toContain(t(locale, 'whatsapp.demoHeader', { market: market.name[locale] }))
      expect(slip).toContain(farmer.displayName[locale])
      expect(slip).toContain(`${onion} — 1.5 ${dict.common.units.kg} ≈ ₹46.71`)
      expect(slip).toContain(dict.whatsapp.confirm)
    }
  })
})

describe('copy order slip', () => {
  it('copies the current preview and resets feedback on edits', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const order = seller()
    edit(order.getByRole('spinbutton'), '2')
    const message = checkedSlip(farmer.whatsappNumber)
    fireEvent.click(order.getByRole('button', { name: en.whatsapp.copy }))
    expect(await order.findByText(en.whatsapp.copied)).toBeVisible()
    expect(writeText).toHaveBeenCalledExactlyOnceWith(message)
    edit(order.getByRole('spinbutton'), '3')
    expect(order.queryByText(en.whatsapp.copied)).toBeNull()
  })

  it('handles a rejected clipboard write and leaves the preview selectable', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) } })
    const order = seller()
    edit(order.getByRole('spinbutton'), '1')
    fireEvent.click(order.getByRole('button', { name: en.whatsapp.copy }))
    expect(await order.findByText(en.whatsapp.copyError)).toBeVisible()
    expect(order.getByRole('button', { name: en.whatsapp.copy })).toBeEnabled()
    expect(checkedSlip(farmer.whatsappNumber)).toContain('Onion — 1 kg')
  })

  it('ignores a late clipboard confirmation for a previous quantity', async () => {
    let finish!: () => void
    const pending = new Promise<void>(resolve => { finish = resolve })
    vi.stubGlobal('navigator', { clipboard: { writeText: () => pending } })
    const order = seller()
    edit(order.getByRole('spinbutton'), '2')
    fireEvent.click(order.getByRole('button', { name: en.whatsapp.copy }))
    edit(order.getByRole('spinbutton'), '3')
    await act(async () => { finish() })
    expect(order.queryByText(en.whatsapp.copied)).toBeNull()
    expect(checkedSlip(farmer.whatsappNumber)).toContain('Onion — 3 kg')
  })
})
