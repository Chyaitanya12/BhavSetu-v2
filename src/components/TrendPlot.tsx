import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts'
import { useI18n } from '../i18n/useI18n'
import type { TrendPoint } from '../types'

export type ChartPoint = Pick<TrendPoint, 'observedDate'> & Partial<TrendPoint>

export default function TrendPlot({ points, title }: { points: ChartPoint[], title: string }) {
  const { locale, t } = useI18n()
  const date = new Intl.DateTimeFormat(locale + '-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const tick = new Intl.NumberFormat(locale + '-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 })
  const dots = points.length === 7 ? { r: 3, strokeWidth: 2, fill: 'white' } : false
  return (
    <LineChart data={points} title={title} accessibilityLayer margin={{ top: 12, right: 10, left: 0, bottom: 0 }}>
      <CartesianGrid vertical={false} stroke="#e7e5e4" strokeDasharray="4 4" />
      <XAxis
        dataKey="observedDate" axisLine={false} tickLine={false} tickMargin={9} minTickGap={12}
        interval="preserveStartEnd" tick={{ fill: '#57534e', fontSize: 12 }}
        tickFormatter={value => date.format(new Date(value))}
      />
      <YAxis
        width={46} axisLine={false} tickLine={false} tick={{ fill: '#57534e', fontSize: 12 }}
        tickFormatter={value => tick.format(value)} domain={['auto', 'auto']}
      />
      <Tooltip
        isAnimationActive={false} cursor={{ stroke: '#78716c', strokeDasharray: '4 4' }}
        labelFormatter={label => typeof label === 'string' && label ? date.format(new Date(label)) : ''}
        formatter={value => typeof value === 'number' ? t('rates.perKg', { price: value }) : t('common.unavailable')}
        contentStyle={{ borderRadius: 12, fontSize: 13, borderColor: '#d6d3d1' }}
      />
      <Line
        dataKey="retailModal" name={t('rates.retail')} stroke="#047857"
        dot={dots} strokeWidth={2.5} connectNulls={false} isAnimationActive={false}
      />
      <Line
        dataKey="wholesaleModal" name={t('rates.wholesale')} stroke="#1d4ed8"
        dot={dots} strokeWidth={2.5} strokeDasharray="6 4" connectNulls={false} isAnimationActive={false}
      />
    </LineChart>
  )
}
