import { useRef, useState } from 'react'
import type { AppData } from '../../hooks/useAppState'
import { getLocalizedText, type TranslationKey } from '../../i18n'
import { useI18n } from '../../i18n/useI18n'
import {
  applyImportPreview, fetchPublishedCsv, MAX_CSV_BYTES, previewCsvImport,
  validatePublishedCsvUrl, type ImportPreview,
} from '../../lib/csv-import'
import { commodities, markets } from '../../lib/managedData'
import { button, field, panel, primary } from './RateFields'

const marketNames = new Map(markets.map(m => [m.id, m.name]))
const commodityNames = new Map(commodities.map(c => [c.id, c.name]))
const marketIds = new Set(marketNames.keys())
const commodityIds = new Set(commodityNames.keys())
const pageSize = 25

type Counts = { added: number, overwritten: number, skipped: number }
type Notice = { key: TranslationKey, params?: Record<string, number> }
const errors = {
  invalid_date: 'validation.date', future_date: 'validation.futureDate',
  invalid_price: 'validation.price', price_range: 'validation.priceRange',
  unknown_market: 'manage.csvImport.unknown_market', unknown_commodity: 'manage.csvImport.unknown_commodity',
  invalid_unit: 'manage.csvImport.invalid_unit', invalid_rate: 'manage.csvImport.invalid_rate',
  malformed_csv: 'manage.csvImport.malformed_csv', column_count: 'manage.csvImport.column_count',
  invalid_url: 'validation.sheetUrl', https_required: 'validation.sheetUrl', invalid_redirect: 'validation.sheetUrl',
  network: 'errors.sheetUnavailable', timeout: 'manage.csvImport.timeout', credentials: 'manage.csvImport.credentials',
  html: 'manage.csvImport.html', http_error: 'manage.csvImport.http_error', too_large: 'manage.csvImport.too_large',
} as const

function summarize(preview: ImportPreview) {
  const duplicates = new Set(preview.duplicates.map(d => d.row))
  const existing = preview.duplicates.filter(d => d.existing).length
  const repeated = preview.duplicates.filter(d => d.firstRow !== undefined).length
  // A stored key repeated in the file counts as just one replacement.
  const replacements = preview.duplicates.filter(d => d.existing && d.firstRow === undefined).length
  const added = preview.stats.valid - duplicates.size
  const rows = [...preview.validRows, ...preview.invalidRows].sort((a, b) => a.row - b.row)
  return { rows, duplicates, existing, repeated, replacements, added }
}

type Batch = ReturnType<typeof summarize> & { preview: ImportPreview }

function PreviewTable({ batch, convert }: { batch: Batch, convert: boolean }) {
  const { t, locale } = useI18n()
  const [start, setStart] = useState(0)
  const { rows, duplicates } = batch
  const headings = ['manage.csvImport.status', 'manage.csvImport.market', 'manage.commodity',
    'manage.type', 'manage.date', 'manage.min', 'manage.modal', 'manage.max', 'manage.note'] as const
  return (
    <>
      <div role="region" aria-label={t('manage.preview')} tabIndex={0}
        className="overflow-x-auto rounded-xl border border-stone-200 focus-visible:outline-2 focus-visible:outline-emerald-800">
        <table className="w-full whitespace-nowrap text-left text-sm [&_td]:p-3 [&_th]:p-3">
          <thead className="bg-stone-100"><tr>{headings.map(key => <th scope="col" key={key}>{t(key)}</th>)}</tr></thead>
          <tbody className="divide-y divide-stone-200">
            {rows.slice(start, start + pageSize).map(item => {
              const duplicate = duplicates.has(item.row)
              const invalid = 'code' in item
              const style = invalid ? 'bg-rose-100 text-rose-900' : duplicate
                ? 'bg-amber-100 text-amber-950' : 'bg-emerald-100 text-emerald-950'
              return (
                <tr key={item.row}>
                  <th scope="row">
                    <span>{t('manage.csvImport.row', { row: item.row })}</span>
                    <span className={'ml-2 rounded-md px-2 py-1 text-xs ' + style}>
                      {t(invalid ? 'manage.csvImport.invalid' : duplicate ? 'manage.csvImport.duplicate' : 'manage.csvImport.new')}
                    </span>
                  </th>
                  {invalid ? <td colSpan={headings.length - 1} className="text-rose-900">{t(errors[item.code])}</td> : (
                    <>
                      <td>{getLocalizedText(marketNames.get(item.rate.marketId)!, locale)}</td>
                      <td>{getLocalizedText(commodityNames.get(item.rate.commodityId)!, locale)}</td>
                      <td>{t(`rates.${item.rate.priceType}`)}</td>
                      <td>{item.rate.observedDate}</td>
                      {(['minPrice', 'modalPrice', 'maxPrice'] as const).map(key => (
                        <td key={key}>
                          {item.converted && !convert
                            ? key === 'modalPrice' ? t('rates.perQuintal', { price: item.rate.originalPrice }) : t('common.unavailable')
                            : t('rates.perKg', { price: item.rate[key] })}
                        </td>
                      ))}
                      <td className="max-w-xs whitespace-normal break-words">{item.rate.sourceNote}</td>
                    </>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {rows.length > pageSize && (
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={!start} onClick={() => setStart(start - pageSize)}>{t('manage.csvImport.previous')}</button>
          <button className={button} disabled={start + pageSize >= rows.length} onClick={() => setStart(start + pageSize)}>{t('manage.csvImport.next')}</button>
        </div>
      )}
    </>
  )
}

export function ImportTab({ data }: { data: AppData }) {
  const { t } = useI18n()
  const [url, setUrl] = useState('')
  const [batch, setBatch] = useState<Batch>()
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState<Notice>()
  const [convert, setConvert] = useState(false)
  const [overwrite, setOverwrite] = useState(false)
  const request = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)

  // Ignore stale reads after Clear, a URL edit, or a newer upload.
  function discard(resetFile = true) {
    request.current++
    setBatch(undefined)
    setLoading(false)
    setNotice(undefined)
    setOverwrite(false)
    if (resetFile && fileInput.current) fileInput.current.value = ''
  }

  function clear() {
    discard()
    setUrl('')
    setConvert(false)
  }

  async function load(file?: File) {
    discard(!file)
    const id = request.current
    setLoading(true)
    try {
      let csv: string
      if (file) {
        setUrl('')
        if (file.size > MAX_CSV_BYTES) return setNotice({ key: errors.too_large })
        csv = await file.text()
      } else {
        const checked = validatePublishedCsvUrl(url)
        if (!checked.ok) return setNotice({ key: errors[checked.code] })
        const result = await fetchPublishedCsv(checked.url)
        if (request.current !== id) return
        if (!result.ok) return setNotice({ key: errors[result.code], params: { status: result.status ?? 0 } })
        csv = result.csv
      }
      if (request.current !== id) return
      const preview = previewCsvImport(csv, { marketIds, commodityIds, existingRates: data.rates })
      if (!preview.headerErrors.length && !preview.stats.total) return setNotice({ key: 'manage.csvImport.empty_file' })
      setBatch({ preview, ...summarize(preview) })
    } catch {
      if (request.current === id) setNotice({ key: file ? 'manage.csvImport.read' : 'errors.sheetUnavailable' })
    } finally {
      if (request.current === id) setLoading(false)
    }
  }

  const added = batch?.added ?? 0
  const overwritten = overwrite && batch ? batch.replacements : 0
  const stats = batch?.preview.stats
  const counts: Counts = { added, overwritten, skipped: (stats?.total ?? 0) - added - overwritten }
  const needsConversion = !convert && !!stats?.converted
  const ready = batch && !batch.preview.headerErrors.length && !needsConversion && added + overwritten > 0

  function apply() {
    if (!batch || !ready) return
    const next = applyImportPreview(data.state, batch.preview, overwrite ? 'overwrite' : 'skip', new Date().toISOString())
    const key = data.save(next)
    if (key === 'manage.saved') {
      clear()
      setNotice({ key: 'manage.csvImport.done', params: counts })
    } else if (key === 'manage.conflict' || key === 'manage.invalid_state') {
      setNotice({ key })
    } else {
      // The shared storage hook retains these changes in memory and shows a warning.
      clear()
    }
  }

  return (
    <section className={panel + ' col-span-full space-y-5'}>
      <div>
        <h2 className="text-xl font-bold">{t('manage.import')}</h2>
        <p className="mt-1 text-stone-600">{t('manage.csvImport.hint')}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="min-w-0">{t('manage.csvImport.file')}
          <input ref={fileInput} className={field + ' cursor-pointer overflow-hidden file:mr-3 file:font-semibold file:text-emerald-800'}
            type="file" accept=".csv,text/csv" onChange={e => {
              const file = e.target.files?.[0]
              if (file) void load(file)
            }} />
        </label>
        <form noValidate onSubmit={e => { e.preventDefault(); void load() }} className="flex min-w-0 flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 basis-52">{t('manage.csvImport.url')}
            <input type="url" className={field} value={url} onChange={e => { discard(); setUrl(e.target.value) }} />
          </label>
          <button className={button + ' disabled:opacity-50'} disabled={!url.trim() || loading}>{t('manage.preview')}</button>
        </form>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg focus-within:ring-2 focus-within:ring-emerald-800">
          <input type="checkbox" className="size-5 shrink-0 accent-emerald-800" checked={convert} onChange={e => setConvert(e.target.checked)} />
          {t('manage.csvImport.convert')}
        </label>
        <label className="min-w-0">{t('manage.csvImport.policy')}
          <select className={field} value={overwrite ? 'overwrite' : 'skip'} onChange={e => setOverwrite(e.target.value === 'overwrite')}>
            <option value="skip">{t('manage.csvImport.skip')}</option>
            <option value="overwrite">{t('manage.csvImport.overwrite')}</option>
          </select>
        </label>
      </div>
      <div role="status" className="space-y-2 text-emerald-950">
        {loading && <p>{t('manage.csvImport.loading')}</p>}
        {notice && <p className={notice.key === 'manage.csvImport.done' ? 'text-emerald-800' : 'text-rose-800'}>{t(notice.key, notice.params)}</p>}
        {batch && stats && (
          <>
            <p>{t('manage.csvImport.summary', { ...stats, existing: batch.existing, repeated: batch.repeated })}</p>
            {batch.preview.headerErrors.map(({ code, column }, i) => (
              <p className="break-words text-rose-800" key={i}>{t(`manage.csvImport.${code}`, { column: column || t('common.unavailable') })}</p>
            ))}
            {needsConversion && <p className="text-amber-900">{t('manage.csvImport.require', { count: stats.converted })}</p>}
          </>
        )}
      </div>
      {batch && batch.rows.length > 0 && <PreviewTable batch={batch} convert={convert} />}
      <div className="flex flex-wrap items-center gap-3 border-t border-stone-200 pt-4">
        {stats && stats.total > 0 && <p className="mr-auto font-semibold" aria-live="polite">{t('manage.csvImport.plan', counts)}</p>}
        <button className={button} onClick={clear}>{t('common.clear')}</button>
        <button disabled={!ready} className={primary + ' disabled:cursor-not-allowed disabled:opacity-50'} onClick={apply}>{t('manage.apply')}</button>
      </div>
    </section>
  )
}
