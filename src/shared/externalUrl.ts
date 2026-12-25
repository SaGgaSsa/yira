const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

/** Returns the normalized URL when it is safe to hand to the OS, otherwise null. */
export function normalizeExternalUrl(value: string): string | null {
  try {
    const url = new URL(value)
    return EXTERNAL_PROTOCOLS.has(url.protocol) ? url.href : null
  } catch {
    return null
  }
}
