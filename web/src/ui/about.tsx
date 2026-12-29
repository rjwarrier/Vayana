/** The app and who makes it, as in the Android app's settings (SettingsAbout.kt). */
import { useState } from 'preact/hooks'
import { text } from '../text.ts'
import { Icon, Mark, NewTabLink, Problem, Status, useWork } from './parts.tsx'

/** The commit this was built from. Vite writes it in. */
declare const __COMMIT__: string
/** The app version from package.json, matching the Android release name. */
declare const __VERSION__: string

const words = text.about
const Links = {
  source: 'https://github.com/rjwarrier/Vayana',
  guide: 'https://github.com/rjwarrier/Vayana/blob/main/docs/USER_GUIDE.md',
  releases: 'https://github.com/rjwarrier/Vayana/releases',
  support: 'https://www.buymeacoffee.com/ranjithj',
}
const Apps: Record<keyof typeof words.apps, [address: string, icon: string]> = {
  ultra: ['https://play.google.com/store/apps/details?id=com.ultra.reminders', 'M12 6a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 9v4l2.5 2M3 6l3-3M21 6l-3-3'],
  yaja: ['https://play.google.com/store/apps/details?id=com.mj.yaja', 'M6 3h12v18H6zM9.5 3v8l2.5-2 2.5 2V3'],
  yata: ['https://github.com/rjwarrier/yata/releases', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12l3 3 5-6'],
  assetrack: ['https://play.google.com/store/apps/details?id=com.mj.assetrack', 'M4 4h16v5H4zM5.5 9v11h13V9M10 13h4'],
}

function Share() {
  const [copied, setCopied] = useState(false)
  const { problem, run } = useWork()
  return (
    <>
      <button type="button" class="quiet" onClick={() => void run(async () => {
        if ('share' in navigator) {
          await navigator.share({ text: words.shareText, url: Links.releases }).catch(error => {
            if (error.name !== 'AbortError') throw error // the user changed their mind
          })
          return
        }
        await (navigator as Navigator).clipboard.writeText(`${words.shareText}\n\n${Links.releases}`)
        setCopied(true)
      })}>{words.share}</button>
      <Status>{copied && text.notebook.copied}</Status>
      <Problem error={problem} />
    </>
  )
}

export const About = () => (
  <div class="about-app">
    <div class="panel">
      <Mark />
      <p class="app-name">vayana</p>
      <p class="hint">{words.tagline}</p>
      <p>{words.what}</p>
      <p class="badge">v{__VERSION__}</p>
      <p class="badge">{words.build} {__COMMIT__}</p>
      <div class="actions">
        {(['source', 'guide', 'releases'] as const).map(name => <NewTabLink key={name} href={Links[name]}>{words[name]}</NewTabLink>)}
      </div>
      <p><b>{words.credit}</b></p>
      <p class="hint">{words.madeIn}</p>
    </div>
    <div class="actions">
      <NewTabLink href={Links.support}>{words.support}</NewTabLink>
      <Share />
    </div>
    <section>
      <h2>{words.otherApps}</h2>
      <ul class="apps">
        {(Object.keys(Apps) as (keyof typeof Apps)[]).map(name => (
          <li key={name}>
            <a class="panel" href={Apps[name][0]} target="_blank" rel="noopener noreferrer">
              <Icon path={Apps[name][1]} />
              <span class="words"><b>{words.apps[name][0]}</b><span>{words.apps[name][1]}</span></span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  </div>
)
