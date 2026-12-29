/**
 * The picture an iPad or iPhone shows while the app on its Home Screen starts. It only takes one of exactly the size of
 * its screen, so it is drawn here, on the device, instead of keeping a file for every model and colour. Safari reads the
 * links at the moment the app is added.
 */
import { canGoHome } from './device.ts'
import { appIcon, appTheme, iconFile, onTheme, shownColor } from './theme.ts'

const IconShare = 0.2

export async function drawLaunchScreens(): Promise<void> {
  const icon = new Image()
  icon.src = iconFile(appIcon(), '-512.png')
  await icon.decode()
  const [short, long] = [Math.min(screen.width, screen.height), Math.max(screen.width, screen.height)]
  const theme = appTheme()
  const schemes = theme === 'system' ? ['light', 'dark'] as const : [theme === 'light' ? 'light' as const : 'dark' as const]
  const links = schemes.flatMap(scheme => (['portrait', 'landscape'] as const).map(orientation => {
    const canvas = document.createElement('canvas')
    const [width, height] = orientation === 'portrait' ? [short, long] : [long, short]
    canvas.width = Math.round(width * devicePixelRatio)
    canvas.height = Math.round(height * devicePixelRatio)
    const context = canvas.getContext('2d')!
    context.fillStyle = shownColor('page', scheme)
    context.fillRect(0, 0, canvas.width, canvas.height)
    const size = Math.round(canvas.width < canvas.height ? canvas.width * IconShare : canvas.height * IconShare)
    const [left, top] = [(canvas.width - size) / 2, (canvas.height - size) / 2]
    context.beginPath()
    context.roundRect(left, top, size, size, size * 0.22)
    context.clip()
    context.drawImage(icon, left, top, size, size)
    const link = document.createElement('link')
    link.rel = 'apple-touch-startup-image'
    link.media = `screen and (device-width: ${short}px) and (device-height: ${long}px) and (-webkit-device-pixel-ratio: ${devicePixelRatio})`
      + ` and (orientation: ${orientation})${schemes.length > 1 ? ` and (prefers-color-scheme: ${scheme})` : ''}`
    link.href = canvas.toDataURL('image/png')
    canvas.width = canvas.height = 0
    return link
  }))
  document.querySelectorAll('link[rel=apple-touch-startup-image]').forEach(old => old.remove())
  document.head.append(...links)
}

export function startLaunchScreens(): void {
  if (!canGoHome) return
  let timer = 0
  const later = () => {
    clearTimeout(timer)
    timer = window.setTimeout(() => void drawLaunchScreens().catch(() => undefined), 1500)
  }
  later()
  onTheme(later)
}
