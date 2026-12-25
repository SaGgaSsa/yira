import assert from 'node:assert/strict'
import test from 'node:test'
import { DOMImplementation } from '@xmldom/xmldom'
import React from 'react'
import { initializeI18n } from '../i18n'

type AnyRecord = Record<PropertyKey, any>
type TestListener = (event: TestEvent) => void

const document = new DOMImplementation().createDocument(null, 'html', null) as any
const ElementClass = document.createElement('div').constructor
const elementPrototype = ElementClass.prototype as AnyRecord
const nodePrototype = Object.getPrototypeOf(elementPrototype) as AnyRecord
const documentPrototype = Object.getPrototypeOf(document) as AnyRecord
const listenerStore = Symbol('listeners')

function patchEventTarget(prototype: AnyRecord): void {
  prototype.addEventListener = function addEventListener(type: string, listener: TestListener): void {
    const listeners = this[listenerStore] ?? new Map<string, TestListener[]>()
    listeners.set(type, [...(listeners.get(type) ?? []), listener])
    this[listenerStore] = listeners
  }
  prototype.removeEventListener = function removeEventListener(type: string, listener: TestListener): void {
    const listeners = this[listenerStore]
    if (!listeners) return
    listeners.set(type, (listeners.get(type) ?? []).filter((entry: TestListener) => entry !== listener))
  }
  prototype.dispatchEvent = function dispatchEvent(event: TestEvent): boolean {
    event.target = this
    let currentTarget: AnyRecord | null = this
    while (currentTarget) {
      event.currentTarget = currentTarget
      for (const listener of currentTarget[listenerStore]?.get(event.type) ?? []) listener.call(currentTarget, event)
      if (!event.bubbles || event.cancelBubble) break
      currentTarget = currentTarget.parentNode ?? null
    }
    return !event.defaultPrevented
  }
}

patchEventTarget(elementPrototype)
patchEventTarget(nodePrototype)
patchEventTarget(documentPrototype)
patchEventTarget(globalThis as AnyRecord)

const originalCreateElement = document.createElement.bind(document)
document.createElement = ((tagName: string) => {
  const element = originalCreateElement(tagName) as AnyRecord
  element.style = {
    removeProperty: (property: string) => { delete element.style[property] },
    setProperty: (property: string, value: string) => { element.style[property] = value },
  }
  element.ownerDocument = document
  return element
}) as typeof document.createElement
document.documentElement.style = {}
document.defaultView = globalThis
document.activeElement = null
document.body = document.createElement('body')
document.documentElement.appendChild(document.body)

class TestEvent {
  type: string
  bubbles: boolean
  defaultPrevented = false
  cancelBubble = false
  target: AnyRecord | null = null
  currentTarget: AnyRecord | null = null

  constructor(type: string, init: AnyRecord = {}) {
    this.type = type
    this.bubbles = Boolean(init.bubbles)
    Object.assign(this, init)
  }

  preventDefault(): void {
    this.defaultPrevented = true
  }

  stopPropagation(): void {
    this.cancelBubble = true
  }
}

Object.defineProperty(globalThis, 'document', { value: document, configurable: true, writable: true })
Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true, writable: true })
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node' }, configurable: true, writable: true })
Object.assign(globalThis, {
  Element: ElementClass,
  Event: TestEvent,
  HTMLElement: ElementClass,
  HTMLIFrameElement: class {},
  Node: nodePrototype.constructor,
  SVGElement: ElementClass,
  Text: document.createTextNode('text').constructor,
  requestAnimationFrame: () => 0,
})

await initializeI18n('en')
const ReactDOM = await import('react-dom/client')
const { AppDialogHost, cancelAppDialog, requestConfirm, requestPrompt } = await import('./AppDialogHost')

async function flushReact(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20))
  // On a busy machine the timer can fire before React's queued setImmediate work, so let that run too.
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve))
}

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

async function click(label: string): Promise<void> {
  const button = Array.from(document.body.getElementsByTagName('button') as ArrayLike<AnyRecord>)
    .find((entry) => entry.textContent === label)
  assert.ok(button, `missing button ${label}`)
  button.dispatchEvent(new TestEvent('click', { bubbles: true, button: 0 }))
  await flushReact()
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
