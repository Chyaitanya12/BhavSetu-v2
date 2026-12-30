import { useEffect, useRef, useState } from 'react'
import { ChartLine, Info, Search, SearchX, ShoppingBasket, Sprout, Store, X } from 'lucide-react'
import { commodities, markets, pricingInput, rateKey, seedRates } from '../lib/managedData'
import type { StoredRate } from '../lib/storage'
import type { VendorProfile } from '../types'
import { getLocalizedText } from '../i18n'
import { useI18n } from '../i18n/useI18n'
import { aggregatePricingKpis, buildComparisonRows, filterCommoditiesByQuery, nandedDate } from '../lib/pricing'
import { BasketCalculator } from './BasketCalculator'
import { KpiSummary } from './KpiSummary'
import { LanguageToggle } from './LanguageToggle'
import { MarketDetails, MarketSelector } from './MarketSelector'
import { PriceTrendChart } from './PriceTrendChart'
import { RateComparisonCard } from './RateComparisonCard'
import { VendorDirectory } from './VendorDirectory'

const marketsById = new Map(markets.map(market => [market.id, market]))

function BoardHeader() {
  const { t } = useI18n()
  return (
    <header className="relative isolate overflow-hidden bg-[#104a3c] text-white">
      <svg aria-hidden viewBox="0 0 640 180" className="absolute bottom-0 left-[35%] -z-10 hidden h-full mask-x-from-60% text-emerald-200/30 lg:block">
        <circle cx="345" cy="65" r="32" fill="#f7d883" opacity=".84" />
        <path d="M0 104Q120 38 245 95Q320 70 410 84T640 58V180H0Z" fill="#216351" />
        <path d="M0 93Q170 60 312 116Q460 50 640 100V180H0Z" fill="#185745" />
        <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <path d="M0 93Q170 60 312 116M70 135Q228 60 478 152M160 140Q280 69 515 170M250 143Q323 79 561 174M320 145Q361 85 620 169" />
          <path d="M312 116Q460 50 640 100M340 115Q493 62 640 110M390 111Q500 74 640 120M445 109Q514 90 640 130" />
          <path d="M254 40q8-2 13 6 4-9 13-10M211 55q6-1 10 5 2-6 9-7M400 30q6-1 10 5 2-6 9-7" />
        </g>
      </svg>
      <div className="mx-auto grid max-w-7xl grid-cols-[1fr_auto] items-center gap-x-2 gap-y-2 px-4 pt-6 pb-16 sm:px-6 sm:pt-8 sm:pb-20 lg:px-8">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:gap-3 sm:text-4xl">
          <Sprout aria-hidden className="size-8 shrink-0 text-lime-300 sm:size-10" strokeWidth={2.4} />
          {t('app.title')}
        </h1>
        <div className="w-40 text-sm sm:row-span-2 sm:w-56 sm:text-base">
          <LanguageToggle />
        </div>
        <p className="col-span-2 text-sm leading-relaxed text-emerald-50 sm:col-span-1 sm:text-lg">
          {t('app.subtitle')}
        </p>
      </div>
    </header>
  )
}

function VegetableSearch({ query, onChange }: { query: string, onChange: (value: string) => void }) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="relative">
      <Search aria-hidden className="pointer-events-none absolute top-3.5 left-3.5 size-5 text-stone-500" />
      <input
        ref={input}
        type="search"
        aria-label={t('rates.search')}
        placeholder={t('rates.search')}
        value={query}
        onChange={event => onChange(event.target.value)}
        className="h-12 w-full rounded-xl border border-stone-300 bg-white px-11 text-stone-900 shadow-xs placeholder-shown:pr-3 placeholder:text-stone-500 focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {query && (
        <button
          type="button"
          aria-label={t('common.clear')}
          onClick={() => {
            onChange('')
            input.current?.focus()
          }}
          className="absolute top-0.5 right-0.5 grid size-11 cursor-pointer place-items-center rounded-lg text-stone-600 hover:bg-stone-100 focus-visible:ring-2 focus-visible:ring-emerald-700"
        >
          <X aria-hidden size={18} />
        </button>
      )}
    </div>
  )
}

interface BoardProps {
  referenceDate?: string
  rates?: readonly StoredRate[]
  vendors?: readonly VendorProfile[]
}

export function RateBoard({ referenceDate: fixedDate, rates = seedRates, vendors }: BoardProps) {
  const [today, setToday] = useState(() => nandedDate(Date.now()))
  const referenceDate = fixedDate ?? today
  useEffect(() => {
    if (fixedDate !== undefined) return
    let timer: ReturnType<typeof setTimeout>
    function refresh() {
      const now = Date.now()
      const date = nandedDate(now)
      setToday(date)
      const nextMidnight = Date.parse(date + 'T00:00:00+05:30') + 86_400_000
      timer = setTimeout(refresh, nextMidnight - now)
    }
    refresh()
    return () => clearTimeout(timer)
  }, [fixedDate])

  const { t, locale } = useI18n()
  const [marketId, setMarketId] = useState('')
  const marketSelect = useRef<HTMLSelectElement>(null)
  const [query, setQuery] = useState('')
  const selected = marketsById.get(marketId)
  const originals = new Map(rates.map(r => [rateKey(r), r]))
  const marketRows = buildComparisonRows(commodities, rates.map(pricingInput), referenceDate, selected?.id)
  const matches = filterCommoditiesByQuery(commodities, query)
  const rows = marketRows.filter(row => matches.includes(row.commodity) && (row.retail || row.wholesale))
  const kpis = aggregatePricingKpis(rows)

  return (
    <div className="min-h-dvh bg-[#f6f8f5] text-stone-900">
      <BoardHeader />
      <main className="relative mx-auto -mt-10 max-w-7xl px-4 pb-12 sm:-mt-12 sm:px-6 lg:px-8">
        <KpiSummary kpis={kpis} />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
          <p className="flex items-start gap-2 leading-5 text-stone-600">
            <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-800" />
            {t('app.demoNotice')}
          </p>
          <div className="flex flex-wrap gap-x-5 font-semibold text-emerald-800">
            <a href="#basket" className="flex min-h-11 items-center gap-2 rounded hover:underline focus-visible:outline-2 focus-visible:outline-offset-2">
              <ShoppingBasket aria-hidden size={17} />
              {t('nav.basket')}
            </a>
            <a href="#trends" className="flex min-h-11 items-center gap-2 rounded hover:underline focus-visible:outline-2 focus-visible:outline-offset-2">
              <ChartLine aria-hidden size={17} />
              {t('nav.trends')}
            </a>
            <a href="#vendors" className="flex min-h-11 items-center gap-2 rounded hover:underline focus-visible:outline-2 focus-visible:outline-offset-2">
              <Store aria-hidden size={17} />
              {t('nav.vendors')}
            </a>
          </div>
        </div>

        <div id="rate-filters" className="mt-3 grid scroll-mt-5 gap-3 sm:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:grid-cols-[1fr_22rem_18rem] lg:items-center">
          <h2 className="flex items-center gap-3 text-2xl font-bold tracking-tight sm:col-span-2 lg:col-span-1">
            {t('rates.title')}
            <span aria-live="polite" className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-sm font-semibold text-emerald-900">
              <span aria-hidden>{rows.length}</span>
              <span className="sr-only">{t('rates.vegetableCount', { count: rows.length })}</span>
            </span>
          </h2>
          <VegetableSearch query={query} onChange={setQuery} />
          <MarketSelector ref={marketSelect} markets={markets} selected={selected} onChange={setMarketId} />
        </div>
        {selected && <MarketDetails market={selected} />}

        {rows.length ? (
          <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2 min-[1120px]:grid-cols-3">
            {rows.map(row => (
              <RateComparisonCard originals={originals} key={row.commodity.id} row={row} markets={marketsById} referenceDate={referenceDate} />
            ))}
          </div>
        ) : (
          <div role="status" className="mt-5 rounded-2xl border border-stone-200 bg-white px-5 py-12 text-center">
            <SearchX aria-hidden className="mx-auto mb-3 size-8 text-emerald-800" />
            <p className="text-lg font-semibold">
              {!matches.length ? t('rates.noResults') : selected
                ? t('market.noRates', { market: getLocalizedText(selected.name, locale) })
                : t('rates.empty')}
            </p>
            {selected && matches.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMarketId('')
                  marketSelect.current?.focus()
                }}
                className="mt-4 min-h-11 cursor-pointer rounded-xl bg-emerald-800 px-4 font-medium text-white hover:bg-emerald-900 focus-visible:ring-2 focus-visible:ring-emerald-800 focus-visible:ring-offset-2"
              >
                {t('market.all')}
              </button>
            )}
          </div>
        )}
        <div className="mt-8 grid items-start gap-5 lg:grid-cols-2">
          <BasketCalculator rows={marketRows} marketName={selected ? getLocalizedText(selected.name, locale) : t('market.all')} />
          <PriceTrendChart commodities={commodities} markets={marketsById} marketId={selected?.id} referenceDate={referenceDate} />
        </div>
        <VendorDirectory markets={marketsById} marketId={selected?.id} commodities={matches} vendors={vendors} rates={rates.filter(r => r.source !== 'manual')} referenceDate={referenceDate} />
      </main>
    </div>
  )
}
