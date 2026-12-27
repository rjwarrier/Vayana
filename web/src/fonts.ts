/** What the file of a font is called says which face of the font it is. */
import type { Bytes } from './bytes.ts'

export interface FontFile { family: string; weight: string; italic: boolean; bytes: Bytes }
/** A font of the user's own, with an address for every file of it. [css]: its name in the styles of the app itself. */
export interface OwnFamily { family: string; css: string; faces: { weight: string; italic: boolean; url: string }[] }

/** Its message is for the user. */
export class FontError extends Error {}

const Weights: Record<string, number> = {
  thin: 100, extralight: 200, ultralight: 200, light: 300, regular: 400, normal: 400, book: 400, roman: 400, medium: 500,
  semibold: 600, demibold: 600, bold: 700, extrabold: 800, ultrabold: 800, black: 900, heavy: 900,
}
const Weight = new RegExp(`[-_ ](${Object.keys(Weights).join('|')})$`, 'i')
const Variable = /[-_ ]?variablefont_.*$|[-_ ]?variable$|\[.*\]$/i
const Italic = /[-_ ]?(italic|oblique)$/i

/** "Bitter-BoldItalic.ttf" and "Bitter-Regular.ttf" are two faces of Bitter, and "Bitter[wght].ttf" is all weights of it. */
export function faceOf(fileName: string): Omit<FontFile, 'bytes'> {
  const whole = fileName.replace(/\.\w+$/, '')
  let name = whole.replace(Variable, '')
  const variable = name !== whole
  const italic = Italic.test(name)
  name = name.replace(Italic, '')
  const weight = Weight.exec(name)?.[1]
  name = name.replace(Weight, '').replace(/[-_\s]+/g, ' ').trim()
  return { family: name.slice(0, 80), weight: variable ? '100 900' : String(weight ? Weights[weight.toLowerCase()] : 400), italic }
}
