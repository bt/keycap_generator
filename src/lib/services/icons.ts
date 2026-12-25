/**
 * Font Awesome (Free + Pro) Icons Service
 *
 * Provides access to Font Awesome SVG paths and viewBox dimensions for both
 * 2D rendering (SVG preview / picker) and 3D generation (path extrusion in the
 * Web Worker).
 *
 * Per-style JSON catalogs are served by `vite-plugin-fa-icons` at
 * `${BASE_URL}fa-icons/{style}.json` and cached in memory after a single fetch.
 */

import { getPublicPath } from '../utils/paths'

/** Font Awesome styles exposed in the picker and supported in projects */
export type IconStyle = 'solid' | 'regular' | 'light' | 'thin' | 'brands'

export const DEFAULT_ICON_STYLE: IconStyle = 'solid'

export const ICON_STYLES: { value: IconStyle; label: string }[] = [
  { value: 'solid', label: 'Solid' },
  { value: 'regular', label: 'Regular' },
  { value: 'light', label: 'Light' },
  { value: 'thin', label: 'Thin' },
  { value: 'brands', label: 'Brands' },
]

const VALID_STYLES = new Set<string>(ICON_STYLES.map(s => s.value))

export function isIconStyle(value: string): value is IconStyle {
  return VALID_STYLES.has(value)
}

/**
 * Parse stored icon name to extract style and base icon name.
 * e.g., "solid:arrow-left" -> { style: "solid", baseName: "arrow-left" }
 * e.g., "brands:windows"   -> { style: "brands", baseName: "windows" }
 * e.g., "arrow-left"       -> { style: "solid", baseName: "arrow-left" }
 */
export function parseIconName(storedIconName: string): { baseName: string; style: IconStyle } {
  const colonIdx = storedIconName.indexOf(':')
  if (colonIdx !== -1) {
    const maybeStyle = storedIconName.slice(0, colonIdx)
    const rest = storedIconName.slice(colonIdx + 1)
    if (isIconStyle(maybeStyle) && rest) {
      return { baseName: rest, style: maybeStyle }
    }
  }
  return { baseName: storedIconName, style: DEFAULT_ICON_STYLE }
}

/**
 * Build canonical stored icon name with style prefix.
 */
export function buildIconName(baseName: string, style: IconStyle): string {
  return `${style}:${baseName}`
}

export interface IconInfo {
  name: string
  displayName: string
  style: IconStyle
  width: number
  height: number
  path: string
}

type SerializedStyleCatalog = Record<string, [number, number, string]>

interface LoadedStyleCatalog {
  byName: Map<string, IconInfo>
  list: IconInfo[]
}

const styleCatalogCache = new Map<IconStyle, LoadedStyleCatalog>()
const inFlightLoads = new Map<IconStyle, Promise<LoadedStyleCatalog>>()

/**
 * Convert kebab-case icon name to human-readable display name.
 */
function toDisplayName(name: string): string {
  return name
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

/**
 * Fetch and cache the full icon catalog for a Font Awesome style.
 */
async function ensureStyleCatalog(style: IconStyle): Promise<LoadedStyleCatalog> {
  const cached = styleCatalogCache.get(style)
  if (cached) return cached

  const existingPromise = inFlightLoads.get(style)
  if (existingPromise) return existingPromise

  const loadPromise = (async () => {
    const response = await fetch(getPublicPath(`fa-icons/${style}.json`))
    if (!response.ok) {
      throw new Error(`Failed to load Font Awesome "${style}" icons (${response.status} ${response.statusText})`)
    }

    const raw = (await response.json()) as SerializedStyleCatalog
    const byName = new Map<string, IconInfo>()
    const list: IconInfo[] = []

    for (const [name, entry] of Object.entries(raw)) {
      const [width, height, path] = entry
      const info: IconInfo = {
        name,
        displayName: toDisplayName(name),
        style,
        width,
        height,
        path,
      }
      byName.set(name, info)
      list.push(info)
    }

    list.sort((a, b) => a.displayName.localeCompare(b.displayName))

    const catalog: LoadedStyleCatalog = { byName, list }
    styleCatalogCache.set(style, catalog)
    return catalog
  })()

  inFlightLoads.set(style, loadPromise)
  try {
    return await loadPromise
  } finally {
    inFlightLoads.delete(style)
  }
}

/**
 * Load all icons for a given style (cached after first fetch).
 */
export async function loadStyleIcons(style: IconStyle = DEFAULT_ICON_STYLE): Promise<IconInfo[]> {
  const catalog = await ensureStyleCatalog(style)
  return catalog.list
}

/**
 * Get all icons for a given style synchronously from cache, or null if not yet loaded.
 */
export function getStyleIcons(style: IconStyle = DEFAULT_ICON_STYLE): IconInfo[] | null {
  return styleCatalogCache.get(style)?.list ?? null
}

/**
 * Get a specific icon by name and style (async, loads the style catalog if needed).
 */
export async function loadIcon(name: string, style: IconStyle = DEFAULT_ICON_STYLE): Promise<IconInfo | null> {
  try {
    const catalog = await ensureStyleCatalog(style)
    return catalog.byName.get(name) ?? null
  } catch {
    return null
  }
}

/**
 * Get a specific icon by name and style (sync, from cache only).
 */
export function getIcon(name: string, style: IconStyle = DEFAULT_ICON_STYLE): IconInfo | null {
  return styleCatalogCache.get(style)?.byName.get(name) ?? null
}

/**
 * Search icons within a list by name or display name.
 */
export function filterIcons(icons: IconInfo[], query: string): IconInfo[] {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) return icons

  return icons.filter(
    icon => icon.name.toLowerCase().includes(trimmed) || icon.displayName.toLowerCase().includes(trimmed)
  )
}
