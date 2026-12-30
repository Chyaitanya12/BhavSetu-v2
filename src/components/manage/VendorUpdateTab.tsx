import { useState } from 'react'
import { Save } from 'lucide-react'
import type { AppData } from '../../hooks/useAppState'
import { getLocalizedText, type TranslationKey } from '../../i18n'
import { useI18n } from '../../i18n/useI18n'
import { commodities } from '../../lib/managedData'
import { OfferingSchema, VendorProfileSchema } from '../../lib/schemas'
import { updateVendorOffering } from '../../lib/storage'
import type { VendorProfile } from '../../types'
import { Feedback, field, NumberField, panel, primary } from './RateFields'

function OfferingForm({ data, vendor }: { data: AppData, vendor: VendorProfile }) {
  const { t, locale } = useI18n()
  const offer = vendor.offerings[0]
  const product = commodities.find(c => c.id === offer.commodityId)!
  const [status, setStatus] = useState(offer.availabilityStatus)
  const [qty, setQty] = useState(String(offer.availableQty))
  const [price, setPrice] = useState(String(offer.askingPrice))
  const [modes, setModes] = useState(vendor.deliveryModes)
  const [feedback, setFeedback] = useState<TranslationKey | null>(null)
  const soldOut = status === 'out_of_stock'

  return (
    <form noValidate className="space-y-4" onChange={() => setFeedback(null)} onSubmit={event => {
      event.preventDefault()
      if (!modes.length) return setFeedback('manage.chooseMode')
      if (!soldOut && (!qty || Number(qty) <= 0)) return setFeedback('validation.quantity')
      const parsed = OfferingSchema.safeParse({
        ...offer, availabilityStatus: status, availableQty: soldOut ? 0 : Number(qty), askingPrice: Number(price),
      })
      if (!price || !parsed.success) return setFeedback('validation.price')
      const next = updateVendorOffering(data.state, vendor, parsed.data, new Date().toISOString())
      next.vendors = next.vendors.map(v => v.id === vendor.id ? { ...v, deliveryModes: modes } : v)
      setFeedback(data.save(next))
    }}>
      <h3 className="font-bold">{getLocalizedText(product.name, locale)}</h3>
      <label className="block">{t('manage.stock')}
        <select className={field} value={status} onChange={e => {
          const value = OfferingSchema.shape.availabilityStatus.parse(e.target.value)
          setStatus(value)
          if (value === 'out_of_stock') setQty('0')
        }}>
          {OfferingSchema.shape.availabilityStatus.options.map(s => <option key={s} value={s}>{t(`vendors.availability.${s}`)}</option>)}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <NumberField label={t('manage.qty')} value={qty} onChange={setQty} disabled={soldOut} />
        <NumberField label={t('vendors.askingPrice') + ' (' + t('rates.perKg', { price: '' }) + ')'} value={price} onChange={setPrice} />
      </div>
      <fieldset>
        <legend>{t('vendors.fulfillment')}</legend>
        <div className="flex flex-wrap gap-2">
          {VendorProfileSchema.shape.deliveryModes.element.options.map(mode => (
            <label key={mode} className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-stone-300 px-3 has-checked:border-emerald-800 has-checked:bg-emerald-50 focus-within:ring-2 focus-within:ring-emerald-800">
              <input className="size-5 accent-emerald-800" type="checkbox" checked={modes.includes(mode)}
                onChange={e => setModes(e.target.checked ? [...modes, mode] : modes.filter(m => m !== mode))} />
              {t(`vendors.delivery.${mode}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <button className={primary}><Save aria-hidden size={17} />{t('common.save')}</button>
      <Feedback message={feedback} />
    </form>
  )
}

export function VendorUpdateTab({ data }: { data: AppData }) {
  const { t, locale } = useI18n()
  const [id, setId] = useState(data.vendors[0].id)
  const vendor = data.vendors.find(v => v.id === id)!
  return (
    <>
      <section className={panel + ' space-y-4'}>
        <h2 className="text-xl font-bold">{t('manage.vendor')}</h2>
        <label className="block">{t('manage.seller')}
          <select value={id} className={field} onChange={e => setId(e.target.value)}>
            {data.vendors.map(v => <option key={v.id} value={v.id}>{getLocalizedText(v.displayName, locale)}</option>)}
          </select>
        </label>
        <OfferingForm key={id} data={data} vendor={vendor} />
      </section>
      <aside className={panel + ' space-y-3'}>
        <h2 className="text-lg font-bold">{getLocalizedText(vendor.displayName, locale)}</h2>
        {vendor.isDemoContact && <p className="rounded-xl bg-violet-50 p-3 text-violet-950">{t('vendors.contact')} {t('common.separator')} {vendor.whatsappNumber}</p>}
        <p>{t('vendors.demoNotice')}</p>
      </aside>
    </>
  )
}
