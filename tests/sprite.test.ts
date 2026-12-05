import { describe, expect, test } from 'claude-code/testing'

import type { Face } from '../hooks/sprite'
import { SPRITE_HEIGHT, SPRITE_WIDTH, encodeCells, rasterCells, sprocketPixels, svgOf } from '../hooks/sprite'

const FACES: Face[] = ['happy', 'smug', 'lost', 'snowed', 'sleepy', 'cross', 'curious']
const RED = 0xff0000
const BLUE = 0x0000ff
const GREEN = 0x00ff00
const GLOW = 0xffe278
const SNOW = 0xf5f8ff

describe('the sprite', () => {
  test('every face is 18 by 20, every pixel drawn or left out', () => {
    for (const face of FACES) {
      const pixels = sprocketPixels(face)

      expect(pixels).toHaveLength(SPRITE_HEIGHT)
      expect(new Set(pixels.map(row => row.length))).toEqual(new Set([SPRITE_WIDTH]))
      expect(pixels.flat().every(pixel => pixel === undefined || (pixel >= 0 && pixel <= 0xffffff))).toBe(true)
    }
  })

  test('each face looks different', () => {
    const drawn = new Set(FACES.map(face => JSON.stringify(sprocketPixels(face))))

    expect(drawn.size).toBe(FACES.length)
  })

  test('his nose glows only for a lost folder, and snow falls only when snowed in', () => {
    const has = (face: Face, color: number) => sprocketPixels(face).flat().includes(color)

    expect(FACES.filter(face => has(face, GLOW))).toEqual(['lost'])
    expect(FACES.filter(face => has(face, SNOW))).toEqual(['snowed'])
  })
})

describe('raster cells', () => {
  test('encode little-endian words as padded base64', () => {
    // The mod API's own example: one orange full block on the default background.
    expect(encodeCells([0x2588, 0xff8800, 0x01000000])).toBe('iCUAAACI/wAAAAAB')
  })

  test('two pixels to a cell: ▀ over the bottom color, ▄ when only the bottom is drawn', () => {
    const { columns, rows, cells } = rasterCells([
      [RED, undefined],
      [BLUE, GREEN],
    ])

    expect([columns, rows]).toEqual([2, 1])
    expect(cells).toBe(encodeCells([0x2580, RED, BLUE, 0x2584, GREEN, 0x01000000]))
  })

  test('an empty cell is a space in the terminal colors, and an odd row gets a blank bottom', () => {
    const { rows, cells } = rasterCells([[undefined], [undefined], [RED]])

    expect(rows).toBe(2)
    expect(cells).toBe(encodeCells([0x20, 0x01000000, 0x01000000, 0x2580, RED, 0x01000000]))
  })

  test('Sprocket takes 18 columns and 10 rows', () => {
    const { columns, rows } = rasterCells(sprocketPixels('happy'))

    expect([columns, rows]).toEqual([18, 10])
  })
})

describe('svg', () => {
  test('one rect per run of a color, scaled, with crisp edges', () => {
    const svg = svgOf(
      [
        [RED, RED, undefined],
        [undefined, BLUE, BLUE],
      ],
      4,
    )

    expect(svg).toContain('width="12" height="8" viewBox="0 0 3 2" shape-rendering="crispEdges"')
    expect(svg).toContain('<rect x="0" y="0" width="2" height="1" fill="#ff0000"/>')
    expect(svg).toContain('<rect x="1" y="1" width="2" height="1" fill="#0000ff"/>')
    expect(svg.match(/<rect/g)).toHaveLength(2)
  })
})
