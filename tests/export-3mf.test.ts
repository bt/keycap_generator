import { describe, expect, test } from 'bun:test'
import { strFromU8, unzipSync } from 'fflate'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three'
import {
  CREATOR_5_PRO_CONFIG,
  exportKeycapTo3MF,
  exportPlateTo3MF,
  extractKeycapModelFromGroup,
  type SerializableKeycapModel,
} from '../src/lib/generate/export-3mf'
import {
  CREATOR_5_PRO_BED_DEPTH_MM,
  CREATOR_5_PRO_BED_WIDTH_MM,
  DEFAULT_PLATE_MARGIN_MM,
  MULTI_PLATE_STRIDE_X_MM,
  packKeycapsOntoPlates,
} from '../src/lib/generate/plate-layout'

function makeTestKeycapGroup(
  bodyColor: number,
  legendColors: number[],
  widthMm = 18,
  depthMm = 18,
  heightMm = 8
): Group {
  const group = new Group()

  const bodyGeom = new BoxGeometry(widthMm, depthMm, heightMm)
  bodyGeom.translate(0, 0, heightMm / 2)
  const bodyMesh = new Mesh(bodyGeom, new MeshStandardMaterial({ color: bodyColor }))
  bodyMesh.name = 'body'
  group.add(bodyMesh)

  legendColors.forEach((color, idx) => {
    const legendGeom = new BoxGeometry(4, 4, 1)
    legendGeom.translate(idx * 2 - 2, 0, heightMm - 0.5)
    const legendMesh = new Mesh(legendGeom, new MeshStandardMaterial({ color }))
    legendMesh.name = `legend_${idx + 1}`
    group.add(legendMesh)
  })

  return group
}

function unzipTexts(bytes: Uint8Array): Record<string, string> {
  const entries = unzipSync(bytes)
  const result: Record<string, string> = {}
  for (const [k, v] of Object.entries(entries)) {
    result[k] = strFromU8(v)
  }
  return result
}

describe('FlashForge Creator 5 Pro 3MF export', () => {
  test('single keycap export produces valid Creator 5 Pro 3MF without Bambu Lab printer config', () => {
    const group = makeTestKeycapGroup(0x64748b, [0xffffff])
    const bytes = exportKeycapTo3MF(group, 'Esc <1>&"test"')
    const files = unzipTexts(bytes)

    expect(files['[Content_Types].xml']).toBeDefined()
    expect(files['_rels/.rels']).toBeDefined()
    expect(files['3D/3dmodel.model']).toBeDefined()
    expect(files['3D/_rels/3dmodel.model.rels']).toBeDefined()
    expect(files['3D/Objects/object-1.model']).toBeDefined()
    expect(files['Metadata/model_settings.config']).toBeDefined()
    expect(files['Metadata/project_settings.config']).toBeDefined()

    // Verify Creator 5 Pro project settings (0.4 mm fine-detail Arachne defaults)
    const settings = JSON.parse(files['Metadata/project_settings.config'])
    expect(settings.from).toBe('project')
    expect(settings.name).toBe('project_settings')
    expect(settings.version).toBe('02.01.01.52')
    expect(settings.print_compatible_printers).toEqual(['Flashforge Creator 5 Pro 0.4 nozzle'])
    expect(settings.filament_ids).toBeUndefined()
    expect(Array.isArray(settings.different_settings_to_system)).toBe(true)
    expect(settings.different_settings_to_system).toHaveLength(6) // 1 process + 4 filaments + 1 machine
    expect(settings.different_settings_to_system[0]).toContain('wall_generator')
    expect(settings.different_settings_to_system[0]).toContain('outer_wall_line_width')
    expect(settings.different_settings_to_system[0]).toContain('layer_height')
    expect(settings.printer_model).toBe(CREATOR_5_PRO_CONFIG.printerModel)
    expect(settings.printer_settings_id).toBe('Flashforge Creator 5 Pro 0.4 nozzle')
    expect(settings.print_settings_id).toBe('0.12mm Standard @FF C5')
    expect(settings.layer_height).toBe('0.12')
    expect(settings.initial_layer_print_height).toBe('0.16')
    expect(settings.wall_generator).toBe('arachne')
    expect(settings.min_bead_width).toBe('70%')
    expect(settings.min_feature_size).toBe('15%')
    expect(settings.detect_thin_wall).toBe('1')
    expect(settings.line_width).toBe('0.38')
    expect(settings.outer_wall_line_width).toBe('0.36')
    expect(settings.outer_wall_speed).toBe('60')
    expect(settings.printable_area).toEqual(['0x0', '256x0', '256x256', '0x256'])
    expect(settings.printable_height).toBe('256')
    expect(settings.single_extruder_multi_material).toBe('0')
    expect(settings.purge_in_prime_tower).toBe('0')
    expect(settings.enable_prime_tower).toBe('1')
    expect(settings.prime_tower_width).toBe('28')
    expect(settings.prime_volume).toBe('40')
    expect(settings.gcode_flavor).toBe('klipper')
    expect(settings.printer_structure).toBe('corexy')

    // 4 independent toolheads always populated
    expect(settings.nozzle_diameter).toEqual(['0.4', '0.4', '0.4', '0.4'])
    expect(settings.nozzle_type).toEqual(['hardened_steel', 'hardened_steel', 'hardened_steel', 'hardened_steel'])
    expect(settings.extruder_offset).toEqual(['0x0', '0x0', '0x0', '0x0'])
    expect(settings.filament_settings_id).toEqual([
      'Flashforge PLA Basic @FF C5P',
      'Flashforge PLA Basic @FF C5P',
      'Flashforge PLA Basic @FF C5P',
      'Flashforge PLA Basic @FF C5P',
    ])
    expect(settings.filament_colour).toEqual(['#64748B', '#FFFFFF', '#FFFFFF', '#FFFFFF'])

    // No Bambu Lab / PolarCloud strings in project settings or 3dmodel metadata
    const allConfigText = files['Metadata/project_settings.config'] + files['Metadata/model_settings.config']
    expect(allConfigText).not.toContain('Bambu Lab')
    expect(allConfigText).not.toContain('@BBL')
    expect(files['3D/3dmodel.model']).not.toContain('PolarCloud')
    expect(files['3D/3dmodel.model']).not.toContain('Bambu Lab')

    // Compatibility header for Flash Studio / OrcaSlicer is preserved
    expect(files['3D/3dmodel.model']).toContain('BambuStudio:3mfVersion')

    // XML escaping and bed centering (128, 128, 0)
    expect(files['Metadata/model_settings.config']).toContain('Esc &lt;1&gt;&amp;&quot;test&quot;')
    expect(files['3D/3dmodel.model']).toContain('transform="1 0 0 0 1 0 0 0 1 128.0000 128.0000 0.0000"')
  })

  test('single-color keycap disables prime tower and still populates 4 toolheads', () => {
    const group = makeTestKeycapGroup(0x64748b, [])
    const files = unzipTexts(exportKeycapTo3MF(group, 'Blank'))
    const settings = JSON.parse(files['Metadata/project_settings.config'])

    expect(settings.enable_prime_tower).toBe('0')
    expect(settings.prime_tower_width).toBe('0')
    expect(settings.nozzle_diameter).toHaveLength(4)
    expect(settings.filament_colour).toHaveLength(4)
  })

  test('5-color keycap scales toolhead arrays cleanly beyond 4 colors', () => {
    const group = makeTestKeycapGroup(0x64748b, [0xff0000, 0x00ff00, 0x0000ff, 0xffff00])
    const files = unzipTexts(exportKeycapTo3MF(group, 'Rainbow'))
    const settings = JSON.parse(files['Metadata/project_settings.config'])

    expect(settings.filament_colour).toEqual(['#64748B', '#FF0000', '#00FF00', '#0000FF', '#FFFF00'])
    expect(settings.nozzle_diameter).toHaveLength(5)
    expect(settings.filament_settings_id).toHaveLength(5)
    expect(files['Metadata/model_settings.config']).toContain('key="extruder" value="5"')
  })

  test('combined plate export shares palette across keys and packs without overlap on Plate 1', () => {
    const models: SerializableKeycapModel[] = [
      extractKeycapModelFromGroup(makeTestKeycapGroup(0x64748b, [0xffffff]), 1, 'A'),
      extractKeycapModelFromGroup(makeTestKeycapGroup(0x64748b, [0xff0000]), 2, 'B'),
      extractKeycapModelFromGroup(makeTestKeycapGroup(0x64748b, [0xffffff, 0x00ff00]), 3, 'C'),
      extractKeycapModelFromGroup(makeTestKeycapGroup(0x64748b, [0xff0000], 36, 18, 8), 4, 'Enter'),
    ]

    const files = unzipTexts(exportPlateTo3MF(models))
    const settings = JSON.parse(files['Metadata/project_settings.config'])

    // Shared deduplicated palette: body + white + red + green = 4 toolheads
    expect(settings.filament_colour).toEqual(['#64748B', '#FFFFFF', '#FF0000', '#00FF00'])
    expect(settings.nozzle_diameter).toHaveLength(4)

    // All 4 object model files created
    expect(files['3D/Objects/object-1.model']).toBeDefined()
    expect(files['3D/Objects/object-2.model']).toBeDefined()
    expect(files['3D/Objects/object-3.model']).toBeDefined()
    expect(files['3D/Objects/object-4.model']).toBeDefined()

    // Single plate with 4 model instances
    const modelSettings = files['Metadata/model_settings.config']
    expect(modelSettings).toContain('plater_name" value="plate-1"')
    expect(modelSettings).not.toContain('plater_name" value="plate-2"')
    expect((modelSettings.match(/<model_instance>/g) ?? []).length).toBe(4)
  })

  test('plate layout keeps items within margins, non-overlapping, and overflows cleanly to Plate 2', () => {
    const items = Array.from({ length: 120 }, (_, i) => ({
      keyIndex: i + 1,
      widthMm: 18,
      depthMm: 18,
    }))

    const placements = packKeycapsOntoPlates(items)
    expect(placements).toHaveLength(120)

    const plate1 = placements.filter(p => p.plateIndex === 1)
    const plate2 = placements.filter(p => p.plateIndex === 2)
    expect(plate1.length).toBe(100)
    expect(plate2.length).toBe(20)

    // Verify all items stay within plate margins
    for (const p of placements) {
      expect(p.localCenterX - 9).toBeGreaterThanOrEqual(DEFAULT_PLATE_MARGIN_MM - 1e-6)
      expect(p.localCenterX + 9).toBeLessThanOrEqual(CREATOR_5_PRO_BED_WIDTH_MM - DEFAULT_PLATE_MARGIN_MM + 1e-6)
      expect(p.localCenterY - 9).toBeGreaterThanOrEqual(DEFAULT_PLATE_MARGIN_MM - 1e-6)
      expect(p.localCenterY + 9).toBeLessThanOrEqual(CREATOR_5_PRO_BED_DEPTH_MM - DEFAULT_PLATE_MARGIN_MM + 1e-6)
    }

    // Verify Plate 2 has the OrcaSlicer horizontal stride offset
    expect(plate2[0].buildCenterX - plate2[0].localCenterX).toBeCloseTo(MULTI_PLATE_STRIDE_X_MM, 4)

    // Verify no pairwise overlap on Plate 1
    for (let i = 0; i < plate1.length; i++) {
      for (let j = i + 1; j < plate1.length; j++) {
        const dx = Math.abs(plate1[i].localCenterX - plate1[j].localCenterX)
        const dy = Math.abs(plate1[i].localCenterY - plate1[j].localCenterY)
        expect(dx >= 18 || dy >= 18).toBe(true)
      }
    }
  })

  test('combined plate export emits multiple plate blocks on overflow', () => {
    const baseGroup = makeTestKeycapGroup(0x64748b, [0xffffff], 18, 18, 8)
    const models: SerializableKeycapModel[] = Array.from({ length: 105 }, (_, i) =>
      extractKeycapModelFromGroup(baseGroup, i + 1, `K${i + 1}`)
    )

    const files = unzipTexts(exportPlateTo3MF(models))
    const modelSettings = files['Metadata/model_settings.config']
    expect(modelSettings).toContain('plater_id" value="1"')
    expect(modelSettings).toContain('plater_id" value="2"')
    expect((modelSettings.match(/<model_instance>/g) ?? []).length).toBe(105)
  })

  test('0.25 mm nozzle profile configures all 4 toolheads and fine-detail line widths', () => {
    const group = makeTestKeycapGroup(0x64748b, [0x000000])
    const singleFiles = unzipTexts(exportKeycapTo3MF(group, 'Bolt', '0.25'))
    const singleSettings = JSON.parse(singleFiles['Metadata/project_settings.config'])

    expect(singleSettings.printer_settings_id).toBe('Flashforge Creator 5 Pro 0.25 nozzle')
    expect(singleSettings.printer_variant).toBe('0.25')
    expect(singleSettings.print_settings_id).toBe('0.12mm Standard @FF C5 0.25 nozzle')
    expect(singleSettings.nozzle_diameter).toEqual(['0.25', '0.25', '0.25', '0.25'])
    expect(singleSettings.filament_settings_id).toEqual([
      'Generic PLA @FF C5P',
      'Generic PLA @FF C5P',
      'Generic PLA @FF C5P',
      'Generic PLA @FF C5P',
    ])
    expect(singleSettings.layer_height).toBe('0.12')
    expect(singleSettings.wall_generator).toBe('arachne')
    expect(singleSettings.line_width).toBe('0.25')
    expect(singleSettings.outer_wall_line_width).toBe('0.24')
    expect(singleSettings.outer_wall_speed).toBe('50')

    // Also verify combined plate export respects nozzleSize = '0.25'
    const models = [extractKeycapModelFromGroup(group, 1, 'Bolt')]
    const plateFiles = unzipTexts(exportPlateTo3MF(models, { nozzleSize: '0.25' }))
    const plateSettings = JSON.parse(plateFiles['Metadata/project_settings.config'])
    expect(plateSettings.printer_settings_id).toBe('Flashforge Creator 5 Pro 0.25 nozzle')
    expect(plateSettings.nozzle_diameter).toEqual(['0.25', '0.25', '0.25', '0.25'])
  })
})
