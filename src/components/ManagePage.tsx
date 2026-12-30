import { useState } from 'react'
import { ClipboardPenLine, HardDrive, FileUp, Store, Users } from 'lucide-react'
import type { AppData } from '../hooks/useAppState'
import { useI18n } from '../i18n/useI18n'
import { LanguageToggle } from './LanguageToggle'
import { AdminRateTab } from './manage/AdminRateTab'
import { CommunityReportTab } from './manage/CommunityReportTab'
import { ImportTab } from './manage/ImportTab'
import { VendorUpdateTab } from './manage/VendorUpdateTab'

const tabs = [
  ['adminTab', ClipboardPenLine, AdminRateTab],
  ['vendorTab', Store, VendorUpdateTab],
  ['communityTab', Users, CommunityReportTab],
  ['import', FileUp, ImportTab],
] as const

export function ManagePage({ data }: { data: AppData }) {
  const { t } = useI18n()
  const [active, setActive] = useState(0)
  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-wrap-reverse items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('manage.title')}</h1>
          <p className="mt-2 flex items-center gap-2 text-sm text-stone-600">
            <HardDrive aria-hidden className="shrink-0" size={17} />{t('manage.localNotice')}
          </p>
        </div>
        <div className="w-48 text-sm"><LanguageToggle /></div>
      </div>
      <div role="tablist" aria-label={t('manage.title')}
        className="my-6 grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-2xl border border-stone-200 bg-white p-1 shadow-xs sm:max-w-4xl">
        {tabs.map(([key, Icon], index) => (
          <button key={key} role="tab" id={key} aria-selected={active === index} aria-controls={key + '-panel'}
            tabIndex={active === index ? 0 : -1} onClick={() => setActive(index)}
            onKeyDown={event => {
              const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length,
                Home: 0, End: tabs.length - 1 }[event.key]
              if (next === undefined) return
              event.preventDefault()
              setActive(next)
              document.getElementById(tabs[next][0])?.focus()
            }}
            className="flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl p-2 text-sm font-semibold text-emerald-950 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 aria-selected:bg-emerald-800 aria-selected:text-white md:flex-row md:gap-2">
            <Icon aria-hidden size={18} />{t(`manage.${key}`)}
          </button>
        ))}
      </div>
      {tabs.map(([key, , Tab], index) => (
        <div key={key} role="tabpanel" id={key + '-panel'} aria-labelledby={key} hidden={active !== index}>
          {active === index && <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]"><Tab data={data} /></div>}
        </div>
      ))}
    </main>
  )
}
