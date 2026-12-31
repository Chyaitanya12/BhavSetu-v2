import trendSeed from '../../../data/trends-demo.json'
import { commodities, markets, mergeData } from '../managedData'
import { TrendsDemoSchema } from '../schemas'
import { loadAppState } from '../storage'
import { selectTrendSeries } from '../trends'
import { ToolResultSchema, ToolStepSchema, type ToolResult, type ToolStep } from './types'

const trends = TrendsDemoSchema.parse(trendSeed)

// Pin one validated snapshot so local edits between events cannot change the audit.
export function createToolRunner() {
  const { state, status } = loadAppState()
  const { rates } = mergeData(state)

  function read({ tool, marketId, commodityId }: ToolStep) {
    const matches = (row: { marketId: string, commodityId: string }) =>
      (!marketId || row.marketId === marketId) && (!commodityId || row.commodityId === commodityId)
    switch (tool) {
      case 'markets': return { tool, rows: markets.filter(m => !marketId || m.id === marketId) }
      case 'commodities': return { tool, rows: commodities.filter(c => !commodityId || c.id === commodityId) }
      case 'prices': return { tool, rows: rates.filter(matches) }
      case 'anomalies': return {
        tool, rows: state.communityReports.filter(r => r.isOutlier && matches(r.proposedRate)),
      }
      case 'trends': return {
        tool, isSyntheticDemo: trends.isSyntheticDemo, verificationStatus: trends.verificationStatus,
        currency: trends.currency, unit: trends.unit,
        rows: trends.series.filter(matches).map(({ marketId, commodityId }) => ({
          marketId, commodityId, points: selectTrendSeries(trends, { marketId, commodityId, range: 7 }).points,
        })),
      }
    }
  }

  function run(input: unknown): ToolResult {
    const step = ToolStepSchema.parse(input)
    const startedAt = new Date().toISOString()
    const start = performance.now()
    const result = ToolResultSchema.shape.payload.safeParse(read(step))
    return ToolResultSchema.parse({
      step, startedAt, endedAt: new Date().toISOString(), latencyMs: performance.now() - start,
      payload: result.success ? result.data : null,
      errors: result.success ? [] : result.error.issues.map(issue => issue.message),
    })
  }
  return { run, status }
}
export type ToolRunner = ReturnType<typeof createToolRunner>
