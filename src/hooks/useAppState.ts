import { useState } from 'react'
import { mergeData } from '../lib/managedData'
import { createAppState, loadAppState, resetDemoState, saveAppState, type AppState } from '../lib/storage'
import type { TranslationKey } from '../i18n'

export function useAppState() {
  const [initial] = useState(() => loadAppState())
  const [state, setState] = useState(initial.state)
  const [revision, setRevision] = useState(initial.status === 'ok' ? initial.state.updatedAt : null)
  const [notice, setNotice] = useState<TranslationKey | null>(
    initial.status === 'ok' || initial.status === 'empty' ? null : `manage.${initial.status}`,
  )
  const [generation, setGeneration] = useState(0)

  function save(next: AppState): TranslationKey {
    const stored = loadAppState()
    if (stored.status === 'corrupted' || stored.status === 'unsupported_version' || stored.status === 'storage_unavailable') {
      setState(next)
      setNotice(`manage.${stored.status}`)
      return `manage.${stored.status}`
    }
    if ((stored.status === 'ok' ? stored.state.updatedAt : null) !== revision) return 'manage.conflict'
    const result = saveAppState(next)
    if (!result.ok) {
      if (result.errorCode !== 'invalid_state') setState(next)
      setNotice(`manage.${result.errorCode}`)
      return `manage.${result.errorCode}`
    }
    setRevision(result.state.updatedAt)
    setState(result.state)
    setNotice(null)
    return 'manage.saved'
  }

  function reset() {
    if (!resetDemoState().ok) {
      setNotice('manage.resetError')
      return
    }
    setState(createAppState())
    setRevision(null)
    setGeneration(n => n + 1)
    setNotice('manage.resetDone')
  }

  return { state, ...mergeData(state), save, reset, generation, notice, dismiss: () => setNotice(null) }
}

export type AppData = ReturnType<typeof useAppState>
