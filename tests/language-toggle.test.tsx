import { cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import type { Locale } from '../src/i18n'
import en from '../src/i18n/en.json'
import hi from '../src/i18n/hi.json'
import mr from '../src/i18n/mr.json'
import { I18nProvider } from '../src/i18n/I18nContext'
import { useI18n } from '../src/i18n/useI18n'

const key = 'bhavsetu:v1:locale'
const dictionaries = { en, hi, mr }
const originalLang = document.documentElement.lang

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.localStorage.removeItem(key)
  document.documentElement.lang = originalLang
})

function expectLanguage(locale: Locale) {
  const { app, common } = dictionaries[locale]
  expect(document.documentElement.lang).toBe(locale)
  expect(screen.getByRole('heading', { level: 1, name: app.title })).toBeVisible()
  expect(screen.getByText(app.subtitle)).toBeVisible()
  expect(screen.getByText(app.demoNotice)).toBeVisible()

  const group = within(screen.getByRole('group', { name: common.selectLanguage }))
  expect(group.getAllByRole('button')).toHaveLength(3)
  for (const [language, name] of Object.entries(common.languages)) {
    const button = group.getByRole('button', { name, pressed: language === locale })
    expect(button).toHaveAttribute('lang', language)
    expect(button).toHaveAttribute('type', 'button')
  }
}

describe('language toggle and provider', () => {
  it('updates all shell text, the document language and the pressed button immediately', () => {
    render(<App />)
    expectLanguage('en')
    fireEvent.click(screen.getByRole('button', { name: 'हिन्दी' }))
    expectLanguage('hi')
    fireEvent.click(screen.getByRole('button', { name: 'मराठी' }))
    expectLanguage('mr')
    fireEvent.click(screen.getByRole('button', { name: 'EN' }))
    expectLanguage('en')
  })

  it('persists the selected language and restores it on remount', () => {
    const view = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'मराठी' }))
    expect(window.localStorage.getItem(key)).toBe('mr')
    view.unmount()

    document.documentElement.lang = 'en'
    render(<App />)
    expectLanguage('mr')
  })

  it('falls back to English for a corrupt preference and saves the next selection', () => {
    window.localStorage.setItem(key, 'invalid')
    render(<App />)
    expectLanguage('en')
    fireEvent.click(screen.getByRole('button', { name: 'हिन्दी' }))
    expectLanguage('hi')
    expect(window.localStorage.getItem(key)).toBe('hi')
  })

  it('uses English when storage reads are blocked without overwriting the saved value', () => {
    window.localStorage.setItem(key, 'mr')
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError')
    })
    render(<App />)
    expectLanguage('en')
    expect(read).toHaveBeenCalledWith(key)
    read.mockRestore()
    expect(window.localStorage.getItem(key)).toBe('mr')
    fireEvent.click(screen.getByRole('button', { name: 'हिन्दी' }))
    expectLanguage('hi')
  })

  it('keeps switching in memory when storage writes exceed quota', () => {
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError')
    })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'हिन्दी' }))
    expect(write).toHaveBeenCalledWith(key, 'hi')
    expectLanguage('hi')
    fireEvent.click(screen.getByRole('button', { name: 'मराठी' }))
    expectLanguage('mr')
  })

  it('still works when accessing the localStorage property itself throws', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError')
    })
    render(<App />)
    expectLanguage('en')
    fireEvent.click(screen.getByRole('button', { name: 'मराठी' }))
    expectLanguage('mr')
  })

  it('passes interpolation parameters through the active locale translator', () => {
    window.localStorage.setItem(key, 'hi')
    const { result } = renderHook(useI18n, { wrapper: I18nProvider })
    expect(result.current.t('rates.perKg', { price: 0 })).toBe('₹0/किलो')
  })
})
