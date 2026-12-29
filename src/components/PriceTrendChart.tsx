import { lazy, Suspense, useId, useState } from 'react'
import { ChartLine, ChevronDown, FlaskConical, MapPin, Table2 } from 'lucide-react'
import { ResponsiveContainer } from 'recharts'
import trendSeed from '../../data/trends-demo.json'
import { getLocalizedText } from '../i18n'
import { useI18n } from '../i18n/useI18n'
import { TrendsDemoSchema } from '../lib/schemas'
import { selectTrendSeries, type TrendRange } from '../lib/trends'
import type { Commodity, Market } from '../types'
import type { ChartPoint } from './TrendPlot'

const TrendPlot = lazy(() => import('./TrendPlot'))
const dataset = TrendsDemoSchema.parse(trendSeed)
const ranges = [7, 30] as const
type WindowData = ReturnType<typeof selectTrendSeries>

// A category for every calendar day keeps a missing observation from joining its neighbours.
function calendarDays({ points, range, referenceDate }: WindowData): ChartPoint[] {
  if (!referenceDate || !points.length) return []
  const byDate = new Map(points.map(point => [point.observedDate, point]))
  const end = Date.parse(referenceDate + 'T00:00:00Z')
  return Array.from({ length: range }, (_, index) => {
    const observedDate = new Date(end - (range - index - 1) * 86_400_000).toISOString().slice(0, 10)
    return byDate.get(observedDate) ?? { observedDate }
  })
}

type Stats = WindowData['summary']

function TrendSummary({ retail, wholesale }: { retail: Stats, wholesale: Stats }) {
  const { t, locale } = useI18n()
  const rows = [
    ['minPrice', t('trends.min')], ['maxPrice', t('trends.max')],
    ['startPrice', t('trends.start')], ['endPrice', t('trends.end')],
    ['changeAbsolute', t('trends.change')], ['changePct', t('trends.changePct')],
  ] as const

  function format(stats: Stats, key: keyof Stats) {
    const value = stats[key]
    if (value === null) return t('common.unavailable')
    if (key === 'changePct') {
      return (value / 100).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 2, signDisplay: 'exceptZero' })
    }
    return value.toLocaleString(locale + '-IN', {
      style: 'currency', currency: dataset.currency, signDisplay: key === 'changeAbsolute' ? 'exceptZero' : 'auto',
    })
  }

  return (
    <table aria-label={t('trends.perKg')} className="mt-3 w-full table-fixed text-right text-sm tabular-nums">
      <thead>
        <tr className="border-b border-stone-200">
          <th scope="col" className="py-2 text-left text-stone-600">{t('trends.perKg')}</th>
          <th scope="col" className="text-emerald-800">{t('rates.retail')}</th>
          <th scope="col" className="text-blue-800">{t('rates.wholesale')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([key, label]) => (
          <tr key={key} className="even:bg-stone-50">
            <th scope="row" className="py-1.5 text-left font-medium text-stone-600">{label}</th>
            <td>{format(retail, key)}</td>
            <td>{format(wholesale, key)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function DailyRates({ points }: { points: ChartPoint[] }) {
  const { locale, t } = useI18n()
  const date = new Intl.DateTimeFormat(locale + '-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const price = new Intl.NumberFormat(locale + '-IN', { style: 'currency', currency: dataset.currency })
  return (
    <details className="group mt-3 border-t border-stone-200">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg text-sm font-semibold text-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800">
        <Table2 aria-hidden size={17} />
        {t('trends.table')}
        <ChevronDown aria-hidden size={18} className="ml-auto group-open:rotate-180" />
      </summary>
      <table aria-label={t('trends.table')} className="w-full table-fixed text-right text-sm tabular-nums">
        <thead>
          <tr className="border-b border-stone-200">
            <th scope="col" className="py-2 text-left">{t('trends.date')}</th>
            <th scope="col">{t('rates.retail')}</th>
            <th scope="col">{t('rates.wholesale')}</th>
          </tr>
        </thead>
        <tbody>
          {points.map(point => (
            <tr key={point.observedDate} className="even:bg-stone-50">
              <th scope="row" className="py-1.5 text-left font-medium">
                <time dateTime={point.observedDate}>{date.format(new Date(point.observedDate))}</time>
              </th>
              <td>{point.retailModal == null ? t('common.unavailable') : price.format(point.retailModal)}</td>
              <td>{point.wholesaleModal == null ? t('common.unavailable') : price.format(point.wholesaleModal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

interface ChartProps {
  commodities: readonly Commodity[]
  markets: ReadonlyMap<string, Market>
  marketId?: string
  referenceDate: string
}

export function PriceTrendChart({ commodities, markets, marketId, referenceDate }: ChartProps) {
  const { t, locale } = useI18n()
  const group = useId()
  const choices = commodities.filter(c => dataset.series.some(s => s.commodityId === c.id))
  const [commodityId, setCommodityId] = useState(choices[0]?.id ?? '')
  const [range, setRange] = useState<TrendRange>(7)
  const commodity = choices.find(c => c.id === commodityId)
  const title = commodity ? t('trends.title', { name: getLocalizedText(commodity.name, locale) }) : t('nav.trends')

  // Anchor demo history to the last available day, never beyond the board's date.
  const series = dataset.series.find(s => s.commodityId === commodityId && (!marketId || s.marketId === marketId))
  const latest = series?.points.at(-1)?.observedDate
  const end = latest && latest < referenceDate ? latest : referenceDate
  const selection = { commodityId, marketId, range, referenceDate: end }
  const retail = selectTrendSeries(dataset, selection)
  const wholesale = selectTrendSeries(dataset, { ...selection, rateType: 'wholesale' })
  const market = retail.marketId && markets.get(retail.marketId)
  const points = calendarDays(retail)
  const date = new Intl.DateTimeFormat(locale + '-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

  return (
    <section id="trends" aria-labelledby="trends-title" className="min-w-0 scroll-mt-5 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2">
        <h2 id="trends-title" className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <ChartLine aria-hidden className="shrink-0 text-emerald-800" />
          {title}
        </h2>
        <span className="flex items-center gap-1 rounded-full bg-violet-100 px-2.5 py-1 text-xs font-semibold text-violet-900">
          <FlaskConical aria-hidden size={14} />
          {t(`badges.${retail.verificationStatus}`)}
        </span>
      </div>
      <p className="mt-2 text-sm text-stone-600">{t('trends.demoNotice', { days: range })}</p>
      <div className="my-4 flex flex-wrap items-center justify-between gap-3">
        <fieldset className="flex min-w-0 flex-wrap gap-1">
          <legend className="sr-only">{t('trends.select')}</legend>
          {choices.map(c => (
            <label key={c.id} className="relative">
              <input
                type="radio" name={group} value={c.id} checked={commodityId === c.id}
                onChange={() => setCommodityId(c.id)} className="peer absolute inset-0 size-full cursor-pointer opacity-0"
              />
              <span className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-stone-300 px-3 text-sm font-semibold peer-hover:border-emerald-800 peer-checked:border-emerald-800 peer-checked:bg-emerald-800 peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-emerald-800">
                {getLocalizedText(c.name, locale)}
              </span>
            </label>
          ))}
        </fieldset>
        <div role="group" aria-label={t('trends.range')} className="flex gap-1 rounded-xl bg-stone-100 p-1">
          {ranges.map(days => (
            <button
              key={days} type="button" aria-pressed={range === days} title={t('trends.period', { days })}
              onClick={() => setRange(days)}
              className="min-h-11 min-w-11 cursor-pointer rounded-lg px-3 text-sm font-semibold text-stone-700 hover:text-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 aria-pressed:bg-white aria-pressed:text-emerald-900 aria-pressed:shadow-sm"
            >
              {t('trends.daysShort', { days })}
            </button>
          ))}
        </div>
      </div>
      {market && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-stone-600">
          <MapPin aria-hidden size={16} />
          {getLocalizedText(market.name, locale)}
          {points.length > 0 && <span className="sm:ml-auto">{date.formatRange(new Date(points[0].observedDate), new Date(end))}</span>}
        </p>
      )}
      {retail.points.length < 2 ? (
        <p role="status" className="mt-4 rounded-xl bg-stone-50 px-4 py-12 text-center text-stone-700">
          {t('trends.insufficient')}
        </p>
      ) : (
        <>
          <div className="my-3 flex flex-wrap gap-x-5 gap-y-1 text-sm font-medium">
            <span className="flex items-center gap-2 text-emerald-800">
              <span aria-hidden className="w-5 border-t-[3px] border-emerald-700" />
              {t('rates.retail')}
            </span>
            <span className="flex items-center gap-2 text-blue-800">
              <span aria-hidden className="w-5 border-t-[3px] border-dashed border-blue-700" />
              {t('rates.wholesale')}
            </span>
          </div>
          <ResponsiveContainer width="100%" height={230} minWidth={0}>
            <Suspense fallback={<div className="h-full rounded-lg bg-stone-50" aria-busy="true" />}>
              <TrendPlot points={points} title={title} />
            </Suspense>
          </ResponsiveContainer>
          <TrendSummary retail={retail.summary} wholesale={wholesale.summary} />
          <DailyRates points={points} />
        </>
      )}
    </section>
  )
}
