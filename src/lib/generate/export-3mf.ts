import { strToU8, zipSync } from 'fflate'
import { Color, Matrix4, Mesh, Vector3, type Group, type Object3D } from 'three'
import {
  CREATOR_5_PRO_BED_DEPTH_MM,
  CREATOR_5_PRO_BED_HEIGHT_MM,
  CREATOR_5_PRO_BED_WIDTH_MM,
  packKeycapsOntoPlates,
  type PlatePackOptions,
} from './plate-layout'

export type NozzleSize = '0.4' | '0.25'

export interface Creator5ProNozzleProfile {
  nozzleDiameter: NozzleSize
  printerSettingsId: string
  printSettingsId: string
  filamentSettingsId: string
  layerHeight: string
  initialLayerPrintHeight: string
  lineWidth: string
  outerWallLineWidth: string
  innerWallLineWidth: string
  topSurfaceLineWidth: string
  outerWallSpeed: string
  topSurfaceSpeed: string
}

export const CREATOR_5_PRO_NOZZLE_PROFILES: Record<NozzleSize, Creator5ProNozzleProfile> = {
  '0.4': {
    nozzleDiameter: '0.4',
    printerSettingsId: 'Flashforge Creator 5 Pro 0.4 nozzle',
    printSettingsId: '0.12mm Standard @FF C5',
    filamentSettingsId: 'Flashforge PLA Basic @FF C5P',
    layerHeight: '0.12',
    initialLayerPrintHeight: '0.16',
    lineWidth: '0.38',
    outerWallLineWidth: '0.36',
    innerWallLineWidth: '0.38',
    topSurfaceLineWidth: '0.36',
    outerWallSpeed: '60',
    topSurfaceSpeed: '60',
  },
  '0.25': {
    nozzleDiameter: '0.25',
    printerSettingsId: 'Flashforge Creator 5 Pro 0.25 nozzle',
    printSettingsId: '0.12mm Standard @FF C5 0.25 nozzle',
    filamentSettingsId: 'Generic PLA @FF C5P',
    layerHeight: '0.12',
    initialLayerPrintHeight: '0.14',
    lineWidth: '0.25',
    outerWallLineWidth: '0.24',
    innerWallLineWidth: '0.25',
    topSurfaceLineWidth: '0.24',
    outerWallSpeed: '50',
    topSurfaceSpeed: '50',
  },
}

export const CREATOR_5_PRO_CONFIG = {
  printerModel: 'Flashforge Creator 5 Pro',
  printerSettingsId: CREATOR_5_PRO_NOZZLE_PROFILES['0.4'].printerSettingsId,
  printSettingsId: CREATOR_5_PRO_NOZZLE_PROFILES['0.4'].printSettingsId,
  filamentSettingsId: CREATOR_5_PRO_NOZZLE_PROFILES['0.4'].filamentSettingsId,
  printableWidth: CREATOR_5_PRO_BED_WIDTH_MM,
  printableDepth: CREATOR_5_PRO_BED_DEPTH_MM,
  printableHeight: CREATOR_5_PRO_BED_HEIGHT_MM,
  printableArea: ['0x0', '256x0', '256x256', '0x256'],
  bedExcludeArea: ['0x0'],
  nozzleDiameter: '0.4' as NozzleSize,
  extruderCount: 4,
  primeTowerWidth: '28',
  primeVolume: '40',
} as const

export interface BoundingBox3D {
  minX: number
  minY: number
  minZ: number
  maxX: number
  maxY: number
  maxZ: number
}

export interface SerializablePartMesh {
  name: string
  /** Uppercase #RRGGBB hex color */
  colorHex: string
  /** Flat xyz vertex buffer in local object space */
  positions: Float32Array
  /** Optional triangle index buffer */
  indices: Uint32Array | null
}

export interface SerializableKeycapModel {
  keyIndex: number
  name: string
  parts: SerializablePartMesh[]
  bounds: BoundingBox3D
}

interface BuiltPartMesh {
  id: number
  name: string
  extruder: number
  vertices: { x: number; y: number; z: number }[]
  triangles: { v1: number; v2: number; v3: number }[]
}

interface BuiltKeycapAssembly {
  assemblyId: number
  objectFileName: string
  name: string
  plateIndex: number
  transform: string
  parts: BuiltPartMesh[]
}

const IDENTITY_MATRIX = new Matrix4()

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

function getMeshColorHex(mesh: Mesh): string {
  const matList = Array.isArray(mesh.material) ? mesh.material.filter(Boolean) : mesh.material ? [mesh.material] : []
  const first = matList[0]
  const color = new Color(0x808080)
  if (first && 'color' in first && first.color instanceof Color) {
    color.copy(first.color)
  }
  return `#${color.getHexString().toUpperCase()}`
}

function isIdentityMatrix(m: Matrix4): boolean {
  const a = m.elements
  const b = IDENTITY_MATRIX.elements
  for (let i = 0; i < 16; i++) {
    if (Math.abs(a[i] - b[i]) > 1e-7) return false
  }
  return true
}

/**
 * Extracts serializable, worker-transferable mesh buffers and bounding box
 * from a generated keycap THREE.Group.
 */
export function extractKeycapModelFromGroup(group: Group, keyIndex: number, keyName: string): SerializableKeycapModel {
  group.updateMatrixWorld(true)

  const parts: SerializablePartMesh[] = []
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity

  const tmp = new Vector3()

  const visit = (obj: Object3D) => {
    if (obj instanceof Mesh) {
      const posAttr = obj.geometry?.attributes?.position
      if (posAttr && posAttr.count > 0) {
        const count = posAttr.count
        const positions = new Float32Array(count * 3)
        const needsTransform = !isIdentityMatrix(obj.matrixWorld)

        for (let i = 0; i < count; i++) {
          tmp.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i))
          if (needsTransform) {
            tmp.applyMatrix4(obj.matrixWorld)
          }
          positions[i * 3] = tmp.x
          positions[i * 3 + 1] = tmp.y
          positions[i * 3 + 2] = tmp.z

          if (tmp.x < minX) minX = tmp.x
          if (tmp.y < minY) minY = tmp.y
          if (tmp.z < minZ) minZ = tmp.z
          if (tmp.x > maxX) maxX = tmp.x
          if (tmp.y > maxY) maxY = tmp.y
          if (tmp.z > maxZ) maxZ = tmp.z
        }

        const idxAttr = obj.geometry.index
        let indices: Uint32Array | null = null
        if (idxAttr && idxAttr.count > 0) {
          indices = new Uint32Array(idxAttr.count)
          for (let i = 0; i < idxAttr.count; i++) {
            indices[i] = idxAttr.getX(i)
          }
        }

        parts.push({
          name: obj.name || `part_${parts.length + 1}`,
          colorHex: getMeshColorHex(obj),
          positions,
          indices,
        })
      }
    }

    for (const child of obj.children) {
      visit(child)
    }
  }

  visit(group)

  const bounds: BoundingBox3D = Number.isFinite(minX)
    ? { minX, minY, minZ, maxX, maxY, maxZ }
    : { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 }

  return {
    keyIndex,
    name: keyName,
    parts,
    bounds,
  }
}

/**
 * Collects unique ArrayBuffers from serializable keycap models for zero-copy
 * Web Worker postMessage transfers.
 */
export function getTransferablesForKeycapModels(models: SerializableKeycapModel[]): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>()
  for (const model of models) {
    for (const part of model.parts) {
      buffers.add(part.positions.buffer as ArrayBuffer)
      if (part.indices) {
        buffers.add(part.indices.buffer as ArrayBuffer)
      }
    }
  }
  return Array.from(buffers)
}

function buildPartMesh(part: SerializablePartMesh, partId: number, extruder: number): BuiltPartMesh | null {
  const vertices: { x: number; y: number; z: number }[] = []
  const triangles: { v1: number; v2: number; v3: number }[] = []
  const vertexMap = new Map<string, number>()

  const getOrAddVertex = (rawIndex: number): number => {
    const x = part.positions[rawIndex * 3]
    const y = part.positions[rawIndex * 3 + 1]
    const z = part.positions[rawIndex * 3 + 2]
    const key = `${x.toFixed(6)},${y.toFixed(6)},${z.toFixed(6)}`
    const existing = vertexMap.get(key)
    if (existing !== undefined) return existing
    const idx = vertices.length
    vertexMap.set(key, idx)
    vertices.push({ x, y, z })
    return idx
  }

  const edgeA = new Vector3()
  const edgeB = new Vector3()

  const pushTri = (i0: number, i1: number, i2: number) => {
    const v1 = getOrAddVertex(i0)
    const v2 = getOrAddVertex(i1)
    const v3 = getOrAddVertex(i2)
    if (v1 === v2 || v2 === v3 || v1 === v3) return

    const a = vertices[v1]
    const b = vertices[v2]
    const c = vertices[v3]
    edgeA.set(b.x - a.x, b.y - a.y, b.z - a.z)
    edgeB.set(c.x - a.x, c.y - a.y, c.z - a.z)
    if (edgeA.cross(edgeB).lengthSq() < 1e-12) return

    triangles.push({ v1, v2, v3 })
  }

  if (part.indices) {
    for (let i = 0; i + 2 < part.indices.length; i += 3) {
      pushTri(part.indices[i], part.indices[i + 1], part.indices[i + 2])
    }
  } else {
    const vertexCount = Math.floor(part.positions.length / 3)
    for (let i = 0; i + 2 < vertexCount; i += 3) {
      pushTri(i, i + 1, i + 2)
    }
  }

  if (triangles.length === 0) return null

  return {
    id: partId,
    name: part.name || `part_${partId}`,
    extruder,
    vertices,
    triangles,
  }
}

function buildTranslationTransform(tx: number, ty: number, tz: number): string {
  return `1 0 0 0 1 0 0 0 1 ${tx.toFixed(4)} ${ty.toFixed(4)} ${tz.toFixed(4)}`
}

function createContentTypesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
  <Default Extension="config" ContentType="application/octet-stream"/>
</Types>`
}

function createRelationshipsXml(relationships: { id: string; target: string }[]): string {
  const rels = relationships
    .map(
      r =>
        `  <Relationship Target="${escapeXml(r.target)}" Id="${escapeXml(r.id)}" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>`
    )
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${rels}
</Relationships>`
}

function createObjectModelXml(parts: BuiltPartMesh[]): string {
  const objectsXml = parts
    .map(part => {
      const vertsXml = part.vertices
        .map(v => `          <vertex x="${v.x.toFixed(6)}" y="${v.y.toFixed(6)}" z="${v.z.toFixed(6)}"/>`)
        .join('\n')
      const trisXml = part.triangles.map(t => `          <triangle v1="${t.v1}" v2="${t.v2}" v3="${t.v3}"/>`).join('\n')
      return `    <object id="${part.id}" p:uuid="${generateUUID()}" type="model">
      <mesh>
        <vertices>
${vertsXml}
        </vertices>
        <triangles>
${trisXml}
        </triangles>
      </mesh>
    </object>`
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06">
  <resources>
${objectsXml}
  </resources>
  <build/>
</model>`
}

function createMainModelXml(assemblies: BuiltKeycapAssembly[], paletteColors: string[], title: string): string {
  const now = new Date()
  const isoDate = now.toISOString().split('T')[0]
  const isoDateTime = now.toISOString()

  const paletteXml =
    paletteColors.length > 0
      ? `    <palette name="MulticolorPalette" type="multicolor">\n${paletteColors
          .map((color, idx) => `      <entry extruder="${idx + 1}" color="${escapeXml(color)}"/>`)
          .join('\n')}\n    </palette>\n`
      : ''

  const objectsXml = assemblies
    .map(asm => {
      const compsXml = asm.parts
        .map(
          part =>
            `        <component p:path="/3D/Objects/${escapeXml(asm.objectFileName)}" objectid="${part.id}" p:uuid="${generateUUID()}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>`
        )
        .join('\n')
      return `    <object id="${asm.assemblyId}" p:uuid="${generateUUID()}" type="model">
      <components>
${compsXml}
      </components>
    </object>`
    })
    .join('\n')

  const buildItemsXml = assemblies
    .map(
      asm =>
        `    <item objectid="${asm.assemblyId}" p:uuid="${generateUUID()}" transform="${asm.transform}" printable="1"/>`
    )
    .join('\n')

  // Note: Application and BambuStudio:3mfVersion are required by Flash Studio
  // (Orca-Flashforge) and OrcaSlicer to load Metadata/model_settings.config
  // and Metadata/project_settings.config.
  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06" requiredextensions="p">
  <metadata name="Application">BambuStudio-02.01.01.52</metadata>
  <metadata name="BambuStudio:3mfVersion">1</metadata>
  <metadata name="CreationDate">${isoDate}</metadata>
  <metadata name="ModificationDate">${isoDate}</metadata>
  <metadata name="CreationDateTime">${isoDateTime}</metadata>
  <metadata name="ModificationDateTime">${isoDateTime}</metadata>
  <metadata name="Title">${escapeXml(title)}</metadata>
  <metadata name="Designer">Keycap Generator</metadata>
  <metadata name="Description">Multi-color keycap 3MF configured for FlashForge Creator 5 Pro</metadata>
  <resources>
${paletteXml}${objectsXml}
  </resources>
  <build p:uuid="${generateUUID()}">
${buildItemsXml}
  </build>
</model>`
}

function createModelSettingsXml(assemblies: BuiltKeycapAssembly[]): string {
  const objectsXml = assemblies
    .map(asm => {
      const partsXml = asm.parts
        .map(
          part => `    <part id="${part.id}" subtype="normal_part">
      <metadata key="name" value="${escapeXml(part.name)}"/>
      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>
      <metadata key="extruder" value="${part.extruder}"/>
      <mesh_stat face_count="${part.triangles.length}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>
    </part>`
        )
        .join('\n')

      return `  <object id="${asm.assemblyId}">
    <metadata key="name" value="${escapeXml(asm.name)}"/>
    <metadata key="extruder" value="1"/>
    <metadata key="thumbnail_file" value=""/>
${partsXml}
  </object>`
    })
    .join('\n')

  const platesMap = new Map<number, BuiltKeycapAssembly[]>()
  for (const asm of assemblies) {
    const list = platesMap.get(asm.plateIndex) ?? []
    list.push(asm)
    platesMap.set(asm.plateIndex, list)
  }

  const platesXml = Array.from(platesMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([plateId, plateAssemblies]) => {
      const instancesXml = plateAssemblies
        .map(
          asm => `    <model_instance>
      <metadata key="object_id" value="${asm.assemblyId}"/>
      <metadata key="instance_id" value="0"/>
    </model_instance>`
        )
        .join('\n')

      return `  <plate>
    <metadata key="plater_id" value="${plateId}"/>
    <metadata key="plater_name" value="plate-${plateId}"/>
${instancesXml}
  </plate>`
    })
    .join('\n')

  const assembleXml = assemblies
    .map(asm => `    <assemble_item object_id="${asm.assemblyId}" instance_id="0" offset="0 0 0"/>`)
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<config>
${objectsXml}
${platesXml}
  <assemble>
${assembleXml}
  </assemble>
</config>`
}

function createCreator5ProProjectSettings(paletteColors: string[], nozzleSize: NozzleSize = '0.4'): string {
  const profile = CREATOR_5_PRO_NOZZLE_PROFILES[nozzleSize]
  const uniqueUsedCount = paletteColors.length
  const slotCount = Math.max(CREATOR_5_PRO_CONFIG.extruderCount, uniqueUsedCount)

  const colors = [...paletteColors]
  while (colors.length < slotCount) {
    colors.push('#FFFFFF')
  }

  const fill = <T>(val: T): T[] => Array.from({ length: slotCount }, () => val)

  const isMultiColor = uniqueUsedCount > 1

  const processOverrides = [
    'detect_thin_wall',
    'enable_prime_tower',
    'initial_layer_print_height',
    'inner_wall_line_width',
    'layer_height',
    'line_width',
    'min_bead_width',
    'min_feature_size',
    'outer_wall_line_width',
    'outer_wall_speed',
    'prime_tower_width',
    'prime_volume',
    'top_shell_layers',
    'top_surface_line_width',
    'top_surface_speed',
    'wall_generator',
  ].join(';')

  const projectSettings = {
    // Required project header so Flash Studio / OrcaSlicer loads this config
    from: 'project',
    name: 'project_settings',
    version: '02.01.01.52',

    // Diff tracker required by OrcaSlicer / Flash Studio to apply overrides
    // on top of the system preset instead of reverting to system defaults:
    // [processOverrides, ...perSlotFilamentOverrides, machineOverrides]
    different_settings_to_system: [processOverrides, ...fill('filament_colour'), ''],

    // Build volume & bed
    printable_area: [...CREATOR_5_PRO_CONFIG.printableArea],
    printable_height: CREATOR_5_PRO_CONFIG.printableHeight.toString(),
    bed_exclude_area: [...CREATOR_5_PRO_CONFIG.bedExcludeArea],
    bed_temperature: fill('55'),
    bed_temperature_initial_layer: fill('55'),

    // Machine & 4-toolhead hardware (FlashForge Creator 5 Pro)
    printer_model: CREATOR_5_PRO_CONFIG.printerModel,
    printer_settings_id: profile.printerSettingsId,
    print_compatible_printers: [profile.printerSettingsId],
    printer_variant: profile.nozzleDiameter,
    printer_structure: 'corexy',
    printer_technology: 'FFF',
    gcode_flavor: 'klipper',
    single_extruder_multi_material: '0',
    nozzle_diameter: fill(profile.nozzleDiameter),
    nozzle_type: fill('hardened_steel'),
    extruder_offset: fill('0x0'),
    extruder_colour: colors,
    support_chamber_temp_control: '1',
    support_air_filtration: '1',
    support_multi_bed_types: '1',
    thumbnails: '140x110/PNG',

    // Filament configuration per toolhead
    filament_type: fill('PLA'),
    filament_colour: colors,
    unique_filament: [...new Set(colors)],
    filament_settings_id: fill(profile.filamentSettingsId),
    filament_diameter: fill('1.75'),
    filament_is_support: fill('0'),
    nozzle_temperature: fill('220'),
    nozzle_temperature_initial_layer: fill('220'),
    filament_used_g: fill('0'),
    filament_used_mm: fill('0'),
    total_filament_used_g: '0',

    // Process configuration tuned for crisp keycap legends & icons
    print_settings_id: profile.printSettingsId,
    layer_height: profile.layerHeight,
    initial_layer_print_height: profile.initialLayerPrintHeight,
    line_width: profile.lineWidth,
    outer_wall_line_width: profile.outerWallLineWidth,
    inner_wall_line_width: profile.innerWallLineWidth,
    top_surface_line_width: profile.topSurfaceLineWidth,
    wall_generator: 'arachne',
    min_bead_width: '70%',
    min_feature_size: '15%',
    detect_thin_wall: '1',
    outer_wall_speed: profile.outerWallSpeed,
    top_surface_speed: profile.topSurfaceSpeed,
    wall_loops: '2',
    top_shell_layers: '4',
    bottom_shell_layers: '3',
    sparse_infill_density: '15%',
    sparse_infill_pattern: 'grid',
    elefant_foot_compensation: '0.1',
    enable_arc_fitting: '1',

    // Multi-toolhead prime tower (FlashSwap: no AMS purge-in-tower)
    purge_in_prime_tower: '0',
    enable_prime_tower: isMultiColor ? '1' : '0',
    prime_tower_width: isMultiColor ? CREATOR_5_PRO_CONFIG.primeTowerWidth : '0',
    prime_volume: isMultiColor ? CREATOR_5_PRO_CONFIG.primeVolume : '0',
    wipe_tower_no_sparse_layers: '0',

    // Support & adhesion
    enable_support: '0',
    support_type: 'tree(auto)',
    support_on_build_plate_only: '0',
    skirt_loops: '1',
    skirt_distance: '2',
    brim_width: '0',
    brim_type: 'no_brim',
  }

  return JSON.stringify(projectSettings)
}

function build3mfArchive(
  models: SerializableKeycapModel[],
  placements: Map<number, { plateIndex: number; buildCenterX: number; buildCenterY: number }>,
  title: string,
  nozzleSize: NozzleSize = '0.4'
): Uint8Array {
  // Build shared color palette (1-based extruder IDs, preserving first-seen order)
  const paletteColors: string[] = []
  const colorToExtruder = new Map<string, number>()

  const getExtruderForColor = (colorHex: string): number => {
    const normalized = colorHex.toUpperCase()
    const existing = colorToExtruder.get(normalized)
    if (existing !== undefined) return existing
    paletteColors.push(normalized)
    const extruder = paletteColors.length
    colorToExtruder.set(normalized, extruder)
    return extruder
  }

  const assemblies: BuiltKeycapAssembly[] = []
  const objectFiles: Record<string, Uint8Array> = {}
  const objectRelationships: { id: string; target: string }[] = []

  // Assign globally unique IDs across all parts and assemblies
  let nextId = 1

  for (let i = 0; i < models.length; i++) {
    const model = models[i]
    const builtParts: BuiltPartMesh[] = []

    for (const part of model.parts) {
      const extruder = getExtruderForColor(part.colorHex)
      const built = buildPartMesh(part, nextId, extruder)
      if (built) {
        builtParts.push(built)
        nextId++
      }
    }

    if (builtParts.length === 0) continue

    const assemblyId = nextId++
    const objectFileName = `object-${i + 1}.model`
    const placement = placements.get(model.keyIndex) ?? {
      plateIndex: 1,
      buildCenterX: CREATOR_5_PRO_CONFIG.printableWidth / 2,
      buildCenterY: CREATOR_5_PRO_CONFIG.printableDepth / 2,
    }

    const centerX = (model.bounds.minX + model.bounds.maxX) / 2
    const centerY = (model.bounds.minY + model.bounds.maxY) / 2
    const tx = placement.buildCenterX - centerX
    const ty = placement.buildCenterY - centerY
    const tz = -model.bounds.minZ

    assemblies.push({
      assemblyId,
      objectFileName,
      name: model.name || `Key ${model.keyIndex}`,
      plateIndex: placement.plateIndex,
      transform: buildTranslationTransform(tx, ty, tz),
      parts: builtParts,
    })

    objectFiles[`3D/Objects/${objectFileName}`] = strToU8(createObjectModelXml(builtParts))
    objectRelationships.push({
      id: `rel-${i + 1}`,
      target: `/3D/Objects/${objectFileName}`,
    })
  }

  const archiveEntries: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(createContentTypesXml()),
    '_rels/.rels': strToU8(createRelationshipsXml([{ id: 'rel-1', target: '/3D/3dmodel.model' }])),
    '3D/3dmodel.model': strToU8(createMainModelXml(assemblies, paletteColors, title)),
    '3D/_rels/3dmodel.model.rels': strToU8(createRelationshipsXml(objectRelationships)),
    'Metadata/model_settings.config': strToU8(createModelSettingsXml(assemblies)),
    'Metadata/project_settings.config': strToU8(createCreator5ProProjectSettings(paletteColors, nozzleSize)),
    ...objectFiles,
  }

  return zipSync(archiveEntries)
}

/**
 * Exports a single keycap THREE.Group as a FlashForge Creator 5 Pro .3mf file,
 * centered on the 256 x 256 mm build plate with its bottom resting on Z = 0.
 */
export function exportKeycapTo3MF(group: Group, keyName: string, nozzleSize: NozzleSize = '0.4'): Uint8Array {
  const model = extractKeycapModelFromGroup(group, 1, keyName)
  const placements = new Map<number, { plateIndex: number; buildCenterX: number; buildCenterY: number }>([
    [
      1,
      {
        plateIndex: 1,
        buildCenterX: CREATOR_5_PRO_CONFIG.printableWidth / 2,
        buildCenterY: CREATOR_5_PRO_CONFIG.printableDepth / 2,
      },
    ],
  ])
  return build3mfArchive([model], placements, keyName || 'Keycap', nozzleSize)
}

/**
 * Packs multiple keycap models onto one or more 256 x 256 mm FlashForge
 * Creator 5 Pro build plates and exports a single combined .3mf project file.
 */
export function exportPlateTo3MF(
  models: SerializableKeycapModel[],
  options?: { title?: string; nozzleSize?: NozzleSize; packOptions?: PlatePackOptions }
): Uint8Array {
  const sorted = [...models].sort((a, b) => a.keyIndex - b.keyIndex)
  const packItems = sorted.map(m => ({
    keyIndex: m.keyIndex,
    widthMm: Math.max(0.1, m.bounds.maxX - m.bounds.minX),
    depthMm: Math.max(0.1, m.bounds.maxY - m.bounds.minY),
  }))

  const packed = packKeycapsOntoPlates(packItems, options?.packOptions)
  const placements = new Map(
    packed.map(p => [
      p.keyIndex,
      {
        plateIndex: p.plateIndex,
        buildCenterX: p.buildCenterX,
        buildCenterY: p.buildCenterY,
      },
    ])
  )

  return build3mfArchive(
    sorted,
    placements,
    options?.title ?? 'Keycaps (FlashForge Creator 5 Pro)',
    options?.nozzleSize ?? '0.4'
  )
}
