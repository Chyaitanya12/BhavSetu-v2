import { createContext, useContext } from 'react'
import type { Locale, TranslationKey, t } from './index'

type I18nValue = {
  locale: Locale
  setLocale: (locale: Locale) => void
  t: (key: TranslationKey, params?: Parameters<typeof t>[2]) => string
}

export const I18nContext = createContext<I18nValue | null>(null)

export function useI18n() {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n requires an I18nProvider')
  return value
}
