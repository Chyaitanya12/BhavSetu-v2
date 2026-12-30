import { useRef, useState } from 'react'
import { Download, RotateCcw, Save } from 'lucide-react'
import type { AppData } from '../../hooks/useAppState'
import { getLocalizedText, type TranslationKey } from '../../i18n'
import { useI18n } from '../../i18n/useI18n'
import { serializeBackupJson, serializeRatesToCsv } from '../../lib/csv-export'
import { commodities, markets, pricingInput, rateKey } from '../../lib/managedData'
import { quintalToKg } from '../../lib/pricing'
import { ManualRateSchema, upsertRate, type StoredRate } from '../../lib/storage'
import { button, Feedback, field, NumberField, panel, primary } from './RateFields'
import { useRateFields } from './useRateFields'

function RateForm({ data, initial }: { data: AppData, initial?: StoredRate }) {
  const { t } = useI18n()
  const { values, fields, dateError } = useRateFields(initial)
  const [unit, setUnit] = useState(initial?.originalUnit ?? 'kg')
  const original = useRef(initial)
  const [prices, setPrices] = useState(() => {
    if (!initial) return ['', '', '']
    const { minPrice, modalPrice, maxPrice, originalPrice } = initial
    if (initial.originalUnit === 'kg') return [minPrice, modalPrice, maxPrice].map(String)
    const range = initial.source === 'manual' && initial.originalQuintalRange
    // Older rows store only the exact modal quote. Keep tied endpoints in range.
    const [min, max] = range || [Math.min(Math.round(minPrice * 100), originalPrice),
      Math.max(Math.round(maxPrice * 100), originalPrice)]
    return [min, originalPrice, max].map(String)
  })
  const [note, setNote] = useState(initial?.sourceNote ?? '')
  const [message, setMessage] = useState<TranslationKey | null>(null)
  const valid = prices.every(p => p !== '' && Number.isFinite(Number(p)) && Number(p) >= 0)
  const [minPrice, modalPrice, maxPrice] = prices.map(p => unit === 'kg' ? Number(p) : quintalToKg(Number(p)))
  const ordered = Number(prices[0]) <= Number(prices[1]) && Number(prices[1]) <= Number(prices[2])
  const rate = ManualRateSchema.safeParse({
    ...values, minPrice, modalPrice, maxPrice, unit: 'kg', originalUnit: unit, originalPrice: Number(prices[1]),
    ...(unit === 'quintal' && { originalQuintalRange: [Number(prices[0]), Number(prices[2])] }),
    grade: initial?.grade ?? null, variety: initial?.variety ?? null,
    source: 'manual', sourceNote: note.trim() || t('manage.manual'),
    verificationStatus: 'unverified', isSyntheticDemo: false,
  })

  return (
    <form noValidate className={panel + ' space-y-5'} onChange={() => setMessage(null)} onSubmit={event => {
      event.preventDefault()
      if (dateError) return setMessage(dateError)
      if (!valid) return setMessage('validation.price')
      if (!ordered || !rate.success) return setMessage('validation.priceRange')
      // Check compatibility with the read-only RateEntrySchema used by the board.
      pricingInput(rate.data)
      const result = data.save(upsertRate(data.state, rate.data, new Date().toISOString(), original.current))
      if (initial && result !== 'manage.conflict' && result !== 'manage.invalid_state') original.current = rate.data
      setMessage(result)
    }}>
      <h2 className="text-xl font-bold">{t('manage.admin')}</h2>
      {fields}
      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="mb-2">{t('manage.unit')}</legend>
        {(['kg', 'quintal'] as const).map(u => (
          <button key={u} type="button" aria-pressed={unit === u} onClick={() => { setUnit(u); setMessage(null) }}
            className={button + ' aria-pressed:border-emerald-800 aria-pressed:bg-emerald-50 aria-pressed:text-emerald-900'}>
            {t(`rates.${u === 'kg' ? 'perKg' : 'perQuintal'}`, { price: '' })}
          </button>
        ))}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        {(['min', 'modal', 'max'] as const).map((key, index) => (
          <NumberField key={key} label={t(`manage.${key}`)} value={prices[index]}
            onChange={value => setPrices(prices.map((p, i) => i === index ? value : p))} />
        ))}
      </div>
      {valid && ordered && rate.success && (
        <p className="rounded-xl bg-emerald-50 p-3 text-emerald-950">
          {t('manage.range')} {t('common.separator')} {[minPrice, modalPrice, maxPrice].join(' / ')}
        </p>
      )}
      <label className="block">{t('manage.note')}
        <input className={field} value={note} onChange={e => setNote(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button className={primary} type="submit"><Save aria-hidden size={17} />{t('common.save')}</button>
        <Feedback message={message} />
      </div>
    </form>
  )
}

function Exports({ data }: { data: AppData }) {
  const { t } = useI18n()
  const [confirm, setConfirm] = useState(false)
  const [notice, setNotice] = useState<TranslationKey | null>(null)
  function download(format: 'csv' | 'json') {
    try {
      const csv = format === 'csv'
      const content = csv ? serializeRatesToCsv(data.rates) : serializeBackupJson(data.state)
      const blob = new Blob([content], { type: csv ? 'text/csv;charset=utf-8' : 'application/json' })
      const url = URL.createObjectURL(blob)
      try {
        const link = document.createElement('a')
        link.href = url
        link.download = csv ? 'bhavsetu-rates.csv' : 'bhavsetu-export.json'
        link.click()
        setNotice('manage.download')
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    } catch {
      setNotice('manage.exportError')
    }
  }

  return (
    <section className={panel + ' space-y-3'}>
      <h2 className="text-lg font-bold">{t('manage.backup')}</h2>
      {(['csv', 'json'] as const).map(fmt => (
        <button key={fmt} className={button + ' w-full'} onClick={() => download(fmt)}>
          <Download aria-hidden size={17} />{t(`manage.${fmt}`)}
        </button>
      ))}
      {notice && <p role="status">{t(notice)}</p>}
      <div className="border-t border-stone-200 pt-3">
        {confirm ? (
          <div className="space-y-3 rounded-xl bg-rose-50 p-3 text-rose-950">
            <p>{t('manage.confirmReset')}</p>
            <div className="flex flex-wrap gap-2">
              <button className={button + ' bg-white'} onClick={() => setConfirm(false)}>{t('common.cancel')}</button>
              <button className={button + ' bg-rose-800 text-white hover:bg-rose-900'} onClick={data.reset}>{t('common.confirm')}</button>
            </div>
          </div>
        ) : (
          <button className={button + ' w-full border-rose-200 text-rose-800'} onClick={() => setConfirm(true)}>
            <RotateCcw aria-hidden size={16} />{t('manage.resetDemo')}
          </button>
        )}
      </div>
    </section>
  )
}

export function AdminRateTab({ data }: { data: AppData }) {
  const { t, locale } = useI18n()
  const [editing, edit] = useState<StoredRate>()
  return (
    <>
      <RateForm key={editing ? rateKey(editing) : ''} data={data} initial={editing} />
      <div className="min-w-0 space-y-4">
        <Exports data={data} />
        {data.state.rates.length > 0 && (
          <section className={panel}>
            <h2 className="mb-2 text-lg font-bold">{t('manage.localRates')}</h2>
            {data.state.rates.slice().reverse().map(r => {
              const commodity = commodities.find(c => c.id === r.commodityId)
              const market = markets.find(m => m.id === r.marketId)
              return (
                <button key={rateKey(r)} className="block min-h-11 w-full border-t border-stone-200 py-3 text-left hover:bg-emerald-50 focus-visible:outline-2"
                  onClick={() => edit(r)}>
                  <span className="float-right text-emerald-800">{t('manage.edit')}</span>
                  {commodity && getLocalizedText(commodity.name, locale)} {t('common.separator')} {t('rates.perKg', { price: r.modalPrice })}
                  <span className="block text-xs text-stone-600">{market && getLocalizedText(market.name, locale)} {t('common.separator')} {t(`rates.${r.priceType}`)} {t('common.separator')} {r.observedDate}</span>
                </button>
              )
            })}
          </section>
        )}
      </div>
    </>
  )
}
