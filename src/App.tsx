import { LanguageToggle } from './components/LanguageToggle'
import { I18nProvider } from './i18n/I18nContext'
import { useI18n } from './i18n/useI18n'

function AppShell() {
  const { t } = useI18n()

  return (
    <main className="grid min-h-dvh place-items-center bg-stone-50 px-5 py-12 text-center">
      <div className="w-full max-w-md">
        <h1 className="text-5xl leading-tight font-bold text-emerald-900 sm:text-6xl">
          {t('app.title')}
        </h1>
        <p className="mt-3 mb-8 text-lg leading-relaxed text-balance text-stone-700">
          {t('app.subtitle')}
        </p>
        <LanguageToggle />
        <p className="mt-8 border-t border-stone-200 pt-5 text-sm leading-relaxed text-pretty text-stone-600">
          {t('app.demoNotice')}
        </p>
      </div>
    </main>
  )
}

export default function App() {
  return (
    <I18nProvider>
      <AppShell />
    </I18nProvider>
  )
}
