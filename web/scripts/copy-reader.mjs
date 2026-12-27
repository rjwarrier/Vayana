// The reader engine has one home, reader/engine-web. The web app serves an exact copy of it.
import { cp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

export const engineSource = fileURLToPath(new URL('../../reader/engine-web/src/main/assets', import.meta.url))
export const engineCopy = fileURLToPath(new URL('../public/engine', import.meta.url))

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await rm(engineCopy, { recursive: true, force: true })
  await cp(engineSource, engineCopy, { recursive: true })
}
