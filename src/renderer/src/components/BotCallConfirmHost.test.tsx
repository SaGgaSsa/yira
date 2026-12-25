import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import type { BotCallConfirmRequest } from '@shared/bots'
import { i18n, initializeI18n } from '../i18n'
import { clickButton, flushReact, installTestDom } from '../testing/testDom'

const document = installTestDom()

const responses: Array<[string, boolean]> = []
let emitRequest: ((request: BotCallConfirmRequest) => void) | undefined
Object.assign(globalThis, {
  electron: {
    bots: {
      onCallConfirmRequest: (callback: (request: BotCallConfirmRequest) => void) => {
        emitRequest = callback
        return () => { emitRequest = undefined }
      },
      respondCallConfirm: async (requestId: string, allowed: boolean) => {
        responses.push([requestId, allowed])
        return true
      },
    },
  },
})

await initializeI18n('en')
const ReactDOM = await import('react-dom/client')
const { BotCallConfirmHost } = await import('./BotCallConfirmHost')

const root = ReactDOM.createRoot(document.createElement('div') as HTMLElement)
root.render(React.createElement(BotCallConfirmHost))
await flushReact()

test.after(async () => {
  root.unmount()
  await flushReact()
})

function request(requestId: string, prompt: string): BotCallConfirmRequest {
  return { requestId, workspaceId: 'one', callerName: 'Planner', targetName: 'Builder', prompt }
}

function dialogText(): string {
  return document.body.textContent ?? ''
}

test('answers queued requests one at a time, each with its own requestId', async () => {
  assert.ok(emitRequest)
  emitRequest(request('first', 'Run the build'))
  emitRequest(request('second', 'Run the tests'))
  await flushReact()
  assert.match(dialogText(), /Run the build/)
  assert.doesNotMatch(dialogText(), /Run the tests/)

  await clickButton(i18n.t('bots.callConfirmAllow'))
  assert.match(dialogText(), /Run the tests/)
  assert.doesNotMatch(dialogText(), /Run the build/)

  await clickButton(i18n.t('bots.callConfirmDecline'))
  assert.equal(dialogText(), '')
  assert.deepEqual(responses, [['first', true], ['second', false]])
})
