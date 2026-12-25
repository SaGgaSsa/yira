import assert from 'node:assert/strict'
import test from 'node:test'
import { formatCompactTokens, getUsagePace } from './agentUsagePanel'

test('projects usage across elapsed reset windows', () => {
  const now = new Date(2026, 8, 28, 12).getTime()
  const reset = new Date(now + 150 * 60_000).toISOString()
  const pace = getUsagePace({ kind: 'fiveHour', usedPercent: 40, resetsAt: reset }, now)
  assert.equal(pace.elapsed, 0.5)
  assert.equal(pace.projection, 80)
})

test('formats compact tokens', () => {
  assert.equal(formatCompactTokens(1_200_000), '1.2 M')
  assert.equal(formatCompactTokens(450_000), '450 k')
})
