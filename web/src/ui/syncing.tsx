/** What a sync is doing, and how often there is one while reading. */
import { useEffect, useState } from 'preact/hooks'
import { text } from '../text.ts'
import { Problem, Select, Sheet } from './parts.tsx'
import { Minutes, type Progress, type Sync } from './sync.ts'

const Stages = ['prepare', 'read', 'send', 'save'] as const

export function useProgress(progress: Progress) {
  const [, redraw] = useState(0)
  useEffect(() => progress.listen(() => redraw(count => count + 1)), [progress])
  return progress.now
}

/** The four steps, and a bar for all of them. */
export function Steps({ progress }: { progress: Progress }) {
  const { step, state, sent } = useProgress(progress)
  const words = text.syncing
  const at = Stages.indexOf(step.stage)
  const part = step.total ? step.done! / step.total : 0
  return (
    <>
      <progress aria-label={words.title} value={state === 'done' ? 1 : (at + part) / Stages.length} />
      <ol class="steps">
        {Stages.map((stage, index) => {
          const now = state === 'done' || index < at ? 'done' : index > at ? 'waiting' : state === 'failed' ? 'failed' : 'running'
          const detail = stage === 'send' && now === 'done' ? sent ? text.log.sent(sent) : words.nothing
            : now === 'running' && stage === 'read' && step.total ? words.part(step.done!, step.total)
            : now === 'running' && step.files ? words.files(step.done! + 1, step.total!) : words.states[now]
          return (
            <li key={stage} class={now}>
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d={{ done: 'M6 12.5l4 4 8-9', failed: 'M7 7l10 10M17 7 7 17', running: 'M12 4a8 8 0 1 1-8 8', waiting: 'M12 11.9v.2' }[now]} />
              </svg>
              <b>{words.stages[stage]}</b>
              <span class="hint">{detail}</span>
            </li>
          )
        })}
      </ol>
    </>
  )
}

/** [last] says in words when the last sync was. */
export function SyncWindow({ sync, last }: { sync: Sync; last: string }) {
  const words = text.syncing
  const { state, received, problem } = useProgress(sync.progress)
  return (
    <Sheet title={words.title} onClose={sync.hide}>
      <div role="status">
        <p><b>{state === 'running' ? text.sync.busy : state === 'failed' ? text.state.failed : received ? text.log.received : words.newest}</b></p>
        {state === 'done' && <p class="hint">{last}</p>}
      </div>
      <Steps progress={sync.progress} />
      <Problem error={state === 'failed' ? problem : null} />
      {state === 'running' && <p class="hint">{words.hideHint}</p>}
      <div class="actions">
        {state === 'failed' && <button type="button" onClick={sync.show}>{text.tryAgain}</button>}
        <button type="button" class="quiet" onClick={sync.hide}>{state === 'running' ? words.hide : text.reader.close}</button>
      </div>
      <AutoSync sync={sync} />
    </Sheet>
  )
}

export function AutoSync({ sync }: { sync: Sync }) {
  const words = text.autoSync
  return (
    <div class="auto-sync">
      <Select id="auto-sync" label={words.title} value={String(sync.minutes)} options={Minutes.map(minutes => [String(minutes), words.every(minutes)])}
        onChange={minutes => sync.setMinutes(Number(minutes))} />
      <p class="hint">{words.hint}</p>
    </div>
  )
}
