import { useState } from 'react'
import { Send } from 'lucide-react'
import type { AppData } from '../../hooks/useAppState'
import { getLocalizedText, type TranslationKey } from '../../i18n'
import { useI18n } from '../../i18n/useI18n'
import { commodities, markets, seedRates } from '../../lib/managedData'
import { evaluateOutlier } from '../../lib/outliers'
import { appendCommunityReport } from '../../lib/storage'
import type { CommunityReport } from '../../types'
import { Feedback, NumberField, panel, primary } from './RateFields'
import { useRateFields } from './useRateFields'

function Status({ report }: { report: CommunityReport }) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap gap-2 text-xs font-semibold">
      <span className="rounded-lg bg-stone-100 px-2 py-1">{t(`manage.${report.reviewStatus}`)}</span>
      {report.baseline !== null && (
        <span className={report.isOutlier ? 'rounded-lg bg-amber-100 px-2 py-1 text-amber-950' : 'rounded-lg bg-emerald-100 px-2 py-1 text-emerald-950'}>
          {t(report.isOutlier ? 'manage.flagged' : 'manage.normal')}
        </span>
      )}
    </div>
  )
}

export function CommunityReportTab({ data }: { data: AppData }) {
  const { t, locale } = useI18n()
  const { fields, values, dateError } = useRateFields()
  const [price, setPrice] = useState('')
  const [feedback, setFeedback] = useState<TranslationKey | null>(null)
  const result = price && !dateError ? evaluateOutlier({
    ...values, rateType: values.priceType, proposedPrice: Number(price),
  }, markets, data.rates.filter(rate => rate.source === 'manual'), seedRates) : null
  const recent = data.state.communityReports.slice(-5).reverse()
  return (
    <>
      <form noValidate className={panel + ' space-y-4'} onChange={() => setFeedback(null)} onSubmit={e => {
        e.preventDefault()
        if (!result) return setFeedback(dateError ?? 'validation.price')
        setFeedback(data.save(appendCommunityReport(data.state, result.report, new Date().toISOString())))
        setPrice('')
      }}>
        <h2 className="text-xl font-bold">{t('manage.community')}</h2>
        {fields}
        <NumberField label={t('manage.proposal')} value={price} onChange={setPrice} />
        <div className="space-y-2 rounded-xl bg-stone-50 p-4" aria-live="polite">
          {result && (
            <>
              <p>{t('manage.baseline')} {t('common.separator')} <strong>{result.baselinePrice === null ? t('common.unavailable') : t('rates.perKg', { price: result.baselinePrice })}</strong></p>
              <p>{t('rates.source', { source: t(`manage.${result.baselineSource}`) })}</p>
              <p>{result.deviationPct === null ? t('common.unavailable') :
                t('manage.deviation', { deviation: result.deviationPct.toLocaleString(locale, { signDisplay: 'exceptZero', maximumFractionDigits: 2 }) })}</p>
              <Status report={result.report} />
            </>
          )}
          <p className="text-sm text-stone-600">{t('manage.reportHint')}</p>
        </div>
        <button className={primary}><Send aria-hidden size={17} />{t('common.save')}</button>
        <Feedback message={feedback} />
      </form>
      <section className={panel}>
        <h2 className="mb-3 text-lg font-bold">{t('manage.recent')}</h2>
        {!recent.length && <p className="text-stone-600">{t('manage.noReports')}</p>}
        {recent.map((report, i) => {
          const rate = report.proposedRate
          const commodity = commodities.find(c => c.id === rate.commodityId)
          const market = markets.find(m => m.id === rate.marketId)
          return (
            <div key={data.state.communityReports.length - i} className="space-y-2 border-t border-stone-200 py-3">
              <p className="font-bold">{commodity && getLocalizedText(commodity.name, locale)} {t('common.separator')} {t('rates.perKg', { price: rate.modalPrice })}</p>
              <p className="text-xs text-stone-600">{market && getLocalizedText(market.name, locale)} {t('common.separator')} {t(`rates.${rate.priceType}`)} {t('common.separator')} {rate.observedDate}</p>
              <Status report={report} />
            </div>
          )
        })}
      </section>
    </>
  )
}
