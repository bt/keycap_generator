import type { Plugin } from 'vite'

interface FaIconDefinition {
  iconName: string
  icon: [number, number, (string | number)[], string, string | string[]]
}

const STYLE_PACKAGES = {
  solid: { pkg: '@fortawesome/pro-solid-svg-icons', exportName: 'fas' },
  regular: { pkg: '@fortawesome/pro-regular-svg-icons', exportName: 'far' },
  light: { pkg: '@fortawesome/pro-light-svg-icons', exportName: 'fal' },
  thin: { pkg: '@fortawesome/pro-thin-svg-icons', exportName: 'fat' },
  brands: { pkg: '@fortawesome/free-brands-svg-icons', exportName: 'fab' },
} as const

type StyleKey = keyof typeof STYLE_PACKAGES

/**
 * Compact serialized representation for each icon in a style catalog:
 * iconName -> [viewBoxWidth, viewBoxHeight, svgPathData]
 */
type SerializedStyleCatalog = Record<string, [number, number, string]>

const jsonCache = new Map<StyleKey, string>()

async function buildStyleCatalogJson(style: StyleKey): Promise<string> {
  const cached = jsonCache.get(style)
  if (cached) return cached

  const { pkg, exportName } = STYLE_PACKAGES[style]
  const mod = (await import(pkg)) as Record<string, Record<string, FaIconDefinition>>
  const pack = mod[exportName]

  if (!pack || typeof pack !== 'object') {
    throw new Error(`Failed to load Font Awesome pack "${exportName}" from "${pkg}"`)
  }

  const catalog: SerializedStyleCatalog = {}

  for (const def of Object.values(pack)) {
    if (!def || typeof def.iconName !== 'string' || !Array.isArray(def.icon)) continue
    if (catalog[def.iconName]) continue

    const [width, height, , , svgPathData] = def.icon
    const path = Array.isArray(svgPathData) ? svgPathData.filter(Boolean).join(' ') : svgPathData
    if (!path) continue

    catalog[def.iconName] = [width, height, path]
  }

  const json = JSON.stringify(catalog)
  jsonCache.set(style, json)
  return json
}

function isStyleKey(value: string): value is StyleKey {
  return Object.prototype.hasOwnProperty.call(STYLE_PACKAGES, value)
}

export function faIconsPlugin(): Plugin {
  let base = '/'

  return {
    name: 'vite-plugin-fa-icons',

    configResolved(config) {
      base = config.base.endsWith('/') ? config.base : `${config.base}/`
    },

    configureServer(server) {
      const prefix = `${base}fa-icons/`

      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url?.split('?')[0]
        if (!rawUrl || !rawUrl.startsWith(prefix) || !rawUrl.endsWith('.json')) {
          return next()
        }

        const style = rawUrl.slice(prefix.length, -'.json'.length)
        if (!isStyleKey(style)) {
          return next()
        }

        try {
          const json = await buildStyleCatalogJson(style)
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'public, max-age=3600')
          res.end(json)
        } catch (error) {
          next(error)
        }
      })
    },

    async generateBundle() {
      const styles = Object.keys(STYLE_PACKAGES) as StyleKey[]
      await Promise.all(
        styles.map(async style => {
          const json = await buildStyleCatalogJson(style)
          this.emitFile({
            type: 'asset',
            fileName: `fa-icons/${style}.json`,
            source: json,
          })
        })
      )
    },
  }
}
