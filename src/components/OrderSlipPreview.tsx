import { useState } from 'react'
import { Check, Copy, FileText, Info, MessageCircle } from 'lucide-react'
import { useI18n } from '../i18n/useI18n'
import {
  buildWhatsAppOrderSlip, buildWhatsAppUrl, isApprovedDemoVendorContact,
  validateOrderDraft, type ValidationResult,
} from '../lib/whatsapp'
import type { Commodity, Market, OrderDraft, VendorProfile } from '../types'

interface PreviewProps {
  draft: OrderDraft
  vendor: VendorProfile
  market: Market
  commodities: readonly Commodity[]
  mode: VendorProfile['deliveryModes'][number]
  referencePrices: Parameters<typeof buildWhatsAppOrderSlip>[4]
}

function validationMessage(
  result: ValidationResult, { draft, vendor }: PreviewProps, t: ReturnType<typeof useI18n>['t'],
) {
  if (!isApprovedDemoVendorContact(vendor)) return t('whatsapp.blocked')
  if (result.ok) return t('whatsapp.invalid')
  const item = result.itemIndex === undefined ? undefined : draft.items[result.itemIndex]
  const offer = vendor.offerings.find(o => o.commodityId === item?.commodityId)
  switch (result.code) {
    case 'EMPTY_ITEMS':
      return vendor.offerings.some(o => o.availabilityStatus !== 'out_of_stock' && o.availableQty > 0)
        ? t('whatsapp.empty') : t('vendors.availability.out_of_stock')
    case 'INVALID_QUANTITY': return t('validation.quantity')
    case 'OUT_OF_STOCK': return t('vendors.availability.out_of_stock')
    case 'BELOW_MINIMUM':
    case 'EXCEEDS_STOCK': {
      if (!offer) return t('whatsapp.invalid')
      const unit = t(`common.units.${offer.unit}`)
      return result.code === 'BELOW_MINIMUM'
        ? t('vendors.minimum', { quantity: offer.minQty, unit })
        : t('whatsapp.overStock', { quantity: offer.availableQty, unit })
    }
    default: return t('whatsapp.invalid')
  }
}

const action = 'flex min-h-11 min-w-11 grow items-center justify-center gap-2 rounded-xl px-4 py-2 text-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800'

// Key this component by the preview to isolate late clipboard results from subsequent orders.
function SlipActions({ message, url }: { message: string, url: string | null }) {
  const { t } = useI18n()
  const [status, setStatus] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle')

  async function copy() {
    setStatus('copying')
    try {
      await navigator.clipboard.writeText(message)
      setStatus('copied')
    } catch {
      setStatus('failed')
    }
  }

  const open = <><MessageCircle aria-hidden size={18} />{t('whatsapp.open')}</>
  return (
    <>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button" onClick={copy} disabled={!message || status === 'copying'}
          className={`${action} cursor-pointer border border-emerald-800 text-emerald-900 enabled:hover:bg-emerald-50 disabled:cursor-default disabled:border-stone-200 disabled:text-stone-500`}
        >
          {status === 'copied' ? <Check aria-hidden size={17} /> : <Copy aria-hidden size={17} />}
          {t('whatsapp.copy')}
        </button>
        {url ? (
          <a href={url} target="_blank" rel="noopener noreferrer"
            className={`${action} bg-emerald-800 text-white hover:bg-emerald-900`}>{open}</a>
        ) : (
          <button type="button" disabled className={`${action} bg-stone-100 text-stone-600`}>{open}</button>
        )}
      </div>
      <p role="status" className="mt-2 text-sm font-medium text-emerald-900 empty:mt-0">
        {status === 'copied' && t('whatsapp.copied')}
        {status === 'failed' && <span className="text-amber-900">{t('whatsapp.copyError')}</span>}
      </p>
    </>
  )
}

export function OrderSlipPreview(props: PreviewProps) {
  const { t } = useI18n()
  const { draft, vendor, market, commodities, mode, referencePrices } = props
  const result = validateOrderDraft(draft, vendor, commodities)
  const slip = result.ok && vendor.deliveryModes.includes(mode)
    ? buildWhatsAppOrderSlip(result.draft, vendor, market, commodities, referencePrices)
    : ''
  // The strict OrderDraft schema has no mode field. Append it before encoding or copying.
  const message = slip ? `${slip}\n\n${t('vendors.fulfillment')} · ${t(`vendors.delivery.${mode}`)}` : ''
  const url = message ? buildWhatsAppUrl(vendor.whatsappNumber, message) : null

  return (
    <section aria-labelledby="slip-title" className="mt-5 border-t border-stone-200 pt-4">
      <h3 id="slip-title" className="flex items-center gap-2 font-bold">
        <FileText aria-hidden size={19} className="text-emerald-800" />
        {t('whatsapp.preview')}
      </h3>
      {message && (
        <pre
          tabIndex={0} aria-labelledby="slip-title"
          className="mt-3 max-h-64 overflow-y-auto rounded-xl bg-emerald-50 p-4 font-sans text-sm leading-relaxed whitespace-pre-wrap text-emerald-950 [overflow-wrap:anywhere] select-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
        >{message}</pre>
      )}
      <p aria-live="polite" className={`mt-3 flex items-start gap-2 text-sm text-amber-950 ${url ? 'font-medium' : 'rounded-xl bg-amber-50 p-4'}`}>
        <Info aria-hidden size={17} className="mt-0.5 shrink-0" />
        {url ? t('whatsapp.previewOnly') : message ? t('errors.whatsapp') : validationMessage(result, props, t)}
      </p>
      <SlipActions key={message} message={message} url={url} />
    </section>
  )
}
