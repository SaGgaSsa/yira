import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ArrowRight, ExternalLink, Globe, RefreshCw } from 'lucide-react'
import { useSettingsStore } from '@/store/settingsStore'
import { isAgentListFocused } from '@/utils/agentListFocus'
import { normalizeBrowserUrl } from '@/utils/browserUrl'
import type { TileState } from '@shared/types'

interface BrowserTileProps {
  tile: TileState
  autoFocus?: boolean
  onUpdate: (patch: Partial<TileState>) => void
}

interface WebviewElement extends HTMLElement {
  canGoBack: () => boolean
  canGoForward: () => boolean
  goBack: () => void
  goForward: () => void
  reload: () => void
  loadURL: (url: string) => void
  src: string
}

export function BrowserTile({ tile, autoFocus = false, onUpdate }: BrowserTileProps): React.ReactElement {
  const { t } = useTranslation()
  const homeUrl = useSettingsStore((s) => s.browser.homeUrl)
  const initialUrl = useMemo(() => normalizeBrowserUrl(tile.browserUrl ?? homeUrl), [tile.browserUrl, homeUrl])
  const webviewRef = useRef<WebviewElement | null>(null)
  const [inputUrl, setInputUrl] = useState(initialUrl)
  const [currentUrl, setCurrentUrl] = useState(initialUrl)
  const [canGoBack, setCanGoBack] = useState(false)
  const [canGoForward, setCanGoForward] = useState(false)

  useEffect(() => {
    if (!tile.browserUrl) {
      onUpdate({ browserUrl: initialUrl })
    }
  }, [tile.browserUrl, initialUrl, onUpdate])

  useEffect(() => {
    if (autoFocus && !isAgentListFocused()) webviewRef.current?.focus()
  }, [autoFocus])

  useEffect(() => {
    setInputUrl(currentUrl)
  }, [currentUrl])

  useEffect(() => {
    const webview = webviewRef.current
    if (!webview) return

    const syncState = () => {
      const nextUrl = webview.src || currentUrl
      setCurrentUrl(nextUrl)
      setInputUrl(nextUrl)
      setCanGoBack(webview.canGoBack?.() ?? false)
      setCanGoForward(webview.canGoForward?.() ?? false)
      if (tile.browserUrl !== nextUrl) {
        onUpdate({ browserUrl: nextUrl })
      }
    }

    const handleNavigate = () => syncState()
    webview.addEventListener('did-navigate', handleNavigate as EventListener)
    webview.addEventListener('did-navigate-in-page', handleNavigate as EventListener)
    webview.addEventListener('dom-ready', handleNavigate as EventListener)

    return () => {
      webview.removeEventListener('did-navigate', handleNavigate as EventListener)
      webview.removeEventListener('did-navigate-in-page', handleNavigate as EventListener)
      webview.removeEventListener('dom-ready', handleNavigate as EventListener)
    }
  }, [currentUrl, onUpdate, tile.browserUrl])

  const navigate = (target: string) => {
    const nextUrl = normalizeBrowserUrl(target)
    setCurrentUrl(nextUrl)
    setInputUrl(nextUrl)
    onUpdate({ browserUrl: nextUrl })
    webviewRef.current?.loadURL(nextUrl)
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg-secondary">
      <div className="nd-panel flex items-center gap-2 border-x-0 border-t-0 px-3 py-3">
        <button
          className="flex h-9 w-9 items-center justify-center rounded-full border border-border-visible text-text-secondary transition-colors hover:text-text-display disabled:opacity-40"
          onClick={() => webviewRef.current?.goBack()}
          disabled={!canGoBack}
          title={t('ui.back')}
        >
          <ArrowLeft size={14} />
        </button>
        <button
          className="flex h-9 w-9 items-center justify-center rounded-full border border-border-visible text-text-secondary transition-colors hover:text-text-display disabled:opacity-40"
          onClick={() => webviewRef.current?.goForward()}
          disabled={!canGoForward}
          title={t('ui.forward')}
        >
          <ArrowRight size={14} />
        </button>
        <button
          className="flex h-9 w-9 items-center justify-center rounded-full border border-border-visible text-text-secondary transition-colors hover:text-text-display"
          onClick={() => webviewRef.current?.reload()}
          title={t('ui.reload')}
        >
          <RefreshCw size={14} />
        </button>

        <form
          className="flex min-w-0 flex-1 items-center gap-3 rounded-full border border-border-visible bg-bg-primary px-4"
          onSubmit={(event) => {
            event.preventDefault()
            navigate(inputUrl)
          }}
        >
          <Globe size={14} className="shrink-0 text-text-secondary" />
          <input
            className="min-w-0 flex-1 bg-transparent py-3 font-mono text-sm text-text-primary outline-hidden"
            value={inputUrl}
            onChange={(event) => setInputUrl(event.target.value)}
            spellCheck={false}
          />
        </form>

        <button
          className="flex h-9 w-9 items-center justify-center rounded-full border border-border-visible text-text-secondary transition-colors hover:text-text-display"
          onClick={() => void window.electron.shell.openExternal(currentUrl).catch((error: unknown) => {
            console.error('[BrowserTile] Failed to open the page externally:', error)
          })}
          title={t('ui.openExternally')}
        >
          <ExternalLink size={14} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <span className="nd-label text-text-secondary">{t('ui.webSurface')}</span>
          <span className="nd-caption font-mono max-w-[45%] truncate text-text-secondary">{currentUrl}</span>
        </div>
        <div className="min-h-0 flex-1 p-3">
          <div className="h-full overflow-hidden rounded-[18px] border border-border">
            <webview
              ref={(node) => { webviewRef.current = node as WebviewElement | null }}
              src={currentUrl}
              className="h-full w-full"
              allowpopups={false}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
