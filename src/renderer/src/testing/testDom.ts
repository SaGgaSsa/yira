import { DOMImplementation } from '@xmldom/xmldom'

// A DOM over @xmldom with just enough of the browser for React to render in Node.
// Only tests import this file.

type AnyRecord = Record<PropertyKey, any>
type TestListener = (event: TestEvent) => void

export class TestEvent {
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

/** Sets the DOM globals. Call it before importing react-dom. */
export function installTestDom(): any {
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
        // As in the browser, events that leave the document reach the window.
        currentTarget = currentTarget.parentNode ?? (currentTarget === document ? globalThis : null)
      }
      return !event.defaultPrevented
    }
  }

  patchEventTarget(elementPrototype)
  patchEventTarget(nodePrototype)
  patchEventTarget(documentPrototype)
  patchEventTarget(globalThis as AnyRecord)

  nodePrototype.contains = function contains(other: AnyRecord | null): boolean {
    for (let node = other; node; node = node.parentNode) if (node === this) return true
    return false
  }

  const originalCreateElement = document.createElement.bind(document)
  document.createElement = ((tagName: string) => {
    const element = originalCreateElement(tagName) as AnyRecord
    element.style = {
      removeProperty: (property: string) => { delete element.style[property] },
      setProperty: (property: string, value: string) => { element.style[property] = value },
    }
    element.ownerDocument = document
    element.focus = () => {}
    return element
  }) as typeof document.createElement
  document.documentElement.style = {}
  document.defaultView = globalThis
  document.activeElement = null
  // React only listens for `input` events when the document says it has them.
  document.oninput = null
  document.body = document.createElement('body')
  document.documentElement.appendChild(document.body)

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

  return document
}

export async function flushReact(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20))
  // On a busy machine the timer can fire before React's queued setImmediate work, so let that run too.
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve))
}

/** Clicks the button whose whole text is `label`. */
export async function clickButton(label: string): Promise<void> {
  const buttons = (globalThis as AnyRecord).document.body.getElementsByTagName('button') as ArrayLike<AnyRecord>
  const button = Array.from(buttons).find((entry) => entry.textContent === label)
  if (!button) throw new Error(`missing button ${label}`)
  button.dispatchEvent(new TestEvent('click', { bubbles: true, button: 0 }))
  await flushReact()
}

/** Types into the only text field on screen, the way React hears it. */
export async function typeInput(value: string): Promise<void> {
  const input = (globalThis as AnyRecord).document.body.getElementsByTagName('input')[0] as AnyRecord | undefined
  if (!input) throw new Error('missing input')
  // @xmldom keeps `type` as an attribute only, and React reads the property to recognise a text field.
  input.type = input.getAttribute('type') || 'text'
  input.value = value
  input.dispatchEvent(new TestEvent('input', { bubbles: true }))
  await flushReact()
}

export async function pressKey(key: string): Promise<void> {
  ;(globalThis as AnyRecord).dispatchEvent(new TestEvent('keydown', { key }))
  await flushReact()
}

/** Like `flushReact` without the timer, for tests that control `setTimeout`. */
export async function settleReact(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve))
}
