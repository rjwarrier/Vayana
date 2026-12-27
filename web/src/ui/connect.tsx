import type { TargetedSubmitEvent } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { passphraseKey } from '../crypto/envelope.ts'
import { sends } from '../flags.ts'
import type { SavedConnection, Store } from '../store/db.ts'
import { connect, ConnectionError, readSetupFile, unlock, type Session } from '../sync/connection.ts'
import { GitHubError } from '../sync/github.ts'
import { canSend, type Library } from '../sync/library.ts'
import { text } from '../text.ts'
import { DisconnectButton, Field, NewTabLink, Problem, Screen, Status, useWork } from './parts.tsx'
import { Progress } from './sync.ts'
import { Steps } from './syncing.tsx'

const words = text.connect

/** Such as "Web on Windows": only a suggestion, so a wrong guess does no harm. */
export function suggestedName(): string {
  const system = /iPhone|iPad|Android|Windows|Mac|Linux/.exec(navigator.userAgent)?.[0]
  return system ? `Web on ${system}` : 'Web'
}

function fieldFor(error: unknown): string | undefined {
  if (error instanceof ConnectionError) {
    if (/passphrase/i.test(error.reason)) return 'passphrase'
    if (/deviceName/.test(error.reason)) return 'deviceName'
    if (/SetupFile/.test(error.reason)) return 'file'
  }
  if (error instanceof GitHubError) {
    return { token: 'token', forbidden: 'token', missing: 'repository', branch: 'branch' }[error.reason as string]
  }
  return undefined
}

const KeepUnlocked = () => <Field name="keep" type="checkbox" label={text.keep.label} hint={text.keep.hint} />

const Passphrase = ({ hint }: { hint?: string }) =>
  <Field name="passphrase" type="password" label={words.passphrase} hint={hint} autocomplete="current-password" required />

const Token = ({ optional }: { optional: boolean }) => (
  <Field name="token" type="password" autocomplete="off" required={!optional} maxLength={1024}
    label={optional ? words.ownToken : words.token} hint={optional ? words.ownTokenHint : sends.size > 0 ? words.tokenHintWrite : words.tokenHint}>
    <NewTabLink href="https://github.com/settings/personal-access-tokens/new">{words.makeToken}</NewTabLink>
  </Field>
)

type OnConnected = (session: Session, library: Library) => void

const Note = ({ children }: { children?: string }) => children ? (
  <p class="note" role="status">
    {children} <NewTabLink href="https://github.com/settings/personal-access-tokens">{text.disconnect.tokens}</NewTabLink>
  </p>
) : null

/** The first screen: nobody has to have an account to read a book. */
export function WelcomeScreen({ note, onStart, onConnect }: { note?: string; onStart: () => Promise<void>; onConnect: () => void }) {
  const own = text.welcome
  const { busy, problem, run } = useWork()
  return (
    <Screen title={own.title}>
      <Note>{note}</Note>
      <p>{own.intro}</p>
      <div class="ways">
        <section class="panel">
          <h2>{own.here}</h2>
          <p class="hint">{own.hereHint}</p>
          <button type="button" disabled={busy} onClick={() => void run(onStart)}>{own.start}</button>
        </section>
        <section class="panel">
          <h2>{own.synced}</h2>
          <p class="hint">{own.syncedHint}</p>
          <button type="button" class="quiet" onClick={onConnect}>{own.connect}</button>
        </section>
      </div>
      <Problem error={problem} />
    </Screen>
  )
}

export const ConnectScreen = ({ note, onBack, ...form }: { store: Store; api?: string; note?: string; onBack: (() => void) | null; onConnected: OnConnected }) => (
  <Screen title={words.title}>
    {onBack && <p><button type="button" class="quiet small" onClick={onBack}>{text.nav.back}</button></p>}
    <Note>{note}</Note>
    <p>{words.intro} {sends.size === 0 && words.onlyReads}</p>
    <ConnectForm {...form} />
  </Screen>
)

export function ConnectForm({ store, api, onConnected }: { store: Store; api?: string; onConnected: OnConnected }) {
  const [byFile, setByFile] = useState(true)
  const { busy, problem, form, run } = useWork(fieldFor)
  const progress = useMemo(() => new Progress(), [])
  const isPublic = problem instanceof ConnectionError && problem.reason === 'publicRepository'

  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const value = (name: string) => String(data.get(name) ?? '').trim()
    const allowPublic = (event.submitter as HTMLButtonElement | null)?.name === 'public'
    void run(async () => {
      progress.start()
      const passphrase = await passphraseKey(String(data.get('passphrase')))
      const repository = byFile ? await readSetupFile(data.get('file') as File, passphrase)
        : { owner: value('owner'), repository: value('repository'), branch: value('branch'), token: '' }
      const { session, library } = await connect(store, {
        repository: { ...repository, token: value('token') || repository.token },
        passphrase, deviceName: value('deviceName'), keepUnlocked: data.has('keep'), allowPublic,
      }, api, progress.step)
      onConnected(session, library)
    })
  }

  return (
    <form ref={form} onSubmit={submit}>
      <fieldset class="choice" disabled={busy}>
        <legend>{words.method}</legend>
        {[true, false].map(option => (
          <label key={String(option)}>
            <input type="radio" name="method" checked={byFile === option} onChange={() => setByFile(option)} />
            {option ? words.byFile : words.byHand}
          </label>
        ))}
      </fieldset>
      <fieldset disabled={busy}>
        {byFile ? <Field key="file" name="file" type="file" label={words.file} hint={words.fileHint} required /> : (
          <>
            <Field name="owner" label={words.owner} hint={words.ownerHint} pattern="[A-Za-z0-9_\-]{1,100}" required
              autocomplete="off" autocapitalize="none" spellcheck={false} />
            <Field name="repository" label={words.repository} hint={words.repositoryHint}
              pattern="[A-Za-z0-9_.\-]{1,100}" required autocomplete="off" autocapitalize="none" spellcheck={false} />
            <Field name="branch" label={words.branch} hint={words.branchHint} pattern="[A-Za-z0-9_.\/\-]{1,255}"
              defaultValue="main" required autocomplete="off" autocapitalize="none" spellcheck={false} />
            <Token optional={false} />
          </>
        )}
        <Passphrase hint={words.passphraseHint} />
        {byFile && <Token optional />}
        <Field name="deviceName" label={words.deviceName} defaultValue={suggestedName()} maxLength={120} required />
        <KeepUnlocked />
      </fieldset>
      <Problem error={problem} />
      <div class="actions">
        <button type="submit" disabled={busy}>{words.submit}</button>
        {isPublic && <button type="submit" class="danger" name="public">{words.publicAnyway}</button>}
      </div>
      <Status>{busy && words.busy}</Status>
      {busy && <Steps progress={progress} />}
    </form>
  )
}

export function UnlockScreen({ store, api, connection, onUnlocked, onDisconnect }: {
  store: Store; api?: string; connection: SavedConnection
  onUnlocked: (session: Session) => void; onDisconnect: () => Promise<void>
}) {
  const { busy, problem, form, run } = useWork(fieldFor)
  const [waiting, setWaiting] = useState(0)
  useEffect(() => void store.outbox().then(all => setWaiting(all.filter(canSend(sends)).length)), [])

  function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void run(async () => {
      const passphrase = await passphraseKey(String(data.get('passphrase')))
      onUnlocked(await unlock(store, connection, passphrase, data.has('keep'), api))
    })
  }

  return (
    <Screen title={text.unlock.title}>
      <p class="place">{connection.owner}/{connection.repository}</p>
      <form ref={form} onSubmit={submit}>
        <fieldset disabled={busy}>
          <Passphrase />
          <KeepUnlocked />
        </fieldset>
        <Problem error={problem} />
        <div class="actions">
          <button type="submit" disabled={busy}>{text.unlock.submit}</button>
          <DisconnectButton onDisconnect={onDisconnect} waiting={waiting} />
        </div>
        <Status>{busy && text.unlock.busy}</Status>
      </form>
      <p class="hint">{text.unlock.visible}</p>
    </Screen>
  )
}
