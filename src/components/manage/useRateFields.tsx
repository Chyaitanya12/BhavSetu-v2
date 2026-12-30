import { useState } from 'react'
import { getLocalizedText } from '../../i18n'
import { useI18n } from '../../i18n/useI18n'
import { commodities, markets } from '../../lib/managedData'
import { RateEntrySchema } from '../../lib/schemas'
import type { RateEntry } from '../../types'
import { field } from './RateFields'

function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', dateStyle: 'short' }).format()
}

type Fields = Pick<RateEntry, 'marketId' | 'commodityId' | 'observedDate' | 'priceType'>

export function useRateFields(initial?: Fields) {
  const { t, locale } = useI18n()
  const [values, set] = useState<Fields>(() => ({
    marketId: initial?.marketId ?? markets[0].id,
    commodityId: initial?.commodityId ?? commodities[0].id,
    priceType: initial?.priceType ?? 'retail',
    observedDate: initial?.observedDate ?? today(),
  }))
  const dateError = !RateEntrySchema.shape.observedDate.safeParse(values.observedDate).success
    ? 'validation.date' : values.observedDate > today() ? 'validation.futureDate' : null
  const fields = (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="min-w-0">{t('market.select')}
        <select className={field} value={values.marketId} onChange={e => set({ ...values, marketId: e.target.value })}>
          {markets.map(m => <option key={m.id} value={m.id}>{getLocalizedText(m.name, locale)}</option>)}
        </select>
      </label>
      <label>{t('manage.commodity')}
        <select className={field} value={values.commodityId} onChange={e => set({ ...values, commodityId: e.target.value })}>
          {commodities.map(c => <option key={c.id} value={c.id}>{getLocalizedText(c.name, locale)}</option>)}
        </select>
      </label>
      <label>{t('manage.type')}
        <select className={field} value={values.priceType}
          onChange={e => set({ ...values, priceType: RateEntrySchema.shape.priceType.parse(e.target.value) })}>
          {RateEntrySchema.shape.priceType.options.map(type => <option key={type} value={type}>{t(`rates.${type}`)}</option>)}
        </select>
      </label>
      <label className="min-w-0">{t('manage.date')}
        <input type="date" required className={field + ' focus-within:outline-2 focus-within:outline-emerald-800'}
          value={values.observedDate} max={today()}
          onChange={e => set({ ...values, observedDate: e.target.value })} />
      </label>
    </div>
  )
  return { fields, values, dateError } as const
}
