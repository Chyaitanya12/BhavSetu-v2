import { useId, useRef, useState } from 'react'
import { Bike, Check, MapPin, Minus, Package, Plus, SlidersHorizontal, Store, TriangleAlert } from 'lucide-react'
import vendorSeed from '../../data/vendors-seed.json'
import { getLocalizedText } from '../i18n'
import { useI18n } from '../i18n/useI18n'
import { selectLatestRate } from '../lib/pricing'
import { VendorsSeedSchema } from '../lib/schemas'
import { isApprovedDemoVendorContact } from '../lib/whatsapp'
import type { Commodity, Market, Offering, OrderDraft, RateEntry, VendorProfile } from '../types'
import { CommodityIcon } from './CommodityIcon'
import { OrderSlipPreview } from './OrderSlipPreview'

const profiles = VendorsSeedSchema.safeParse(vendorSeed)
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800'
const stockColor = {
  available: 'bg-emerald-100 text-emerald-900',
  low: 'bg-amber-100 text-amber-950',
  out_of_stock: 'bg-rose-100 text-rose-900',
}

function inStock(offer: Offering) {
  return offer.availabilityStatus !== 'out_of_stock' && offer.availableQty > 0
}

interface DirectoryProps {
  vendors?: readonly VendorProfile[]
  markets: ReadonlyMap<string, Market>
  marketId?: string
  commodities: readonly Commodity[]
  rates: readonly RateEntry[]
  referenceDate: string
}

interface SellerProps {
  vendor: VendorProfile
  market: Market
  commodities: readonly Commodity[]
}

function SellerOption({ vendor, market, commodities, selected, onSelect }: SellerProps & {
  selected: boolean
  onSelect: () => void
}) {
  const { t, locale } = useI18n()
  const approved = isApprovedDemoVendorContact(vendor)
  const updated = new Date(vendor.updatedAt).toLocaleDateString(locale + '-IN', {
    timeZone: 'Asia/Kolkata', dateStyle: 'medium',
  })
  return (
    <button
      type="button" disabled={!approved || !vendor.offerings.some(inStock)}
      aria-pressed={selected} onClick={onSelect}
      className={`w-full cursor-pointer rounded-2xl border border-stone-300 bg-white p-4 text-left text-sm shadow-xs enabled:hover:border-emerald-800 disabled:cursor-default aria-pressed:border-emerald-800 aria-pressed:bg-emerald-50/60 aria-pressed:ring-1 aria-pressed:ring-emerald-800 ${focus}`}
    >
      <span className="flex items-center gap-2">
        <span className="flex flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-base font-bold">{getLocalizedText(vendor.displayName, locale)}</span>
          <span className="rounded-md bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700">{t(`vendors.${vendor.role}`)}</span>
        </span>
        <span aria-hidden className={`grid size-5 shrink-0 place-items-center rounded-full border ${selected ? 'border-emerald-800 bg-emerald-800 text-white' : 'border-stone-400'}`}>
          {selected && <Check size={14} strokeWidth={3} />}
        </span>
      </span>
      <span className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-stone-600">
        <span className="flex items-center gap-1">
          <MapPin aria-hidden size={15} />
          {getLocalizedText(market.name, locale)}
        </span>
        {vendor.deliveryModes.map(mode => (
          <span key={mode} className="flex items-center gap-1">
            {mode === 'pickup' ? <Package aria-hidden size={15} /> : <Bike aria-hidden size={16} />}
            {t(`vendors.delivery.${mode}`)}
          </span>
        ))}
      </span>
      {vendor.offerings.map(offer => {
        const product = commodities.find(c => c.id === offer.commodityId)
        const stock = inStock(offer) ? offer.availabilityStatus : 'out_of_stock'
        const unit = t(`common.units.${offer.unit}`)
        return (
          <span key={offer.commodityId} className="my-3 flex items-center gap-3 border-y border-stone-200 py-3">
            <CommodityIcon id={offer.commodityId} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center justify-between gap-1">
                <span className="font-bold">{product && getLocalizedText(product.name, locale)}</span>
                <span className={`flex flex-wrap items-center gap-x-2 rounded-lg px-2 py-1 text-xs font-semibold ${stockColor[stock]}`}>
                  <span>{t(`vendors.availability.${stock}`)}</span>
                  <span>{offer.availableQty} {unit}</span>
                </span>
              </span>
              <span className="mt-1 flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-stone-700">
                <span>{t('vendors.askingPrice')} <strong>{t('rates.perKg', { price: offer.askingPrice })}</strong></span>
                <span>{t('vendors.minimum', { quantity: offer.minQty, unit })}</span>
              </span>
            </span>
          </span>
        )
      })}
      <span className="flex flex-wrap items-center justify-between gap-2 text-xs">
        {approved ? (
          <span className="flex flex-wrap gap-x-2 rounded-md bg-violet-100 px-2 py-1 font-semibold text-violet-950">
            <span>{t('vendors.contact')}</span>
            <span className="tabular-nums">{vendor.whatsappNumber}</span>
          </span>
        ) : t('whatsapp.blocked')}
        <time dateTime={vendor.updatedAt} className="text-stone-600">{t('common.updatedAt', { date: updated })}</time>
      </span>
    </button>
  )
}

interface QuantityProps {
  name: string
  offer: Offering
  quote: RateEntry | null
  value: string
  onChange: (value: string) => void
}

function OrderQuantity({ name, offer, quote, value, onChange }: QuantityProps) {
  const { t, locale } = useI18n()
  const { minQty, availableQty } = offer
  const unit = t(`common.units.${offer.unit}`)
  const inputId = useId()
  const quantity = Number(value)
  const unavailable = !inStock(offer)
  const adjust = `grid size-11 cursor-pointer place-items-center rounded-lg text-emerald-900 enabled:hover:bg-emerald-50 disabled:cursor-default disabled:text-stone-400 ${focus}`
  function step(delta: number) {
    if (delta < 0 && quantity <= minQty) return onChange('')
    const next = Math.max(minQty, Math.min(availableQty, quantity + delta))
    onChange(String(Number(next.toFixed(3))))
  }

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
        <label htmlFor={inputId}>{t('vendors.quantity', { name, unit })}</label>
        <div className="flex items-center rounded-xl border border-stone-300">
          <button type="button" className={adjust} aria-label={t('basket.decrease', { name })}
            disabled={unavailable || value === ''} onClick={() => step(-0.25)}>
            <Minus aria-hidden size={17} />
          </button>
          <input
            id={inputId} type="number" inputMode="decimal" min={minQty} max={availableQty} step="any"
            disabled={unavailable} value={value} onChange={event => onChange(event.target.value)}
            aria-invalid={value !== '' && (quantity < minQty || quantity > availableQty)}
            className={`h-11 w-20 rounded-lg text-center text-base tabular-nums [appearance:textfield] invalid:bg-rose-50 disabled:bg-stone-100 [&::-webkit-inner-spin-button]:appearance-none ${focus}`}
          />
          <button type="button" className={adjust} aria-label={t('basket.increase', { name })}
            disabled={unavailable || quantity >= availableQty} onClick={() => step(0.25)}>
            <Plus aria-hidden size={17} />
          </button>
        </div>
      </div>
      <p className="mt-2 text-xs text-stone-600">
        {unavailable ? t('vendors.availability.out_of_stock') : t('vendors.minimum', { quantity: minQty, unit })}
      </p>
      {quote && (
        <p className="mt-1 text-xs leading-relaxed text-stone-600">
          {[t('badges.reference'), t(`rates.${quote.priceType}`), t('rates.perKg', { price: quote.modalPrice })].join(' · ')}
          <time className="ml-2" dateTime={quote.observedDate}>
            {new Date(quote.observedDate).toLocaleDateString(locale + '-IN', { dateStyle: 'medium', timeZone: 'UTC' })}
          </time>
        </p>
      )}
    </div>
  )
}

export function SellerOrder({ vendor, market, commodities, rates, referenceDate }: SellerProps & Pick<DirectoryProps, 'rates' | 'referenceDate'>) {
  const { t, locale } = useI18n()
  const group = useId()
  const [mode, setMode] = useState(vendor.deliveryModes[0])
  const [quantities, setQuantities] = useState<Record<string, string>>({})
  const items = vendor.offerings.flatMap(offer => {
    const { commodityId, unit } = offer
    const value = quantities[commodityId]
    return inStock(offer) && value ? [{ commodityId, unit, quantity: Number(value) }] : []
  })
  const draft: OrderDraft = { vendorId: vendor.id, marketId: market.id, locale, items }
  // Never substitute a rate from a different market or after the board date.
  const offers = vendor.offerings.map(offer => ({
    offer,
    commodity: commodities.find(c => c.id === offer.commodityId),
    quote: selectLatestRate(rates, offer.commodityId, 'retail', market.id, referenceDate)
      ?? selectLatestRate(rates, offer.commodityId, 'wholesale', market.id, referenceDate),
  }))
  const prices = Object.fromEntries(offers.map(({ offer, quote }) => [offer.commodityId, quote?.modalPrice]))

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
      <h3 id="order-seller" className="text-lg font-bold">{getLocalizedText(vendor.displayName, locale)}</h3>
      <fieldset className="mt-3">
        <legend className="mb-2 text-sm font-semibold">{t('vendors.fulfillment')}</legend>
        <div className="flex flex-wrap gap-2">
          {vendor.deliveryModes.map(option => (
            <label key={option} className="relative">
              <input
                type="radio" name={group} value={option} checked={mode === option}
                disabled={!vendor.offerings.some(inStock)} onChange={() => setMode(option)}
                className="peer absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
              />
              <span className="flex min-h-11 min-w-11 items-center gap-2 rounded-xl border border-stone-300 px-3 text-sm font-semibold peer-checked:border-emerald-800 peer-checked:bg-emerald-50 peer-checked:text-emerald-900 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-emerald-800 peer-disabled:border-stone-200 peer-disabled:bg-stone-100 peer-disabled:text-stone-600">
                {option === 'pickup' ? <Package aria-hidden size={17} /> : <Bike aria-hidden size={18} />}
                {t(`vendors.delivery.${option}`)}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {offers.map(({ offer, commodity, quote }) => commodity && (
        <OrderQuantity key={commodity.id} name={getLocalizedText(commodity.name, locale)}
          offer={offer} quote={quote} value={quantities[commodity.id] ?? ''}
          onChange={value => setQuantities(current => ({ ...current, [commodity.id]: value }))}
        />
      ))}
      <OrderSlipPreview
        draft={draft} vendor={vendor} market={market} commodities={commodities}
        mode={mode} referencePrices={prices}
      />
    </div>
  )
}

export function VendorDirectory({ vendors = profiles.data?.vendors ?? [], markets, marketId, commodities, rates, referenceDate }: DirectoryProps) {
  const { t } = useI18n()
  const [selectedId, setSelectedId] = useState('')
  const editor = useRef<HTMLDivElement>(null)
  const sellers = vendors.flatMap(vendor => {
    const market = markets.get(vendor.marketId)
    if (!market || (marketId && market.id !== marketId)) return []
    const offerings = vendor.offerings.filter(o => commodities.some(c => c.id === o.commodityId))
    return offerings.length ? [{ vendor: { ...vendor, offerings }, market, commodities }] : []
  })
  const selected = sellers.find(s => s.vendor.id === selectedId)
    ?? sellers.find(s => s.vendor.offerings.some(inStock)) ?? sellers[0]

  function chooseSeller(id: string) {
    setSelectedId(id)
    editor.current?.focus({ preventScroll: true })
    editor.current?.scrollIntoView?.({ block: 'nearest' })
  }

  return (
    <section id="vendors" aria-labelledby="vendors-title" className="mt-8 scroll-mt-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2 id="vendors-title" className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Store aria-hidden className="shrink-0 text-emerald-800" />
          {t('nav.vendors')}
        </h2>
        <a href="#rate-filters" className={`flex min-h-11 items-center gap-2 rounded text-sm font-semibold text-emerald-800 hover:underline ${focus}`}>
          <SlidersHorizontal aria-hidden size={16} />
          {t('vendors.filters')}
        </a>
      </div>
      <p className="mt-2 mb-4 flex items-start gap-2 text-sm text-amber-950">
        <TriangleAlert aria-hidden size={17} className="mt-0.5 shrink-0 text-amber-800" />
        {t('vendors.demoNotice')}
      </p>
      {selected ? (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <ul className="grid min-w-0 gap-3">
            {sellers.map(seller => (
              <li key={seller.vendor.id}>
                <SellerOption {...seller} selected={selected === seller} onSelect={() => chooseSeller(seller.vendor.id)} />
              </li>
            ))}
          </ul>
          <div ref={editor} tabIndex={-1} role="group" aria-labelledby="order-seller"
            className={`min-w-0 scroll-my-4 rounded-2xl ${focus}`}>
            <SellerOrder key={selected.vendor.id} {...selected} rates={rates} referenceDate={referenceDate} />
          </div>
        </div>
      ) : (
        <p className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
          {profiles.success ? t('vendors.noResults') : t('whatsapp.blocked')}
        </p>
      )}
    </section>
  )
}
