/**
 * PDF pages in the colours of the theme for Safari, whose canvas has no `filter`. pdf.js colours a finished page by
 * drawing the canvas on itself through one; without it that step changes nothing, and dark mode shows white pages.
 */
export function supplyPageColors(): void {
  const { drawImage } = CanvasRenderingContext2D.prototype
  if (Reflect.has(CanvasRenderingContext2D.prototype, 'filter')) return
  CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...drawn: unknown[]) {
    // The browser does not know this property, so it holds what pdf.js put there.
    if (drawn[0] === this.canvas && String(this.filter).includes('_hcm_filter')) recolor(this)
    else (drawImage as (...drawn: unknown[]) => void).apply(this, drawn)
  }
}

/** Black becomes the colour of the ink and white that of the page, which the host has put on this document. */
function recolor(context: CanvasRenderingContext2D): void {
  const { color, backgroundColor } = getComputedStyle(document.documentElement)
  const numbers = (value: string) => value.match(/\d+/g)!.slice(0, 3).map(Number)
  const [ink, page] = [numbers(color), numbers(backgroundColor)]
  const dark = ink[1]! > page[1]!
  const [low, high] = dark ? [page, ink] : [ink, page]
  const fill = (operation: GlobalCompositeOperation, [red, green, blue]: number[]) => {
    context.globalCompositeOperation = operation
    context.fillStyle = `rgb(${red}, ${green}, ${blue})`
    context.fillRect(0, 0, context.canvas.width, context.canvas.height)
  }
  context.save()
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalAlpha = 1
  fill('saturation', [128, 128, 128])
  if (dark) fill('difference', [255, 255, 255])
  fill('multiply', high.map((value, index) => Math.max(0, value - low[index]!)))
  fill('lighter', low)
  context.restore()
}
