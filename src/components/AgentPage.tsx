import { useEffect, useRef, useState } from 'react'
import { Activity, Play, ShieldCheck } from 'lucide-react'
import { useI18n } from '../i18n/useI18n'
import { commodities, markets } from '../lib/managedData'
import {
  approveRun, rejectRun, runAgent, ByoError, type ByoErrorCode, type AgentEvent, type AgentRunRequest,
  type AuditorVerdict, type RunTrace,
} from '../lib/agents'
import { LanguageToggle } from './LanguageToggle'

const panel = 'min-w-0 space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs'
const field = 'mt-1 block min-h-11 w-full rounded-xl border border-stone-300 bg-white p-3 font-normal focus:outline-emerald-800'
const button = 'min-h-11 cursor-pointer rounded-xl px-5 font-semibold disabled:cursor-not-allowed disabled:opacity-50'
const primary = button + ' bg-emerald-800 text-white hover:bg-emerald-900'
const row = 'flex items-center justify-between gap-3 py-2'
const rules = [
  ['schema', 'schema'], ['data-source', 'source'], ['known-market', 'knownMarket'],
  ['known-commodity', 'knownCommodity'], ['bounds', 'bounds'], ['grounding', 'grounding'],
  ['freshness', 'freshness'],
] as const

function Audit({ auditor }: { auditor: AuditorVerdict }) {
  const { t } = useI18n()
  return <section>
    <h3 className={row + ' font-bold'}>
      {t('agent.auditor')}
      <span className={auditor.verdict === 'PASS' ? 'text-emerald-800' : 'text-red-800'}>
        {t(`agent.${auditor.verdict}`)}
      </span>
    </h3>
    <ul className="grid gap-x-6 text-sm sm:grid-cols-2">
      {auditor.checks.map(check => {
        const key = rules.find(([id]) => id === check.ruleId)?.[1]
        return <li key={check.ruleId} className="border-t border-stone-100">
          <div className={row}>
            {key ? t(`agent.${key}`) : check.ruleId}
            <strong className={check.passed ? 'text-emerald-800' : 'text-red-800'}>
              {t(check.passed ? 'agent.PASS' : 'agent.REJECT')}
            </strong>
          </div>
          {!check.passed && <p className="mb-2 rounded-lg bg-red-50 p-3 text-red-900">
            {key ? t(`agent.${key}Fix`) : t('agent.error')}
          </p>}
        </li>
      })}
    </ul>
  </section>
}

function Trace({ events, trace }: { events: AgentEvent[], trace?: RunTrace }) {
  const { t } = useI18n()
  const ms = (time: number) => t('agent.ms', { time: time.toFixed(2) })
  const planned = events.find(e => e.type === 'planned')
  const results = events.filter(e => e.type === 'step')
  const audit = events.find(e => e.type === 'audited')
  return <section className={panel} aria-live="polite">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <Activity size={20} aria-hidden />{t('agent.trace')}
      </h2>
      {trace && <span className="text-sm tabular-nums">{t('agent.total')} {ms(trace.latencyMs)}</span>}
    </div>
    {!planned ? <p className="rounded-xl bg-stone-50 p-5 text-stone-600">{t('agent.empty')}</p> :
      <>
        <div className={row + ' rounded-xl bg-emerald-50 px-3 text-emerald-950'}>
          <h3 className="font-bold">{t('agent.planner')}</h3>
          {t('agent.steps', { count: planned.plan.steps.length })}
        </div>
        <section>
          <h3 className="mb-2 font-bold">{t('agent.runner')}</h3>
          <ol className="divide-y divide-stone-100 text-sm tabular-nums">
            {planned.plan.steps.map(({ tool }, i) => {
              const result = results[i]?.result
              return <li key={tool} className={row}>
                <span className="flex-1">{t(`agent.${tool}`)}</span>
                {result && <>
                  <span className="text-stone-600">{result.payload
                    ? t('agent.rows', { count: result.payload.rows.length }) : t('agent.REJECT')}</span>
                  <span className="min-w-20 text-right font-mono">{ms(result.latencyMs)}</span>
                </>}
              </li>
            })}
          </ol>
        </section>
        {audit && <>
          <p className="rounded-xl bg-stone-100 p-3 text-sm">{audit.proposal.count === null ? t('agent.invalidClaim') : t('agent.claim', { count: audit.proposal.count })}</p>
          <Audit auditor={audit.auditor} />
        </>}
      </>}
  </section>
}

export function AgentPage() {
  const { locale, t } = useI18n()
  const [goal, setGoal] = useState('')
  const [events, setEvents] = useState<AgentEvent[]>([])
  const [trace, setTrace] = useState<RunTrace>()
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<ByoErrorCode | 'error'>()
  const [remote, setRemote] = useState(false)
  const [apiKey, setApiKey] = useState('')
  const active = useRef<AbortController | null>(null)

  function clearKey() {
    if (active.current) setEvents([])
    active.current?.abort()
    active.current = null
    setApiKey('')
    setRunning(false)
    setError(undefined)
  }

  useEffect(() => () => {
    active.current?.abort()
    setApiKey('')
  }, [])

  const blocked = trace?.auditor.verdict === 'REJECT'
  const disabled = blocked || trace?.approvalStatus !== 'pending' || !!error

  async function start(form: FormData) {
    const controller = new AbortController()
    active.current = controller
    const scope = {
      goal,
      marketId: form.get('marketId')?.toString() || undefined,
      commodityId: form.get('commodityId')?.toString() || undefined,
    }
    const request: AgentRunRequest = remote
      ? { ...scope, mode: 'byo_llm', model: String(form.get('model')).trim() }
      : { ...scope, mode: 'deterministic', simulateAuditFailure: form.has('simulateAuditFailure') }
    setError(undefined)
    setTrace(undefined)
    setEvents([])
    setRunning(true)
    try {
      const result = await runAgent(request, async event => {
        if (controller.signal.aborted) throw new ByoError('cancelled')
        if (event.type === 'pending') return
        setEvents(previous => [...previous, event])
        // Let the browser paint each stage before the next synchronous tool.
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      }, remote ? { apiKey, baseUrl: String(form.get('baseUrl')).trim(), signal: controller.signal } : undefined)
      if (!controller.signal.aborted) setTrace(result)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof ByoError ? cause.code : 'error')
    } finally {
      if (active.current === controller) {
        active.current = null
        setRunning(false)
      }
    }
  }

  function decide(action: typeof approveRun) {
    if (!trace || disabled) return
    try {
      setTrace(action(trace))
    } catch {
      setError('error')
    }
  }

  return <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
    <header className="mb-6 flex flex-wrap-reverse items-center justify-between gap-4">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('agent.title')}</h1>
      <div className="w-48 text-sm"><LanguageToggle /></div>
    </header>
    <div className="grid items-start gap-5 lg:grid-cols-[2fr_3fr]">
      <form className={panel} onSubmit={event => {
        event.preventDefault()
        if (!running && goal.trim()) void start(new FormData(event.currentTarget))
      }}>
        <fieldset className="space-y-2 text-sm">
          <legend className="font-semibold">{t('agent.mode')}</legend>
          {(['local', 'byo'] as const).map(mode => (
            <label key={mode} className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 p-3 has-checked:bg-emerald-50">
              <input type="radio" name="mode" value={mode} checked={remote === (mode === 'byo')}
                className="accent-emerald-800" onChange={() => {
                  clearKey()
                  setEvents([])
                  setTrace(undefined)
                  setRemote(mode === 'byo')
                }} />
              {t(`agent.${mode}`)}
            </label>
          ))}
        </fieldset>
        {remote && <div className="space-y-3 text-sm">
          <p className="rounded-xl bg-amber-50 p-3 text-amber-950">{t('agent.privacy')}</p>
          <label className="block">{t('agent.baseUrl')}
            <input className={field} name="baseUrl" type="url" required disabled={running}
              defaultValue="https://api.openai.com/v1" onChange={clearKey} />
          </label>
          <label className="block">{t('agent.model')}
            <input className={field} name="model" required disabled={running} defaultValue="gpt-4o-mini" />
          </label>
          <label className="block">{t('agent.key')}
            <input className={field} type="password" autoComplete="off" spellCheck={false}
              disabled={running} value={apiKey} onChange={event => setApiKey(event.target.value)} />
          </label>
          <button type="button" className={button + ' border border-stone-300'} onClick={clearKey}>
            {t('agent.clearKey')}
          </button>
          {running && <button type="button" className={button} onClick={clearKey}>{t('common.cancel')}</button>}
        </div>}
        <fieldset disabled={running} className="min-w-0 space-y-4 text-sm font-semibold">
          <label className="block">{t('agent.goal')}
            <textarea required rows={3} className={field} value={goal} aria-describedby="goal-hint"
              onChange={event => setGoal(event.target.value)} />
          </label>
          <p id="goal-hint" className="font-normal text-stone-600">{t('agent.hint')}</p>
          {([['market', markets, 'allMarkets'], ['commodity', commodities, 'allCommodities']] as const)
            .map(([key, items, all]) => <label className="block" key={key}>{t(`agent.${key}`)}
              <select name={key + 'Id'} className={field}>
                <option value="">{t(`agent.${all}`)}</option>
                {items.map(item => <option key={item.id} value={item.id}>{item.name[locale]}</option>)}
              </select>
            </label>)}
          {remote ? <p>{t('agent.simulationNote')}</p> : <label className="flex min-h-11 items-center gap-3 rounded-xl bg-amber-50 px-3 text-amber-950">
            <input type="checkbox" className="size-4 accent-amber-800" name="simulateAuditFailure" />
            {t('agent.simulate')}
          </label>}
          <button disabled={!goal.trim() || running} className={primary + ' flex w-full items-center justify-center gap-2'}>
            <Play size={16} aria-hidden />{t(running ? 'agent.running' : 'agent.run')}
          </button>
        </fieldset>
        <p className="flex gap-2 text-sm text-stone-600">
          <ShieldCheck className="shrink-0" size={18} aria-hidden />{t('agent.safe')}
        </p>
      </form>
      <div className="min-w-0 space-y-5">
        <Trace events={events} trace={trace} />
        {error && <p role="alert" className="text-red-800">{t(`agent.${error}`)}</p>}
        {trace && <section className={panel}>
          <h2 className="font-bold">{t('agent.review')}</h2>
          <p className="break-words text-sm">{trace.request.goal}</p>
          <p role="status" className="font-semibold">
            {blocked ? t('agent.blocked') : t(`agent.${trace.approvalStatus}`)}
          </p>
          <div className="flex flex-wrap gap-3">
            <button disabled={disabled} className={primary} onClick={() => decide(approveRun)}>{t('agent.approve')}</button>
            <button disabled={disabled} className={button + ' border border-red-200 text-red-800'}
              onClick={() => decide(rejectRun)}>{t('agent.reject')}</button>
          </div>
          <details>
            <summary className="cursor-pointer py-2 font-semibold text-emerald-900">{t('agent.json')}</summary>
            <pre className="max-h-96 overflow-auto rounded-xl bg-stone-950 p-4 text-xs text-white">{JSON.stringify(trace, null, 2)}</pre>
          </details>
        </section>}
      </div>
    </div>
  </main>
}
