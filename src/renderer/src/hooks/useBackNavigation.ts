import { useEffect, useRef } from 'react'
import type { MainView } from '@/utils/layoutState'
import type { WorkRoute } from '@/utils/workRoute'
import { leaveUnsavedChanges } from './useUnsavedChanges'

/** What is on screen, as far as going back is concerned. */
export type Place =
  | { view: Exclude<MainView, 'workspace' | 'work'> }
  | { view: 'workspace'; workspaceId: string }
  | { view: 'work'; route: WorkRoute }

const MAX_PLACES = 50

const keyOf = (place: Place): string => JSON.stringify(place)

/** Settings and the forms of Work are left behind for good: going back never reopens them. */
function isRevisitable(place: Place): boolean {
  if (place.view === 'work') {
    const { route } = place
    return route.name !== 'new' && route.name !== 'finish' && !(route.name === 'work' && route.focus?.newTask)
  }
  return place.view !== 'settings'
}

/** The places visited, like the history of a browser tab. */
export class PlaceHistory {
  private past: Place[] = []

  private future: Place[] = []

  constructor(private current: Place) {}

  /** Ignores the place the history itself led to. */
  visit(place: Place): void {
    if (keyOf(place) === keyOf(this.current)) return
    if (isRevisitable(this.current)) this.past = [...this.past, this.current].slice(-MAX_PLACES)
    // Closing Settings or a form lands on the place it was opened from.
    else if (this.past.length > 0 && keyOf(this.past.at(-1)!) === keyOf(place)) this.past.pop()
    this.future = []
    this.current = place
  }

  /** Moves to the closest place that can still be shown and returns it. */
  travel(direction: 'back' | 'forward', isAvailable: (place: Place) => boolean): Place | null {
    const [from, to] = direction === 'back' ? [this.past, this.future] : [this.future, this.past]
    let place = from.pop()
    while (place && (!isAvailable(place) || keyOf(place) === keyOf(this.current))) place = from.pop()
    if (!place) return null
    if (isRevisitable(this.current)) to.push(this.current)
    this.current = place
    return place
  }
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
}

/** Every dialog and menu covers the window with one of these. */
const isCovered = (): boolean => document.querySelector('.fixed.inset-0') !== null

/** Goes through the places visited with the side buttons of the mouse, or with Alt and the left and right arrows. */
export function useBackNavigation(
  place: Place,
  { isAvailable, show }: { isAvailable: (place: Place) => boolean; show: (place: Place) => void },
): void {
  const historyRef = useRef<PlaceHistory | null>(null)
  historyRef.current ??= new PlaceHistory(place)
  const optionsRef = useRef({ isAvailable, show })
  optionsRef.current = { isAvailable, show }
  const placeRef = useRef(place)
  placeRef.current = place

  const key = keyOf(place)
  useEffect(() => {
    historyRef.current?.visit(placeRef.current)
  }, [key])

  useEffect(() => {
    const travel = (direction: 'back' | 'forward') => {
      if (isCovered()) return
      leaveUnsavedChanges(() => {
        const next = historyRef.current?.travel(direction, optionsRef.current.isAvailable)
        if (next) optionsRef.current.show(next)
      })
    }
    const handleMouseUp = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return
      event.preventDefault()
      travel(event.button === 3 ? 'back' : 'forward')
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      // In a field or a terminal it moves the cursor by words.
      if (isTyping(event.target)) return
      event.preventDefault()
      travel(event.key === 'ArrowLeft' ? 'back' : 'forward')
    }
    // Terminals keep the mouse events they receive.
    window.addEventListener('mouseup', handleMouseUp, true)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mouseup', handleMouseUp, true)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [])
}
