import { useState } from 'react'
import { Info, MapPin, Minus, Plus, RotateCcw, ShoppingBasket } from 'lucide-react'
import { getLocalizedText } from '../i18n'
import { useI18n } from '../i18n/useI18n'
import { calculateBasket, type BasketLine } from '../lib/basket'
import type { PricingComparisonRow } from '../lib/pricing'
import { loadBasket, saveBasket } from '../lib/storage'
import { CommodityIcon } from './CommodityIcon'

const step = 0.25
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800'
const adjust = `grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg text-emerald-900 hover:bg-emerald-50 disabled:cursor-default disabled:text-stone-400 ${focus}`

interface QuantityProps {
  name: string
  value: string
  onChange: (value: string) => void
}

function QuantityControl({ name, value, onChange }: QuantityProps) {
  const { t } = useI18n()
  const quantity = Number(value)

  // Keep the stepper accurate to a gram even after a manual decimal edit.
  function adjustBy(delta: number) {
    onChange(String(Number(Math.max(0, quantity + delta).toFixed(3))))
  }

  return (
    <div className="flex items-center rounded-xl border border-stone-300 bg-white">
      <button
        type="button" className={adjust} aria-label={t('basket.decrease', { name })}
        disabled={!quantity} onClick={() => adjustBy(-step)}
      >
        <Minus aria-hidden size={17} />
      </button>
      <input
        type="number" inputMode="decimal" min={0} step={0.001} value={value}
        aria-label={t('basket.weight', { name })}
        onFocus={event => event.target.select()}
        onChange={event => {
          const { value, valueAsNumber } = event.currentTarget
          onChange(Number.isFinite(valueAsNumber) && valueAsNumber >= 0 ? value : '')
        }}
        onBlur={() => onChange(String(quantity))}
        className={`h-11 w-14 rounded-md text-center font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none ${focus}`}
      />
      <span className="pl-1.5 text-xs text-stone-600">{t('common.units.kg')}</span>
      <button
        type="button" className={adjust} aria-label={t('basket.increase', { name })}
        onClick={() => adjustBy(step)}
      >
        <Plus aria-hidden size={17} />
      </button>
    </div>
  )
}

function LineAmounts({ item, money }: { item: BasketLine, money: (amount: number | null) => string }) {
  const { t, locale } = useI18n()
  return (
    <dl className="mt-2 grid grid-cols-2 gap-2 text-xs text-stone-600 [overflow-wrap:anywhere] sm:grid-cols-4">
      <div>
        <dt>{t('basket.retailTotal')}</dt>
        <dd className="font-semibold text-stone-900">{money(item.retailTotal)}</dd>
      </div>
      <div>
        <dt>{t('basket.wholesaleTotal')}</dt>
        <dd className="font-semibold text-stone-900">{money(item.wholesaleTotal)}</dd>
      </div>
      <div>
        <dt>{t('basket.difference')}</dt>
        <dd className="font-semibold text-stone-900">{money(item.savings)}</dd>
      </div>
      <div>
        <dt>{t('rates.markupLabel')}</dt>
        <dd className="font-semibold text-stone-900">
          {item.markupPct === null ? t('common.unavailable') :
            (item.markupPct / 100).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 2 })}
        </dd>
      </div>
    </dl>
  )
}

interface BasketProps {
  rows: readonly PricingComparisonRow[]
  marketName: string
}

export function BasketCalculator({ rows, marketName }: BasketProps) {
  const { locale, t } = useI18n()
  const [{ quantities, error }, setBasket] = useState(loadBasket)
  function updateBasket(next: Record<string, string>) {
    setBasket({ quantities: next, error: !saveBasket(next) })
  }
  const basket = calculateBasket(
    Object.entries(quantities).map(([commodityId, value]) => ({ commodityId, quantityKg: Number(value) })),
    rows,
  )
  const lines = new Map(basket.items.map(item => [item.commodityId, item]))
  const currency = new Intl.NumberFormat(locale + '-IN', { style: 'currency', currency: 'INR' })
  const money = (amount: number | null) => amount === null ? t('common.unavailable') : currency.format(amount)
  const hasMissing = basket.missingRetailIds.length > 0 || basket.missingWholesaleIds.length > 0
  const warnings = new Set<string>()
  for (const row of rows) {
    if (!lines.has(row.commodity.id)) continue
    if (row.retail && row.wholesale && row.retail.marketId !== row.wholesale.marketId) {
      warnings.add(t('rates.differentMarkets'))
    }
    if (row.hasDateMismatch && row.dateGapDays !== null) {
      warnings.add(t('rates.gap', { days: row.dateGapDays }))
    }
  }
  const totals = [
    [t('basket.retailTotal'), basket.itemCount > 0 && !basket.pricedRetailCount ? null : basket.totalRetail],
    [t('basket.wholesaleTotal'), basket.itemCount > 0 && !basket.pricedWholesaleCount ? null : basket.totalWholesale],
    [t('basket.savings'), basket.totalSavings],
  ] as const

  return (
    <section id="basket" aria-labelledby="basket-title" className="min-w-0 scroll-mt-5 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h2 id="basket-title" className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <ShoppingBasket aria-hidden className="shrink-0 text-emerald-800" />
          {t('basket.title')}
        </h2>
        <button
          type="button" onClick={() => updateBasket({})}
          className={`flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-emerald-800 hover:underline ${focus}`}
        >
          <RotateCcw aria-hidden size={15} />
          {t('basket.reset')}
        </button>
      </div>
      {error && <p role="status">{t('errors.storage')}</p>}
      <p className="mt-2 flex items-center gap-2 text-sm text-stone-600">
        <MapPin aria-hidden size={16} />
        {marketName}
      </p>

      <div aria-live="polite" className="mt-3">
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-950 sm:grid-cols-3 sm:p-4">
          {totals.map(([label, value]) => (
            <div key={label} className="flex min-w-0 flex-col justify-between gap-1 last:col-span-2 sm:last:col-span-1">
              <dt>{label}</dt>
              <dd className="text-lg font-bold tabular-nums [overflow-wrap:anywhere]">{money(value)}</dd>
            </div>
          ))}
        </dl>
        {!basket.itemCount ? (
          <p className="mt-3 text-sm text-stone-600">{t('basket.empty')}</p>
        ) : (
          <div className="mt-3 space-y-1 text-sm text-stone-700">
            {hasMissing && (
              <p className="font-medium text-amber-900">
                {t('basket.missing', { retail: basket.missingRetailIds.length, wholesale: basket.missingWholesaleIds.length })}
              </p>
            )}
            {basket.comparableCount < basket.itemCount && (
              <div className="flex items-start gap-2 rounded-lg bg-amber-50 p-2.5 text-amber-950">
                <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    {[...warnings, t('rates.comparableCount', { count: basket.comparableCount })].join(' · ')}
                  </p>
                  <p>{t('basket.comparisonNote')}</p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <ul className="mt-3 divide-y divide-stone-200">
        {rows.map(({ commodity }) => {
          const { id } = commodity
          const name = getLocalizedText(commodity.name, locale)
          const item = lines.get(id)
          return (
            <li key={id} className="py-2.5 last:pb-0">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold [overflow-wrap:anywhere] sm:text-base [&_svg]:size-8">
                  <CommodityIcon id={id} />
                  {name}
                </span>
                <QuantityControl
                  name={name} value={quantities[id] ?? '0'}
                  onChange={value => updateBasket({ ...quantities, [id]: value })}
                />
              </div>
              {item && <LineAmounts item={item} money={money} />}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
