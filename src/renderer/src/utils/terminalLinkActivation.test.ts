import { shouldInterceptTerminalLinkClick, shouldOpenTerminalLink } from './terminalLinkActivation'

const click = (patch: Partial<Parameters<typeof shouldOpenTerminalLink>[0]> = {}) => ({
  button: 0, ctrlKey: false, metaKey: false, ...patch,
})
if (shouldOpenTerminalLink(click(), 'Win32') || shouldOpenTerminalLink(click(), 'MacIntel')) {
  throw new Error('plain clicks must not open terminal links')
}
if (!shouldOpenTerminalLink(click({ ctrlKey: true }), 'Win32') || !shouldOpenTerminalLink(click({ metaKey: true }), 'MacIntel')) {
  throw new Error('modifier clicks must open terminal links')
}

const interception = (patch: Partial<Parameters<typeof shouldInterceptTerminalLinkClick>[0]> = {}) => shouldInterceptTerminalLinkClick({
  button: 0, ctrlKey: true, metaKey: false, mouseTrackingMode: 'x10', hasHoveredLink: true, platform: 'Win32', ...patch,
})
if (!interception() || interception({ mouseTrackingMode: 'none' }) || interception({ hasHoveredLink: false }) || interception({ button: 2 })) {
  throw new Error('modifier clicks on hovered links must only be intercepted during mouse tracking')
}
if (!interception({ platform: 'MacIntel', ctrlKey: false, metaKey: true })) {
  throw new Error('macOS link interception must use the Command modifier')
}

if (shouldOpenTerminalLink(click({ button: 2, ctrlKey: true }), 'Win32')) {
  throw new Error('the secondary mouse button must not open terminal links')
}
