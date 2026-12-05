/**
 * Sprocket the reindeer as pixels: an 18 by 20 sprite, his eyes and a touch
 * or two set by his face. The terminal draws him as half-block cells, two
 * pixels to a cell; the other surfaces as an SVG.
 */

/** Sprocket's faces, one for each thing he can make of the folders. */
export type Face = 'happy' | 'smug' | 'lost' | 'snowed' | 'sleepy' | 'cross' | 'curious'

// One letter a pixel, `.` for none; `#` marks the eyes, drawn per face.
const SPRITE = [
  '..A............A..',
  '..A.A........A.A..',
  'A.AA..........AA.A',
  '.AAA..........AAA.',
  '...AA.DDDDDD.AA...',
  '....ADBBBBBBDA....',
  'DDD.DBBBBBBBBD.DDD',
  'DLBDBBBBBBBBBBDBLD',
  '.DLBBBBBBBBBBBBLD.',
  '..DDB###BB###BDD..',
  '...DB###BB###BD...',
  '...DB###BB###BD...',
  '...DBPLLLLLLPBD...',
  '...DBLLLnNLLLBD...',
  '....DBLLNNLLBD....',
  '.....DDLLLLDD.....',
  '....DGGGGGGGGD....',
  '...DBGGBBBBBBBD...',
  '...DBGLLLLLLBBD...',
  '...DHHD....DHHD...',
]

export const SPRITE_WIDTH = 18
export const SPRITE_HEIGHT = 20

const PALETTE: Record<string, number> = {
  A: 0x7a4a24, // antlers
  D: 0x3b2314, // outline
  B: 0xb87333, // coat
  L: 0xf2d2a9, // muzzle and chest
  E: 0x1e120a, // eyes
  W: 0xffffff, // the shine in an eye
  N: 0xe0262b, // nose
  n: 0xff7878, // the shine on the nose
  P: 0xec8c82, // cheeks
  G: 0x2e8b3a, // scarf
  H: 0x2a1a10, // hooves
  S: 0xf5f8ff, // snow
  Y: 0xffe278, // the nose's glow
}

type EyeName = 'happy' | 'open' | 'round' | 'sleepy' | 'cross'

// Three by three, `.` for the coat.
const EYES: Record<EyeName, readonly [string, string, string]> = {
  happy: ['.E.', 'E.E', '...'],
  open: ['EE.', 'EWE', '.EE'],
  round: ['.E.', 'EWE', '.E.'],
  sleepy: ['...', '...', 'EEE'],
  cross: ['E.E', '.E.', 'E.E'],
}

const FACES: Record<Face, { left: EyeName; right: EyeName; isGlowing?: true; isSnowy?: true }> = {
  happy: { left: 'happy', right: 'happy' },
  smug: { left: 'sleepy', right: 'happy' },
  lost: { left: 'round', right: 'round', isGlowing: true },
  snowed: { left: 'open', right: 'open', isSnowy: true },
  sleepy: { left: 'sleepy', right: 'sleepy' },
  cross: { left: 'cross', right: 'cross' },
  curious: { left: 'open', right: 'open' },
}

const EYE_TOP = 9
const LEFT_EYE = 5
const RIGHT_EYE = 10
// The muzzle around the nose, lit when his nose finds a lost folder.
const GLOW: readonly (readonly [number, number])[] = [
  [12, 7], [12, 8], [12, 9], [12, 10], [13, 7], [13, 10], [14, 7], [14, 10], [15, 8], [15, 9],
]
// Antler tips and the top of his head.
const SNOW: readonly (readonly [number, number])[] = [
  [0, 2], [0, 15], [1, 4], [1, 13], [2, 0], [2, 17], [4, 6], [4, 7], [4, 8], [4, 9], [4, 10], [4, 11],
]

/** A pixel: `0xRRGGBB`, or `undefined` where nothing is drawn. */
export type Pixel = number | undefined

/** The sprite for a face, row by row. */
export function sprocketPixels(face: Face): Pixel[][] {
  const { left, right, isGlowing, isSnowy } = FACES[face]
  const letters = SPRITE.map(row => row.split(''))
  const at = (y: number, x: number) => letters[y]?.[x]
  const set = (y: number, x: number, letter: string) => {
    const row = letters[y]
    if (row !== undefined) row[x] = letter
  }
  EYES[left].forEach((line, dy) => [...line].forEach((letter, dx) => set(EYE_TOP + dy, LEFT_EYE + dx, letter.replace('.', 'B'))))
  EYES[right].forEach((line, dy) => [...line].forEach((letter, dx) => set(EYE_TOP + dy, RIGHT_EYE + dx, letter.replace('.', 'B'))))
  if (isGlowing) for (const [y, x] of GLOW) if (at(y, x) === 'L') set(y, x, 'Y')
  if (isSnowy) for (const [y, x] of SNOW) set(y, x, 'S')

  return letters.map(row => row.map(letter => PALETTE[letter]))
}

/** The terminal's own color in a Raster cell. */
const DEFAULT_COLOR = 0x01000000
const UPPER_HALF = 0x2580
const LOWER_HALF = 0x2584
const SPACE = 0x20

/**
 * The pixels as a Raster's cells, two rows to a cell: `▀` drawn in the top
 * pixel's color over the bottom one's, `▄` when only the bottom is drawn.
 */
export function rasterCells(pixels: readonly (readonly Pixel[])[]): { columns: number; rows: number; cells: string } {
  const columns = pixels[0]?.length ?? 0
  const rows = Math.ceil(pixels.length / 2)
  const words: number[] = []
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const top = pixels[row * 2]?.[column]
      const bottom = pixels[row * 2 + 1]?.[column]
      if (top === undefined && bottom === undefined) words.push(SPACE, DEFAULT_COLOR, DEFAULT_COLOR)
      else if (top === undefined) words.push(LOWER_HALF, bottom ?? DEFAULT_COLOR, DEFAULT_COLOR)
      else words.push(UPPER_HALF, top, bottom ?? DEFAULT_COLOR)
    }
  }

  return { columns, rows, cells: encodeCells(words) }
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Little-endian u32 words as padded base64, as a Raster's `cells` takes them. */
export function encodeCells(words: readonly number[]): string {
  const bytes: number[] = []
  for (const word of words) bytes.push(word & 0xff, (word >>> 8) & 0xff, (word >>> 16) & 0xff, (word >>> 24) & 0xff)
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i] ?? 0, bytes[i + 1], bytes[i + 2]]
    const chunk = (a << 16) | ((b ?? 0) << 8) | (c ?? 0)
    out += BASE64.charAt((chunk >> 18) & 63) + BASE64.charAt((chunk >> 12) & 63)
    out += b === undefined ? '=' : BASE64.charAt((chunk >> 6) & 63)
    out += c === undefined ? '=' : BASE64.charAt(chunk & 63)
  }

  return out
}

/** The pixels as an SVG, `scale` CSS pixels to a sprite pixel, a run of one color one rect. */
export function svgOf(pixels: readonly (readonly Pixel[])[], scale: number): string {
  const width = (pixels[0]?.length ?? 0) * scale
  const height = pixels.length * scale
  const rects: string[] = []
  pixels.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      const color = row[x]
      let end = x + 1
      while (end < row.length && row[end] === color) end++
      if (color !== undefined) {
        const fill = `#${color.toString(16).padStart(6, '0')}`
        rects.push(`<rect x="${x}" y="${y}" width="${end - x}" height="1" fill="${fill}"/>`)
      }
      x = end
    }
  })

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${pixels[0]?.length ?? 0} ${pixels.length}" shape-rendering="crispEdges">${rects.join('')}</svg>`
  )
}
