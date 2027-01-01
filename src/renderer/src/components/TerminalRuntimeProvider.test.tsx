import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { DOMImplementation } from '@xmldom/xmldom'
import React from 'react'
import type { FileTileOpenOptions, TerminalCreateOptions } from '@shared/types'
import type { TerminalSessionIdentity, TerminalSessionTarget } from '@shared/terminalSessionIdentity'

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
  element.getBoundingClientRect = () => ({
    bottom: 1000,
    height: 1000,
    left: 0,
    right: 1000,
    top: 0,
    width: 1000,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  })
  return element
}) as typeof document.createElement

const originalCreateElementNS = document.createElementNS.bind(document)
document.createElementNS = ((namespace: string, tagName: string) => {
  const element = originalCreateElementNS(namespace, tagName) as AnyRecord
  element.style = {}
  element.ownerDocument = document
  return element
}) as typeof document.createElementNS
document.documentElement.style = {}
document.defaultView = globalThis
document.activeElement = null
document.hasFocus = () => true
document.elementFromPoint = () => null

class TestEvent {
  type: string
  bubbles: boolean
  cancelable: boolean
  defaultPrevented = false
  cancelBubble = false
  target: AnyRecord | null = null
  currentTarget: AnyRecord | null = null

  constructor(type: string, init: AnyRecord = {}) {
    this.type = type
    this.bubbles = Boolean(init.bubbles)
    this.cancelable = Boolean(init.cancelable)
    Object.assign(this, init)
  }

  preventDefault(): void {
    this.defaultPrevented = true
  }

  stopPropagation(): void {
    this.cancelBubble = true
  }

  stopImmediatePropagation(): void {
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
  MutationObserver: class {
    observe(): void {}
    disconnect(): void {}
  },
  Node: nodePrototype.constructor,
  SVGElement: ElementClass,
  Text: document.createTextNode('text').constructor,
})

const require = createRequire(import.meta.url)
const cssExtensions = require.extensions as Record<string, (module: NodeModule, filename: string) => void>
cssExtensions['.css'] = () => {}
// tsx compiles required TypeScript files to CommonJS, so mocks placed in require.cache apply.
const loadModule = require as <T>(id: string) => T

class FakeTerminal {
  readonly rows = 24
  readonly textarea: AnyRecord | null = null
  readonly options: AnyRecord = {}
  readonly parser = { registerOscHandler: () => ({ dispose: () => {} }) }
  readonly writes: string[] = []
  readonly addons: unknown[] = []
  readonly linkProviders: unknown[] = []
  readonly unicode = { activeVersion: '6' }
  buffer: AnyRecord = { active: { getLine: () => undefined } }
  private dataListener: ((data: string) => void) | undefined
  private titleListener: ((title: string) => void) | undefined

  constructor(_options?: AnyRecord) {}

  loadAddon(addon: unknown): void {
    this.addons.push(addon)
  }

  open(root: AnyRecord): void {
    const xterm = document.createElement('div') as AnyRecord
    xterm.className = 'xterm'
    root.appendChild(xterm)
  }

  write(data: string, callback?: () => void): void {
    this.writes.push(data)
    callback?.()
  }

  refresh(_start: number, _end: number): void {}
  dispose(): void {}
  focus(): void {}
  hasSelection(): boolean { return false }
  getSelection(): string { return '' }
  selectAll(): void {}
  paste(_data: string): void {}
  attachCustomKeyEventHandler(_handler: (event: AnyRecord) => boolean): void {}
  registerLinkProvider(provider: unknown): { dispose: () => void } {
    this.linkProviders.push(provider)
    return {
      dispose: () => {
        const index = this.linkProviders.indexOf(provider)
        if (index >= 0) this.linkProviders.splice(index, 1)
      },
    }
  }
  onData(listener: (data: string) => void): { dispose: () => void } {
    this.dataListener = listener
    return { dispose: () => { this.dataListener = undefined } }
  }
  onTitleChange(listener: (title: string) => void): { dispose: () => void } {
    this.titleListener = listener
    return { dispose: () => { this.titleListener = undefined } }
  }
}

class FakeFitAddon {
  fit(): void {}
  proposeDimensions(): undefined { return undefined }
}

class FakeWebLinksAddon {
  readonly activate: (event: AnyRecord, url: string) => void
  readonly options: AnyRecord

  constructor(activate: (event: AnyRecord, url: string) => void, options: AnyRecord) {
    this.activate = activate
    this.options = options
  }
}

class FakeUnicode11Addon {}

class FakeSearchAddon {}

const xtermModule = require.resolve('@xterm/xterm')
const fitModule = require.resolve('@xterm/addon-fit')
const linksModule = require.resolve('@xterm/addon-web-links')
const unicode11Module = require.resolve('@xterm/addon-unicode11')
const searchModule = require.resolve('@xterm/addon-search')
require.cache[xtermModule] = { exports: { Terminal: FakeTerminal }, filename: xtermModule, id: xtermModule, loaded: true } as NodeModule
require.cache[fitModule] = { exports: { FitAddon: FakeFitAddon }, filename: fitModule, id: fitModule, loaded: true } as NodeModule
require.cache[linksModule] = { exports: { WebLinksAddon: FakeWebLinksAddon }, filename: linksModule, id: linksModule, loaded: true } as NodeModule
require.cache[searchModule] = { exports: { SearchAddon: FakeSearchAddon }, filename: searchModule, id: searchModule, loaded: true } as NodeModule
require.cache[unicode11Module] = { exports: { Unicode11Addon: FakeUnicode11Addon }, filename: unicode11Module, id: unicode11Module, loaded: true } as NodeModule

const ReactDOM = await import('react-dom/client')
const {
  TerminalRuntimeProvider,
  useTerminalRuntimeApi,
  useTerminalRuntimeContext,
} = loadModule<typeof import('./TerminalRuntimeProvider')>('./TerminalRuntimeProvider.tsx')
const { TerminalRuntimeRegistry } = loadModule<typeof import('../utils/terminalRuntimeRegistry')>('../utils/terminalRuntimeRegistry.ts')
const { useCanvasStore } = loadModule<typeof import('../store/canvasStore')>('../store/canvasStore.ts')

const target: TerminalSessionTarget = { workspaceId: 'workspace-hidden', tileId: 'tile-terminal' }
const createOptions: TerminalCreateOptions = { shellProfileId: 'bash' }
const viewOptions = {
  visible: false,
  edgeToEdge: false,
  autoFocus: false,
  fontSize: 14,
  fontFamily: "'IBM Plex Mono', 'JetBrains Mono', 'Consolas', monospace",
  themeId: 'yira-default' as const,
  notificationsMuted: false,
  workspaceRootPath: '',
  onFocus: () => {},
}

async function flushReact(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20))
  // On a busy machine the timer can fire before React's queued setImmediate work, so let that run too.
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve))
}

function renderProvider(
  registry: InstanceType<typeof TerminalRuntimeRegistry<any>>,
  probe: () => React.ReactElement,
  outputWindowOverrides?: { recentOutputWindowMs?: number; recentOutputPruneIntervalMs?: number },
): { root: AnyRecord; container: AnyRecord } {
  const container = document.createElement('div') as AnyRecord
  const root = ReactDOM.createRoot(container as HTMLElement)
  root.render(React.createElement(TerminalRuntimeProvider, { registry, children: probe(), ...outputWindowOverrides }))
  return { root, container }
}

function createTerminalBridge() {
  return {
    create: async (requestedTarget: TerminalSessionTarget) => ({
      cols: 80,
      rows: 24,
      buffer: '',
      identity: { ...requestedTarget, generation: 1 },
    }),
    attach: async (identity: TerminalSessionIdentity) => ({
      cols: 80,
      rows: 24,
      buffer: '',
      identity,
    }),
    write: async () => {},
    resize: async () => {},
    detach: async () => {},
    destroy: async () => {},
    acknowledgeAgentAlert: async () => {},
    ackData: () => {},
    onData: (_identity: TerminalSessionIdentity, _callback: (data: string) => void) => () => {},
    onExit: (_identity: TerminalSessionIdentity, _callback: (event: AnyRecord) => void) => () => {},
    onAgentAlert: (_tileId: string, _callback: () => void) => () => {},
  }
}

function getWebLinksAddon(terminal: FakeTerminal): FakeWebLinksAddon {
  const addon = terminal.addons.find((candidate) => candidate instanceof FakeWebLinksAddon)
  assert.ok(addon)
  return addon as FakeWebLinksAddon
}

function createMarkdownLine(text: string): AnyRecord {
  const cells = Array.from(text, (chars) => ({
    getChars: () => chars,
    getWidth: () => 1,
  }))
  return {
    length: cells.length,
    translateToString: () => text,
    getCell: (column: number) => cells[column],
  }
}

function getRegisteredLinks(terminal: FakeTerminal): AnyRecord[] {
  assert.equal(terminal.linkProviders.length, 1)
  const provider = terminal.linkProviders[0] as AnyRecord
  let links: AnyRecord[] = []
  provider.provideLinks(1, (nextLinks: AnyRecord[]) => {
    links = nextLinks
  })
  return links
}

test('configures a connected parking root for the injected registry', async () => {
  const registry = new TerminalRuntimeRegistry<any>()
  let parkingRoot: AnyRecord | null = null
  const setParkingRoot = registry.setParkingRoot.bind(registry)
  registry.setParkingRoot = (root: HTMLElement | null) => {
    parkingRoot = root as AnyRecord | null
    setParkingRoot(root)
  }
  const { root, container } = renderProvider(registry, () => React.createElement('span'))
  await flushReact()

  assert.ok(parkingRoot)
  const observedParkingRoot = parkingRoot as AnyRecord
  assert.equal(observedParkingRoot.parentNode, container)
  assert.equal(observedParkingRoot.style.width, '1px')
  assert.equal(observedParkingRoot.style.height, '1px')
  assert.equal(observedParkingRoot.style.display, undefined)
  root.unmount()
  await flushReact()
})
test('provider disposal detaches runtimes without destroying their PTYs', async () => {
  const registry = new TerminalRuntimeRegistry<any>()
  const disposeCalls: boolean[] = []
  const runtime = {
    target,
    park: () => {},
    dispose: async (destroyPty: boolean) => { disposeCalls.push(destroyPty) },
  }
  await registry.acquire(target, async () => runtime)
  const { root } = renderProvider(registry, () => React.createElement('span'))
  await flushReact()

  root.unmount()
  await flushReact()
  assert.deepEqual(disposeCalls, [false])
})

test('rerender keeps the initial registry and does not create a runtime on mount', async () => {
  const firstRegistry = new TerminalRuntimeRegistry<any>()
  const secondRegistry = new TerminalRuntimeRegistry<any>()
  let currentContext: AnyRecord | null = null
  const bridge = {
    create: async () => { throw new Error('create must not run during provider mount') },
  }
  ;(globalThis as AnyRecord).window.electron = { terminal: bridge }

  const container = document.createElement('div') as AnyRecord
  const root = ReactDOM.createRoot(container as HTMLElement)
  const Probe = (): React.ReactElement => {
    currentContext = useTerminalRuntimeContext() as AnyRecord
    return React.createElement('span')
  }
  root.render(React.createElement(TerminalRuntimeProvider, { registry: firstRegistry, children: React.createElement(Probe) }))
  await flushReact()
  const firstContext = currentContext as AnyRecord | null
  assert.ok(firstContext)
  assert.equal(firstContext.registry, firstRegistry)

  root.render(React.createElement(TerminalRuntimeProvider, { registry: secondRegistry, children: React.createElement(Probe) }))
  await flushReact()
  const secondContext = currentContext as AnyRecord | null
  assert.ok(secondContext)
  assert.equal(secondContext.registry, firstRegistry)
  root.unmount()
  await flushReact()
})

test('opens web links through the shell only on a primary activation', async () => {
  const registry = new TerminalRuntimeRegistry<any>()
  const bridge = createTerminalBridge()
  const openedUrls: string[] = []
  const previousElectron = (globalThis as AnyRecord).window.electron
  let root: AnyRecord | undefined
  let runtime: AnyRecord | undefined
  ;(globalThis as AnyRecord).window.electron = {
    terminal: bridge,
    shell: {
      openExternal: async (url: string) => {
        openedUrls.push(url)
      },
    },
    clipboard: { writeText: async () => {} },
  }

  let currentContext: AnyRecord | null = null
  const Probe = (): React.ReactElement => {
    currentContext = useTerminalRuntimeContext() as AnyRecord
    return React.createElement('span')
  }
  try {
    root = renderProvider(registry, () => React.createElement(Probe)).root
    await flushReact()

    const createdRuntime = await currentContext!.createRuntime({ target, createOptions, viewOptions })
    runtime = createdRuntime
    const fakeTerminal = createdRuntime.terminal as unknown as FakeTerminal
    assert.ok(fakeTerminal.addons.some((addon) => addon instanceof FakeUnicode11Addon))
    assert.equal(fakeTerminal.unicode.activeVersion, '11')
    const webLinksAddon = getWebLinksAddon(fakeTerminal)
    const url = 'https://example.com/docs'

    webLinksAddon.activate({ button: 2, ctrlKey: true, metaKey: true }, url)
    webLinksAddon.activate({ button: 0, ctrlKey: false, metaKey: false }, url)
    fakeTerminal.options.linkHandler.activate({ button: 0, ctrlKey: false, metaKey: false }, url)
    await flushReact()
    assert.deepEqual(openedUrls, [])

    webLinksAddon.activate({ button: 0, ctrlKey: true, metaKey: true }, url)
    await flushReact()
    assert.deepEqual(openedUrls, [url])

    fakeTerminal.options.linkHandler.activate({ button: 0, ctrlKey: true, metaKey: true }, url)
    await flushReact()
    assert.deepEqual(openedUrls, [url, url])
  } finally {
    try {
      if (runtime) await runtime.dispose(false)
    } finally {
      try {
        root?.unmount()
        if (root) await flushReact()
      } finally {
        ;(globalThis as AnyRecord).window.electron = previousElectron
      }
    }
  }
})

test('routes primary Markdown link activation to the runtime file tile callback', async () => {
  const registry = new TerminalRuntimeRegistry<any>()
  const markdownTarget: TerminalSessionTarget = {
    workspaceId: 'workspace-markdown-links',
    tileId: 'tile-markdown',
  }
  const bridge = createTerminalBridge()
  const fileTileCalls: Array<{ relativePath: string; options?: FileTileOpenOptions }> = []
  const previousElectron = (globalThis as AnyRecord).window.electron
  let root: AnyRecord | undefined
  let runtime: AnyRecord | undefined
  ;(globalThis as AnyRecord).window.electron = {
    terminal: bridge,
    shell: { openExternal: async () => {} },
    clipboard: { writeText: async () => {} },
  }

  let currentContext: AnyRecord | null = null
  const Probe = (): React.ReactElement => {
    currentContext = useTerminalRuntimeContext() as AnyRecord
    return React.createElement('span')
  }
  try {
    root = renderProvider(registry, () => React.createElement(Probe)).root
    await flushReact()

    const createdRuntime = await registry.acquire(markdownTarget, () => currentContext!.createRuntime({
      target: markdownTarget,
      createOptions,
      viewOptions: {
        ...viewOptions,
        workspaceRootPath: '/workspace/root',
        onOpenFileTile: (relativePath: string, options?: FileTileOpenOptions) => {
          fileTileCalls.push({ relativePath, options })
        },
      },
      markdownBaseDirectory: 'packages/app',
    }))
    runtime = createdRuntime
    const terminal = createdRuntime.terminal as unknown as FakeTerminal
    terminal.buffer = {
      active: {
        getLine: () => createMarkdownLine('docs/guide.md'),
      },
    }
    const links = getRegisteredLinks(terminal)
    assert.equal(links.length, 1)
    const link = links[0] as AnyRecord

    link.activate({ button: 2, ctrlKey: true, metaKey: true }, link.text)
    link.activate({ button: 0, ctrlKey: false, metaKey: false }, link.text)
    await flushReact()
    assert.deepEqual(fileTileCalls, [])

    link.activate({ button: 0, ctrlKey: true, metaKey: true }, link.text)
    await flushReact()
    assert.deepEqual(fileTileCalls, [{
      relativePath: 'packages/app/docs/guide.md',
      options: { markdownView: 'preview' },
    }])
  } finally {
    try {
      if (runtime) await runtime.dispose(false)
    } finally {
      try {
        root?.unmount()
        if (root) await flushReact()
      } finally {
        ;(globalThis as AnyRecord).window.electron = previousElectron
      }
    }
  }
})

test('hidden activity increments only the target workspace without mutating the active canvas', async () => {
  const registry = new TerminalRuntimeRegistry<any>()
  const identity: TerminalSessionIdentity = { ...target, generation: 1 }
  let onData: ((data: string) => void) | undefined
  const bridge = {
    create: async (requestedTarget: TerminalSessionTarget) => ({ cols: 80, rows: 24, buffer: '', identity: { ...requestedTarget, generation: 1 } }),
    attach: async () => ({ cols: 80, rows: 24, buffer: '', identity }),
    write: async () => {},
    resize: async () => {},
    detach: async () => {},
    destroy: async () => {},
    acknowledgeAgentAlert: async () => {},
    ackData: () => {},
    onData: (_sessionIdentity: TerminalSessionIdentity, callback: (data: string) => void) => {
      onData = callback
      return () => { onData = undefined }
    },
    onExit: () => () => {},
    onAgentAlert: () => () => {},
  }
  ;(globalThis as AnyRecord).window.electron = {
    terminal: bridge,
    shell: { openExternal: async () => {} },
    clipboard: { writeText: async () => {} },
  }
  useCanvasStore.getState().setWorkspace('workspace-active', 'Active')

  let currentContext: AnyRecord | null = null
  const Probe = (): React.ReactElement => {
    currentContext = useTerminalRuntimeContext() as AnyRecord
    return React.createElement('span')
  }
  const { root } = renderProvider(registry, () => React.createElement(Probe))
  await flushReact()

  const runtime = await currentContext!.createRuntime({ target, createOptions, viewOptions })
  assert.equal(runtime.target.workspaceId, 'workspace-hidden')
  assert.equal(useCanvasStore.getState().terminalAttentionGraceUntil[target.tileId], undefined)
  assert.equal(useCanvasStore.getState().terminalAttention[target.tileId], undefined)
  assert.ok(onData)
  onData!('output from hidden workspace')
  await flushReact()

  assert.deepEqual(currentContext!.workspaceAttentionCounts, { 'workspace-hidden': 1 })
  assert.equal(useCanvasStore.getState().terminalAttentionGraceUntil[target.tileId], undefined)
  assert.equal(useCanvasStore.getState().terminalAttention[target.tileId], undefined)
  root.unmount()
  await flushReact()
})

test('runtime API context stays stable while attention counts change', async () => {
  const registry = new TerminalRuntimeRegistry<any>()
  const { bridge, emitOutput } = createOutputCapturingBridge()
  const previousElectron = (globalThis as AnyRecord).window.electron
  ;(globalThis as AnyRecord).window.electron = {
    terminal: bridge,
    shell: { openExternal: async () => {} },
    clipboard: { writeText: async () => {} },
  }
  useCanvasStore.getState().setWorkspace('workspace-active', 'Active')

  let api: AnyRecord | null = null
  let context: AnyRecord | null = null
  let apiRenders = 0
  const ApiProbe = (): React.ReactElement => {
    api = useTerminalRuntimeApi() as AnyRecord
    apiRenders += 1
    return React.createElement('span')
  }
  const ContextProbe = (): React.ReactElement => {
    context = useTerminalRuntimeContext() as AnyRecord
    return React.createElement('span')
  }
  const attentionFunctions = [
    'updateWorkspaceAttentionCount',
    'incrementWorkspaceAttentionCount',
    'clearWorkspaceAttentionCount',
    'pruneWorkspaceAttentionCounts',
    'clearAllWorkspaceAttentionCounts',
  ]
  let root: AnyRecord | undefined
  try {
    root = renderProvider(registry, () => React.createElement(
      React.Fragment,
      null,
      React.createElement(ApiProbe),
      React.createElement(ContextProbe),
    )).root
    await flushReact()
    const initialApi = api
    const initialContext = context
    assert.ok(initialApi)
    assert.ok(initialContext)

    await registry.acquire(target, () => context!.createRuntime({
      target,
      createOptions,
      viewOptions,
    }))
    emitOutput('chunk-context-stability')
    await flushReact()

    assert.equal(api, initialApi)
    assert.notEqual(context, initialContext)
    assert.deepEqual(context!.recentOutputCounts, { 'workspace-hidden': 1 })
    assert.deepEqual(context!.workspaceAttentionCounts, { 'workspace-hidden': 1 })

    ;(initialApi as AnyRecord).updateWorkspaceAttentionCount('workspace-other', 3)
    await flushReact()

    assert.deepEqual(context!.workspaceAttentionCounts, { 'workspace-hidden': 1, 'workspace-other': 3 })
    assert.equal(apiRenders, 1)
    for (const name of attentionFunctions) {
      assert.equal(typeof (initialApi as AnyRecord)[name], 'function', name)
      assert.equal((context as unknown as AnyRecord)[name], (initialApi as AnyRecord)[name], name)
    }
  } finally {
    try {
      root?.unmount()
      if (root) await flushReact()
    } finally {
      ;(globalThis as AnyRecord).window.electron = previousElectron
    }
  }
})

function createOutputCapturingBridge(): { bridge: AnyRecord; emitOutput: (data: string) => void } {
  let onDataCallback: ((data: string) => void) | undefined
  const bridge = {
    create: async (requestedTarget: TerminalSessionTarget) => ({
      cols: 80,
      rows: 24,
      buffer: '',
      identity: { ...requestedTarget, generation: 1 },
    }),
    attach: async (identity: TerminalSessionIdentity) => ({ cols: 80, rows: 24, buffer: '', identity }),
    write: async () => {},
    resize: async () => {},
    detach: async () => {},
    destroy: async () => {},
    acknowledgeAgentAlert: async () => {},
    ackData: () => {},
    onData: (_sessionIdentity: TerminalSessionIdentity, callback: (data: string) => void) => {
      onDataCallback = callback
      return () => {
        if (onDataCallback === callback) onDataCallback = undefined
      }
    },
    onExit: () => () => {},
    onAgentAlert: () => () => {},
  }
  return {
    bridge,
    emitOutput: (data: string) => {
      assert.ok(onDataCallback, 'bridge.onData must be registered before emitting output')
      onDataCallback!(data)
    },
  }
}

test('muted common terminal output adds one recent count without raising attention', async () => {
  const registry = new TerminalRuntimeRegistry<any>()
  const { bridge, emitOutput } = createOutputCapturingBridge()
  const previousElectron = (globalThis as AnyRecord).window.electron
  ;(globalThis as AnyRecord).window.electron = {
    terminal: bridge,
    shell: { openExternal: async () => {} },
    clipboard: { writeText: async () => {} },
  }
  useCanvasStore.getState().setWorkspace('workspace-active', 'Active')

  let currentContext: AnyRecord | null = null
  const Probe = (): React.ReactElement => {
    currentContext = useTerminalRuntimeContext() as AnyRecord
    return React.createElement('span')
  }
  let root: AnyRecord | undefined
  try {
    root = renderProvider(registry, () => React.createElement(Probe)).root
    await flushReact()

    await registry.acquire(target, () => currentContext!.createRuntime({
      target,
      createOptions,
      viewOptions: { ...viewOptions, notificationsMuted: true },
    }))
    assert.deepEqual(currentContext!.recentOutputCounts, {})

    emitOutput('chunk-1')
    emitOutput('chunk-2')
    await flushReact()

    assert.deepEqual(currentContext!.recentOutputCounts, { 'workspace-hidden': 1 })
    assert.deepEqual(currentContext!.workspaceAttentionCounts, {})
    assert.equal(useCanvasStore.getState().terminalAttention[target.tileId], undefined)
    assert.equal(useCanvasStore.getState().terminalAttentionGraceUntil[target.tileId], undefined)
  } finally {
    try {
      root?.unmount()
      if (root) await flushReact()
    } finally {
      ;(globalThis as AnyRecord).window.electron = previousElectron
    }
  }
})

test('terminal output still counts when terminal attention is disabled', async () => {
  const registry = new TerminalRuntimeRegistry<any>()
  const attentionOffTarget: TerminalSessionTarget = {
    workspaceId: 'workspace-attention-off',
    tileId: 'tile-attention-off',
  }
  const { bridge, emitOutput } = createOutputCapturingBridge()
  const previousElectron = (globalThis as AnyRecord).window.electron
  ;(globalThis as AnyRecord).window.electron = {
    terminal: bridge,
    shell: { openExternal: async () => {} },
    clipboard: { writeText: async () => {} },
  }
  useCanvasStore.getState().setWorkspace('workspace-active', 'Active')

  const settingsStore = loadModule<AnyRecord>('../store/settingsStore.ts')
  assert.equal(
    typeof settingsStore.useSettingsStore?.setState,
    'function',
    'settings store must expose the zustand setState action',
  )
  const previousAttentionEnabled = settingsStore.useSettingsStore.getState().terminal.attentionEnabled
  settingsStore.useSettingsStore.setState({
    terminal: { ...settingsStore.useSettingsStore.getState().terminal, attentionEnabled: false },
  })

  let currentContext: AnyRecord | null = null
  const Probe = (): React.ReactElement => {
    currentContext = useTerminalRuntimeContext() as AnyRecord
    return React.createElement('span')
  }
  let root: AnyRecord | undefined
  try {
    root = renderProvider(registry, () => React.createElement(Probe)).root
    await flushReact()

    await registry.acquire(attentionOffTarget, () => currentContext!.createRuntime({
      target: attentionOffTarget,
      createOptions,
      viewOptions,
    }))
    emitOutput('chunk-attention-off')
    await flushReact()

    assert.deepEqual(currentContext!.recentOutputCounts, { 'workspace-attention-off': 1 })
    assert.deepEqual(currentContext!.workspaceAttentionCounts, {})
    assert.equal(useCanvasStore.getState().terminalAttention[attentionOffTarget.tileId], undefined)
  } finally {
    try {
      root?.unmount()
      if (root) await flushReact()
    } finally {
      try {
        settingsStore.useSettingsStore.setState({
          terminal: {
            ...settingsStore.useSettingsStore.getState().terminal,
            attentionEnabled: previousAttentionEnabled,
          },
        })
      } finally {
        ;(globalThis as AnyRecord).window.electron = previousElectron
      }
    }
  }
})

test('recent output counts expire after the window without waiting 30 seconds', async () => {
  const registry = new TerminalRuntimeRegistry<any>()
  const { bridge, emitOutput } = createOutputCapturingBridge()
  const previousElectron = (globalThis as AnyRecord).window.electron
  ;(globalThis as AnyRecord).window.electron = {
    terminal: bridge,
    shell: { openExternal: async () => {} },
    clipboard: { writeText: async () => {} },
  }
  useCanvasStore.getState().setWorkspace('workspace-active', 'Active')

  let currentContext: AnyRecord | null = null
  const Probe = (): React.ReactElement => {
    currentContext = useTerminalRuntimeContext() as AnyRecord
    return React.createElement('span')
  }
  let root: AnyRecord | undefined
  try {
    root = renderProvider(registry, () => React.createElement(Probe), {
      recentOutputWindowMs: 120,
      recentOutputPruneIntervalMs: 15,
    }).root
    await flushReact()

    await registry.acquire(target, () => currentContext!.createRuntime({
      target,
      createOptions,
      viewOptions: { ...viewOptions, notificationsMuted: true },
    }))
    emitOutput('chunk-expiring')
    await flushReact()
    assert.deepEqual(currentContext!.recentOutputCounts, { 'workspace-hidden': 1 })

    await new Promise((resolve) => setTimeout(resolve, 300))
    await flushReact()
    assert.deepEqual(currentContext!.recentOutputCounts, {})
    assert.deepEqual(currentContext!.workspaceAttentionCounts, {})
  } finally {
    try {
      root?.unmount()
      if (root) await flushReact()
    } finally {
      ;(globalThis as AnyRecord).window.electron = previousElectron
    }
  }
})

test('destroyed runtimes are pruned from recent output counts immediately', async () => {
  const registry = new TerminalRuntimeRegistry<any>()
  const { bridge, emitOutput } = createOutputCapturingBridge()
  const previousElectron = (globalThis as AnyRecord).window.electron
  ;(globalThis as AnyRecord).window.electron = {
    terminal: bridge,
    shell: { openExternal: async () => {} },
    clipboard: { writeText: async () => {} },
  }
  useCanvasStore.getState().setWorkspace('workspace-active', 'Active')

  let currentContext: AnyRecord | null = null
  const Probe = (): React.ReactElement => {
    currentContext = useTerminalRuntimeContext() as AnyRecord
    return React.createElement('span')
  }
  let root: AnyRecord | undefined
  try {
    root = renderProvider(registry, () => React.createElement(Probe), {
      recentOutputWindowMs: 60_000,
      recentOutputPruneIntervalMs: 15,
    }).root
    await flushReact()

    await registry.acquire(target, () => currentContext!.createRuntime({
      target,
      createOptions,
      viewOptions: { ...viewOptions, notificationsMuted: true },
    }))
    emitOutput('chunk-live')
    await flushReact()
    assert.deepEqual(currentContext!.recentOutputCounts, { 'workspace-hidden': 1 })

    await registry.destroy(target)
    await new Promise((resolve) => setTimeout(resolve, 60))
    await flushReact()
    assert.deepEqual(currentContext!.recentOutputCounts, {})
  } finally {
    try {
      root?.unmount()
      if (root) await flushReact()
    } finally {
      ;(globalThis as AnyRecord).window.electron = previousElectron
    }
  }
})

test('restarts a saved agent tile and reconnects a replaced session', async () => {
  const { TerminalTileWrapper } = loadModule<typeof import('./TerminalTile')>('./TerminalTile.tsx')
  const { getAgentTerminal } = loadModule<typeof import('../utils/agentTerminalControls')>('../utils/agentTerminalControls.ts')
  const registry = new TerminalRuntimeRegistry<any>()
  const calls: string[] = []
  let createFailure: Error | null = null
  let generation = 0
  const bridge = {
    ...createTerminalBridge(),
    create: async (requestedTarget: TerminalSessionTarget, options: TerminalCreateOptions) => {
      calls.push(`create ${options.agent?.environmentIds?.join(',')}`)
      if (createFailure) throw createFailure
      generation += 1
      return { cols: 80, rows: 24, buffer: '', identity: { ...requestedTarget, generation } }
    },
    detach: async () => { calls.push('detach') },
    destroy: async () => { calls.push('destroy') },
    destroyCurrent: async () => {},
    onPreparationProgress: () => () => {},
  }
  const previousElectron = (globalThis as AnyRecord).window.electron
  ;(globalThis as AnyRecord).window.electron = {
    terminal: bridge,
    shell: { openExternal: async () => {} },
    clipboard: { writeText: async () => {} },
  }
  useCanvasStore.getState().setWorkspace(target.workspaceId, 'Hidden')
  // What the tile reads to follow the light or dark appearance.
  ;(document.documentElement as AnyRecord).classList = { contains: () => false }
  ;(globalThis as AnyRecord).MutationObserver = class { observe(): void {} disconnect(): void {} }

  const agentElement = (environmentIds: string[]) => React.createElement(TerminalRuntimeProvider, {
    registry,
    children: React.createElement(TerminalTileWrapper, {
      tile: {
        id: target.tileId,
        type: 'terminal',
        x: 0,
        y: 0,
        width: 400,
        height: 300,
        zIndex: 1,
        agent: { provider: 'claude', sessionId: 'session-1', environmentIds },
      },
      workspaceId: target.workspaceId,
      workspaceConfig: { agentProviders: { claude: { enabled: true, args: [] } } } as any,
      isFocused: false,
      isVisible: false,
      onFocus: () => {},
      onUpdate: () => {},
    }),
  })
  const root = ReactDOM.createRoot(document.createElement('div') as unknown as HTMLElement)
  try {
    root.render(agentElement(['client-a']))
    await flushReact()
    assert.deepEqual(calls, ['create client-a'])

    calls.length = 0
    root.render(agentElement(['client-b']))
    await flushReact()
    await getAgentTerminal(target)!.restart()
    assert.deepEqual(calls, ['destroy', 'create client-b'])

    calls.length = 0
    await getAgentTerminal(target)!.reconnect()
    await flushReact()
    assert.deepEqual(calls, ['detach', 'create client-b'])

    createFailure = new Error('DBX is not set up')
    await assert.rejects(getAgentTerminal(target)!.restart(), /DBX is not set up/)
  } finally {
    root.unmount()
    await flushReact()
    assert.equal(getAgentTerminal(target), undefined)
    ;(globalThis as AnyRecord).window.electron = previousElectron
  }
})
