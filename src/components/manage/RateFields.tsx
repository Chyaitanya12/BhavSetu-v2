import { useI18n } from '../../i18n/useI18n'

export const field = 'mt-1.5 block min-h-11 w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 py-2 text-base font-normal text-stone-950 focus-visible:outline-2 focus-visible:outline-emerald-800'
export const button = 'flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-stone-300 px-4 py-2 text-sm font-semibold hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800'
export const primary = button + ' border-emerald-800 bg-emerald-800 text-white hover:bg-emerald-900'
export const panel = 'min-w-0 rounded-2xl border border-stone-200 bg-white p-4 text-sm font-medium shadow-sm sm:p-6'

export function Feedback({ message }: { message: import('../../i18n').TranslationKey | null }) {
  const { t } = useI18n()
  return <p role="status" className={message === 'manage.saved' ? 'text-emerald-800' : 'text-rose-800'}>{message && t(message)}</p>
}

export function NumberField({ label, value, onChange, disabled }: {
  label: string, value: string, onChange: (value: string) => void, disabled?: boolean
}) {
  return (
    <label className="block min-w-0">{label}
      <input className={field + ' disabled:bg-stone-100'} type="number" inputMode="decimal" min="0" step="any"
        required disabled={disabled} value={value} onChange={e => onChange(e.target.value)} />
    </label>
  )
}
