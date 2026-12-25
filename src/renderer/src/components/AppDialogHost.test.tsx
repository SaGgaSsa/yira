import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { initializeI18n } from '../i18n'
import { clickButton as click, flushReact, installTestDom, TestEvent } from '../testing/testDom'

type AnyRecord = Record<PropertyKey, any>

const document = installTestDom()

await initializeI18n('en')
const ReactDOM = await import('react-dom/client')
const { AppDialogHost, cancelAppDialog, requestConfirm, requestPrompt } = await import('./AppDialogHost')

const root = ReactDOM.createRoot(document.createElement('div') as HTMLElement)
root.render(React.createElement(AppDialogHost))
await flushReact()

test.after(async () => {
  root.unmount()
  await flushReact()
})

function dialogText(): string {
  return document.body.textContent ?? ''
}

async function pressKey(key: string): Promise<void> {
  ;(globalThis as AnyRecord).dispatchEvent(new TestEvent('keydown', { key }))
  await flushReact()
}

/** Reports 'pending' for a promise that has not settled. */
function outcome<T>(promise: Promise<T>): Promise<T | 'pending'> {
  return Promise.race([promise, new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 20))])
}

const confirmRequest = { title: 'Delete tile', message: 'This cannot be undone', confirmLabel: 'Delete', cancelLabel: 'Keep' }

test('resolves a confirmation with true when confirmed and false when cancelled', async () => {
  for (const [label, expected] of [['Delete', true], ['Keep', false]] as const) {
    const result = requestConfirm(confirmRequest)
    await flushReact()
    assert.match(dialogText(), /Delete tile/)

    await click(label)
    assert.equal(await outcome(result), expected)
    assert.equal(dialogText(), '')
  }

  const escaped = requestConfirm(confirmRequest)
  await flushReact()
  await pressKey('Escape')
  assert.equal(await outcome(escaped), false)
})

test('resolves a prompt with its value when confirmed and null when cancelled', async () => {
  const request = { title: 'Rename', defaultValue: 'alpha', confirmLabel: 'Save', cancelLabel: 'Keep' }

  const confirmed = requestPrompt(request)
  await flushReact()
  await click('Save')
  assert.equal(await outcome(confirmed), 'alpha')
  assert.equal(dialogText(), '')

  const cancelled = requestPrompt(request)
  await flushReact()
  await click('Keep')
  assert.equal(await outcome(cancelled), null)
})

test('keeps an empty prompt open, unless an empty value is what it requires', async () => {
  const empty = requestPrompt({ title: 'Name it' })
  await flushReact()
  await pressKey('Enter')
  assert.equal(await outcome(empty), 'pending')
  assert.match(dialogText(), /Name it/)
  await pressKey('Escape')
  assert.equal(await outcome(empty), null)

  const requiredEmpty = requestPrompt({ title: 'Leave it blank', requiredValue: '' })
  await flushReact()
  await pressKey('Enter')
  assert.equal(await outcome(requiredEmpty), '')
})

test('cancels the open dialog from outside the host and ignores calls without one', async () => {
  const confirmation = requestConfirm(confirmRequest)
  await flushReact()
  cancelAppDialog()
  await flushReact()
  assert.equal(await outcome(confirmation), false)
  assert.equal(dialogText(), '')

  const prompt = requestPrompt({ title: 'Rename' })
  cancelAppDialog()
  assert.equal(await outcome(prompt), null)

  cancelAppDialog()
  await flushReact()
  assert.equal(dialogText(), '')
})

test('replaces the open dialog and leaves the replaced promise unsettled', async () => {
  const first = requestConfirm(confirmRequest)
  await flushReact()
  const second = requestPrompt({ title: 'Rename', defaultValue: 'beta', confirmLabel: 'Save' })
  await flushReact()

  assert.doesNotMatch(dialogText(), /Delete tile/)
  await click('Save')
  assert.equal(await outcome(second), 'beta')
  assert.equal(await outcome(first), 'pending')
  assert.equal(dialogText(), '')
})
