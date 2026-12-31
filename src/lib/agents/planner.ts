import { AgentRunRequestSchema, ExecutionPlanSchema, type ToolStep } from './types'

export function planRun(input: unknown) {
  const { goal, marketId, commodityId } = AgentRunRequestSchema.parse(input)
  const tools: ToolStep['tool'][] = ['markets', 'commodities', 'prices']
  if (/anomal|outlier|deviation|spike|report/i.test(goal)) tools.push('anomalies')
  if (/trend|history|weekly|7.day/i.test(goal)) tools.push('trends')
  return ExecutionPlanSchema.parse({ steps: tools.map(tool => ({ tool, marketId, commodityId })) })
}
