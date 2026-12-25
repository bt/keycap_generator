export const CREATOR_5_PRO_BED_WIDTH_MM = 256
export const CREATOR_5_PRO_BED_DEPTH_MM = 256
export const CREATOR_5_PRO_BED_HEIGHT_MM = 256

export const DEFAULT_PLATE_MARGIN_MM = 12
export const DEFAULT_PART_SPACING_MM = 4

/**
 * OrcaSlicer / Flash Studio horizontal stride between adjacent build plates
 * (bed_width * 1.2 = 307.2 mm for a 256 mm bed).
 */
export const MULTI_PLATE_STRIDE_X_MM = CREATOR_5_PRO_BED_WIDTH_MM * 1.2

export interface PlatePackItem {
  keyIndex: number
  widthMm: number
  depthMm: number
}

export interface PlatePackOptions {
  bedWidthMm?: number
  bedDepthMm?: number
  marginMm?: number
  spacingMm?: number
  multiPlateStrideXMm?: number
}

export interface PlatePlacement {
  keyIndex: number
  /** 1-based plate number */
  plateIndex: number
  /** Center X on the item's own plate (0..bedWidthMm) */
  localCenterX: number
  /** Center Y on the item's own plate (0..bedDepthMm) */
  localCenterY: number
  /** Center X in 3MF build space (includes multi-plate X stride) */
  buildCenterX: number
  /** Center Y in 3MF build space */
  buildCenterY: number
}

interface RawPlacement {
  keyIndex: number
  plateIndex: number
  rawCenterX: number
  rawCenterY: number
}

/**
 * Packs keycap footprints row-by-row (shelf packing) onto one or more
 * 256 x 256 mm FlashForge Creator 5 Pro build plates, preserving key order
 * and centering the packed group on each plate.
 */
export function packKeycapsOntoPlates(items: PlatePackItem[], options: PlatePackOptions = {}): PlatePlacement[] {
  if (items.length === 0) return []

  const bedWidth = options.bedWidthMm ?? CREATOR_5_PRO_BED_WIDTH_MM
  const bedDepth = options.bedDepthMm ?? CREATOR_5_PRO_BED_DEPTH_MM
  const margin = options.marginMm ?? DEFAULT_PLATE_MARGIN_MM
  const spacing = options.spacingMm ?? DEFAULT_PART_SPACING_MM
  const strideX = options.multiPlateStrideXMm ?? bedWidth * 1.2

  const usableWidth = Math.max(1, bedWidth - margin * 2)
  const usableDepth = Math.max(1, bedDepth - margin * 2)

  const rawPlacements: RawPlacement[] = []
  const plateUsedExtent = new Map<number, { maxX: number; maxY: number }>()

  let plateIndex = 1
  let cursorX = 0
  let cursorY = 0
  let rowHeight = 0

  for (const item of items) {
    const w = Math.max(0.1, item.widthMm)
    const d = Math.max(0.1, item.depthMm)

    // Wrap to next row if this item would exceed the usable width
    if (cursorX > 0 && cursorX + w > usableWidth) {
      cursorX = 0
      cursorY += rowHeight + spacing
      rowHeight = 0
    }

    // Spill onto next plate if this row would exceed the usable depth
    if (cursorY > 0 && cursorY + d > usableDepth) {
      plateIndex++
      cursorX = 0
      cursorY = 0
      rowHeight = 0
    }

    const rawCenterX = cursorX + w / 2
    const rawCenterY = cursorY + d / 2
    rawPlacements.push({
      keyIndex: item.keyIndex,
      plateIndex,
      rawCenterX,
      rawCenterY,
    })

    const extent = plateUsedExtent.get(plateIndex) ?? { maxX: 0, maxY: 0 }
    extent.maxX = Math.max(extent.maxX, cursorX + w)
    extent.maxY = Math.max(extent.maxY, cursorY + d)
    plateUsedExtent.set(plateIndex, extent)

    cursorX += w + spacing
    rowHeight = Math.max(rowHeight, d)
  }

  return rawPlacements.map(p => {
    const extent = plateUsedExtent.get(p.plateIndex)!
    const offsetX = Math.max(0, (bedWidth - extent.maxX) / 2)
    const offsetY = Math.max(0, (bedDepth - extent.maxY) / 2)

    const localCenterX = offsetX + p.rawCenterX
    const localCenterY = offsetY + p.rawCenterY

    return {
      keyIndex: p.keyIndex,
      plateIndex: p.plateIndex,
      localCenterX,
      localCenterY,
      buildCenterX: localCenterX + (p.plateIndex - 1) * strideX,
      buildCenterY: localCenterY,
    }
  })
}
