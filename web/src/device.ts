/** What only iPads and iPhones need. An iPad says that it is a Mac, which has no touch screen. All browsers there are Safari inside. */
export const isAppleTouch = 'standalone' in navigator && navigator.maxTouchPoints > 1
/** In a browser tab there, where Vayana can still be put on the Home Screen. */
export const canGoHome = isAppleTouch && (navigator as { standalone?: boolean }).standalone === false
