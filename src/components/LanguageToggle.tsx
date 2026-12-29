import { useI18n } from '../i18n/useI18n'
import { OrderDraftSchema } from '../lib/schemas'

export function LanguageToggle() {
  const { locale, setLocale, t } = useI18n()

  return (
    <div
      role="group"
      aria-label={t('common.selectLanguage')}
      className="mx-auto grid w-full max-w-xs grid-cols-3 gap-1 rounded-full border border-emerald-900/20 bg-white p-1 shadow-sm"
    >
      {OrderDraftSchema.shape.locale.options.map(language => (
        <button
          key={language}
          type="button"
          lang={language}
          aria-pressed={locale === language}
          onClick={() => setLocale(language)}
          className="min-h-[44px] min-w-[44px] cursor-pointer rounded-full px-2 py-2 font-medium text-emerald-950 hover:bg-emerald-50 focus-visible:ring-2 focus-visible:ring-emerald-950 focus-visible:ring-offset-2 aria-pressed:bg-emerald-800 aria-pressed:font-bold aria-pressed:text-white aria-pressed:hover:bg-emerald-800"
        >
          {t(`common.languages.${language}`)}
        </button>
      ))}
    </div>
  )
}
