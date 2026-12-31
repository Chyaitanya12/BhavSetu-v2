import { lazy, Suspense, useEffect, useState } from 'react'
import { Bot, Home, Settings2, X } from 'lucide-react'
import { RateBoard } from './components/RateBoard'
import { ManagePage } from './components/ManagePage'
import { useAppState } from './hooks/useAppState'
import { I18nProvider } from './i18n/I18nContext'
import { useI18n } from './i18n/useI18n'

const AgentPage = lazy(() => import('./components/AgentPage').then(module => ({ default: module.AgentPage })))

function currentPath() {
  const path = window.location.pathname
  return path === '/manage' || path === '/agent' ? path : '/'
}

function Shell() {
  const { t } = useI18n()
  const data = useAppState()
  const [path, setPath] = useState(currentPath)

  useEffect(() => {
    function sync() {
      const next = currentPath()
      if (next !== window.location.pathname) window.history.replaceState(null, '', next)
      setPath(next)
    }
    sync()
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])

  return (
    <div className="min-h-dvh bg-[#f6f8f5] text-stone-900">
      <nav aria-label={t('app.title')} className="border-b border-white/15 bg-[#104a3c] text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap gap-1 px-4 py-2 sm:px-6 lg:px-8">
          {([['/', 'manage.home', Home], ['/manage', 'nav.manage', Settings2], ['/agent', 'nav.agent', Bot]] as const).map(([href, label, Icon]) => (
            <a key={href} href={href} aria-current={path === href ? 'page' : undefined}
              className="flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold hover:bg-white/10 focus-visible:outline-2 aria-[current=page]:bg-white aria-[current=page]:text-emerald-950"
              onClick={event => {
                if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return
                event.preventDefault()
                if (path !== href) window.history.pushState(null, '', href)
                setPath(href)
              }}>
              <Icon aria-hidden size={18} />{t(label)}
            </a>
          ))}
        </div>
      </nav>
      {data.notice && (
        <div role="status" className="flex items-center justify-center gap-3 bg-amber-100 px-4 py-1 text-sm text-amber-950">
          {t(data.notice)}
          <button className="grid size-11 shrink-0 place-items-center focus-visible:outline-2" onClick={data.dismiss} aria-label={t('common.close')}>
            <X aria-hidden size={18} />
          </button>
        </div>
      )}
      {path === '/agent' ? (
        <Suspense fallback={<progress aria-label={t('agent.title')} />}>
          <AgentPage />
        </Suspense>
      ) : path === '/manage' ? (
        <ManagePage key={data.generation} data={data} />
      ) : (
        <RateBoard rates={data.rates} vendors={data.vendors} />
      )}
    </div>
  )
}

export default function App() {
  return <I18nProvider><Shell /></I18nProvider>
}
