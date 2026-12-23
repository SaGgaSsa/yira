type LinkClick = Pick<MouseEvent, 'button' | 'ctrlKey' | 'metaKey'>

function isLinkModifierPressed(event: Pick<LinkClick, 'ctrlKey' | 'metaKey'>, platform: string): boolean {
  return /Mac|iPhone|iPad/i.test(platform) ? event.metaKey : event.ctrlKey
}

// Plain clicks belong to the terminal app, for example to place the cursor in an agent prompt.
export function shouldOpenTerminalLink(event: LinkClick, platform: string = navigator.platform): boolean {
  return event.button === 0 && isLinkModifierPressed(event, platform)
}

export function shouldInterceptTerminalLinkClick(input: {
  button: number
  ctrlKey: boolean
  metaKey: boolean
  mouseTrackingMode: string
  hasHoveredLink: boolean
  platform: string
}): boolean {
  return shouldOpenTerminalLink(input, input.platform) && input.mouseTrackingMode !== 'none' && input.hasHoveredLink
}
