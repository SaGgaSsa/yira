import { useMemo } from 'react'
import type { WorkspaceMetadata } from '@shared/types'
import { useTerminalRuntimeContext } from '@/components/TerminalRuntimeProvider'
import { useTerminalProcessActivity } from '@/hooks/useTerminalProcessActivity'
import { useWorkspaceTerminalCounts } from '@/hooks/useWorkspaceTerminalCounts'
import { useCanvasStore } from '@/store/canvasStore'
import { buildWorkspaceActivityCards, type WorkspaceActivityCardData } from '@/utils/workspaceActivity'

/** Activity cards of the visited workspaces; re-renders its caller on background terminal activity. */
export function useWorkspaceActivityCards(
  workspaces: readonly WorkspaceMetadata[],
  sessionActiveWorkspaceIds: ReadonlySet<string>,
): WorkspaceActivityCardData[] {
  const terminalProcessActivity = useTerminalProcessActivity()
  const { registry, workspaceAttentionCounts, recentOutputCounts } = useTerminalRuntimeContext()
  const tiles = useCanvasStore((s) => s.tiles)
  const activeWorkspaceId = useCanvasStore((s) => s.activeWorkspaceId)
  const terminalAttention = useCanvasStore((s) => s.terminalAttention)

  const liveWorkspaceTerminalCounts = useWorkspaceTerminalCounts(registry)
  const workspaceTerminalCounts = useMemo(() => {
    if (!activeWorkspaceId) return liveWorkspaceTerminalCounts
    return {
      ...liveWorkspaceTerminalCounts,
      [activeWorkspaceId]: tiles.filter((tile) => tile.type === 'terminal').length,
    }
  }, [liveWorkspaceTerminalCounts, activeWorkspaceId, tiles])
  const activeWorkspaceAttentionByTile = useMemo(() => (
    Object.fromEntries(
      Object.entries(terminalAttention).map(([tileId, entry]) => [tileId, entry.count]),
    )
  ), [terminalAttention])

  return useMemo(() => buildWorkspaceActivityCards({
    workspaces,
    sessionActiveIds: sessionActiveWorkspaceIds,
    attentionCounts: workspaceAttentionCounts,
    terminalCounts: workspaceTerminalCounts,
    activeWorkspaceId,
    activeWorkspaceAttentionByTile,
    recentOutputCounts,
    processActivity: terminalProcessActivity.terminals,
  }), [
    workspaces,
    sessionActiveWorkspaceIds,
    workspaceAttentionCounts,
    workspaceTerminalCounts,
    activeWorkspaceId,
    activeWorkspaceAttentionByTile,
    recentOutputCounts,
    terminalProcessActivity.terminals,
  ])
}
