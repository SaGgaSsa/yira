import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  composeProjectName,
  ENVIRONMENT_LIMITS,
  isEnvironmentId,
  normalizeEnvironments,
  sameEnvironmentName,
} from '@shared/environments'
import type {
  DbxConnection,
  DbxConnectionsResult,
  Environment,
  EnvironmentVariablesMode,
} from '@shared/environments'
import type { WorkspaceMetadata } from '@shared/types'
import { leaveUnsavedChanges, useUnsavedChanges } from '@/hooks/useUnsavedChanges'
import { requestConfirm } from '../AppDialogHost'
import { MultiSelectMenu, SelectMenu } from '../SelectMenu'
import { SegmentedControl, SettingsGroup, settingsButtonClass, settingsFieldClass } from './controls'

interface EnvironmentsSettingsProps {
  value: Environment[]
  onChange: (environments: Environment[]) => void
}

/** The id of the environment in the form, `new` to add one, or null when the form is closed. */
type Editing = string | null

const NEW = 'new'
const focusClass = 'focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const primaryButtonClass = `inline-flex shrink-0 items-center rounded-full bg-accent px-3.5 py-1.5 text-sm text-(--accent-text) transition-colors hover:bg-(--accent-hover) ${focusClass}`
const deleteButtonClass = `inline-flex shrink-0 items-center rounded-full border border-danger/40 px-3.5 py-1.5 text-sm text-danger transition-colors hover:bg-danger/10 ${focusClass}`
const labelClass = 'text-sm text-text-display'
const hintClass = 'text-xs leading-5 text-text-secondary'

function useDbxConnections(): {
  result: DbxConnectionsResult | null
  loading: boolean
  load: () => void
} {
  const [state, setState] = useState<{ result: DbxConnectionsResult | null; loading: boolean }>({
    result: null,
    loading: true,
  })
  const requestRef = useRef(0)

  // The previous result stays while loading, so the warnings of the list do not blink.
  const load = useCallback((): void => {
    const request = ++requestRef.current
    setState((current) => ({ ...current, loading: true }))
    void window.electron.environments.listConnections()
      .catch((error: unknown): DbxConnectionsResult => ({
        status: 'error',
        message: error instanceof Error ? error.message : String(error),
      }))
      .then((result) => {
        if (request === requestRef.current) setState({ result, loading: false })
      })
  }, [])

  useEffect(() => {
    load()
    return () => {
      requestRef.current += 1
    }
  }, [load])

  return { ...state, load }
}

export function EnvironmentsSettings({ value, onChange }: EnvironmentsSettingsProps): React.ReactElement {
  const { t } = useTranslation()
  const [editing, setEditing] = useState<Editing>(null)
  const [workspaces, setWorkspaces] = useState<WorkspaceMetadata[] | null>(null)
  const [missingFiles, setMissingFiles] = useState<string[]>([])
  const connections = useDbxConnections()

  useEffect(() => {
    let active = true
    window.electron.workspace.list()
      .then((list) => {
        if (active) setWorkspaces(list)
      })
      .catch(() => {
        if (active) setWorkspaces([])
      })
    return () => {
      active = false
    }
  }, [])

  // Checked again when the form closes: the file may have been created meanwhile.
  const paths = JSON.stringify(value.map((environment) => environment.variablesFile).filter(Boolean))
  useEffect(() => {
    let active = true
    const files = JSON.parse(paths) as string[]
    if (files.length === 0) {
      setMissingFiles([])
      return
    }
    window.electron.environments.missingFiles(files)
      .then((missing) => {
        if (active) setMissingFiles(missing)
      })
      .catch(() => {
        if (active) setMissingFiles([])
      })
    return () => {
      active = false
    }
  }, [editing, paths])

  const open = (next: Editing): void => {
    leaveUnsavedChanges(() => {
      setEditing(next)
      if (next !== null) connections.load()
    })
  }

  const save = (environment: Environment): void => {
    onChange(value.some((other) => other.id === environment.id)
      ? value.map((other) => (other.id === environment.id ? environment : other))
      : [...value, environment])
    setEditing(null)
  }

  const remove = async (environment: Environment): Promise<void> => {
    const confirmed = await requestConfirm({
      title: t('environments.deleteTitle', { name: environment.name }),
      message: t('environments.deleteMessage'),
      warning: t('environments.deleteWarning'),
      confirmLabel: t('environments.delete'),
      danger: true,
    })
    if (!confirmed) return
    onChange(value.filter((other) => other.id !== environment.id))
    setEditing(null)
  }

  const full = value.length >= ENVIRONMENT_LIMITS.environments
  const form = (environment: Environment | null): React.ReactElement => (
    <EnvironmentForm
      key={environment?.id ?? NEW}
      environment={environment}
      others={value.filter((other) => other.id !== environment?.id)}
      workspaces={workspaces}
      connections={connections}
      onSave={save}
      onCancel={() => setEditing(null)}
      onDelete={environment ? () => { void remove(environment) } : undefined}
    />
  )

  return (
    <div className="space-y-6">
      <SettingsGroup description={t('environments.description')}>
        {value.length === 0 && editing !== NEW && (
          <p className="px-4 py-3 text-sm text-text-secondary">{t('environments.empty')}</p>
        )}
        {value.map((environment) => (
          editing === environment.id
            ? form(environment)
            : (
              <EnvironmentRow
                key={environment.id}
                environment={environment}
                workspaces={workspaces}
                connections={connections.result?.status === 'ok' ? connections.result.connections : null}
                fileMissing={missingFiles.includes(environment.variablesFile)}
                onEdit={() => open(environment.id)}
              />
            )
        ))}
        {editing === NEW ? form(null) : (
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <button type="button" className={settingsButtonClass} disabled={full} onClick={() => open(NEW)}>
              <Plus size={14} aria-hidden="true" />
              {t('environments.add')}
            </button>
            {full && <p className={hintClass}>{t('environments.limit', { max: ENVIRONMENT_LIMITS.environments })}</p>}
          </div>
        )}
      </SettingsGroup>
    </div>
  )
}

function EnvironmentRow({ environment, workspaces, connections, fileMissing, onEdit }: {
  environment: Environment
  workspaces: WorkspaceMetadata[] | null
  /** Null while the connections of DBX are not known. */
  connections: DbxConnection[] | null
  fileMissing: boolean
  onEdit: () => void
}): React.ReactElement {
  const { t } = useTranslation()
  const connection = connections?.find((entry) => entry.id === environment.connectionId)
  const connectionName = connection?.name ?? environment.connectionName
  const names = (workspaces ?? [])
    .filter((workspace) => environment.workspaceIds.includes(workspace.id))
    .map((workspace) => workspace.name)
  const warnings = [
    ...(fileMissing ? [t('environments.fileMissing')] : []),
    ...(connections && !connection ? [t('environments.connectionGone')] : []),
    ...(workspaces && names.length === 0 ? [t('environments.noWorkspaces')] : []),
  ]

  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-text-display">{environment.name}</div>
        <div className={hintClass}>
          {names.length > 0
            ? t('environments.summary', { connection: connectionName, workspaces: names.join(', ') })
            : t('environments.summaryNoWorkspaces', { connection: connectionName })}
        </div>
        {environment.variablesFile && (
          <div className={`break-all font-mono ${hintClass}`}>{environment.variablesFile}</div>
        )}
        {warnings.map((warning) => (
          <div key={warning} className="text-xs leading-5 text-warning">{warning}</div>
        ))}
      </div>
      <button
        type="button"
        className={settingsButtonClass}
        aria-label={t('environments.editAria', { name: environment.name })}
        onClick={onEdit}
      >
        {t('common.edit')}
      </button>
    </div>
  )
}

interface FormValues {
  name: string
  connectionId: string
  connectionName: string
  workspaceIds: string[]
  variablesFile: string
  variablesMode: EnvironmentVariablesMode
}

function formValues(environment: Environment | null): FormValues {
  return {
    name: environment?.name ?? '',
    connectionId: environment?.connectionId ?? '',
    connectionName: environment?.connectionName ?? '',
    workspaceIds: environment?.workspaceIds ?? [],
    variablesFile: environment?.variablesFile ?? '',
    variablesMode: environment?.variablesMode ?? 'compose',
  }
}

/** Whether saving would keep the value: the settings drop what they cannot use. */
function keptBySettings(values: Partial<Environment>): Environment | undefined {
  return normalizeEnvironments([{ id: 'check', name: 'check', connectionId: 'check', ...values }])[0]
}

function connectionLabel(connection: DbxConnection, connections: DbxConnection[]): string {
  return connections.some((other) => other.id !== connection.id && other.name === connection.name)
    ? `${connection.name} (${connection.type}, ${connection.id.slice(0, 8)})`
    : connection.name
}

function EnvironmentForm({ environment, others, workspaces, connections, onSave, onCancel, onDelete }: {
  environment: Environment | null
  others: Environment[]
  workspaces: WorkspaceMetadata[] | null
  connections: ReturnType<typeof useDbxConnections>
  onSave: (environment: Environment) => void
  onCancel: () => void
  onDelete?: () => void
}): React.ReactElement {
  const { t } = useTranslation()
  const ids = useId()
  const baseline = useMemo(() => formValues(environment), [environment])
  const [values, setValues] = useState(baseline)
  const [submitted, setSubmitted] = useState(false)
  useUnsavedChanges(JSON.stringify(values) !== JSON.stringify(baseline))
  const update = (patch: Partial<FormValues>): void => setValues((current) => ({ ...current, ...patch }))

  const name = values.name.trim()
  const path = values.variablesFile.trim()
  const nameError = !name
    ? submitted ? t('environments.nameRequired') : null
    : name.length > ENVIRONMENT_LIMITS.name
      ? t('environments.nameTooLong', { max: ENVIRONMENT_LIMITS.name })
      : others.some((other) => sameEnvironmentName(other.name, name))
        ? t('environments.nameTaken')
        : !keptBySettings({ name }) ? t('environments.nameInvalid') : null
  const connectionError = submitted && !values.connectionId ? t('environments.connectionRequired') : null
  const pathError = submitted && path && !keptBySettings({ variablesFile: path })?.variablesFile
    ? t('environments.fileNotAbsolute')
    : null

  const result = connections.result
  const listed = result?.status === 'ok'
    ? result.connections.filter((connection) => isEnvironmentId(connection.id))
    : []
  const connectionGone = !connections.loading && result?.status === 'ok' && values.connectionId !== ''
    && !listed.some((connection) => connection.id === values.connectionId)

  const workspaceName = (id: string): string | undefined => workspaces?.find((workspace) => workspace.id === id)?.name
  const shownWorkspaceIds = values.workspaceIds.filter((id) => workspaceName(id) !== undefined)

  const submit = (): void => {
    setSubmitted(true)
    if (!name || !values.connectionId || name.length > ENVIRONMENT_LIMITS.name) return
    if (others.some((other) => sameEnvironmentName(other.name, name))) return
    const candidate: Environment = {
      id: environment?.id ?? crypto.randomUUID(),
      name,
      connectionId: values.connectionId,
      connectionName: listed.find((connection) => connection.id === values.connectionId)?.name
        ?? values.connectionName,
      workspaceIds: values.workspaceIds,
      variablesFile: path,
      variablesMode: values.variablesMode,
    }
    const kept = keptBySettings(candidate)
    if (!kept || (path && !kept.variablesFile)) return
    onSave(kept)
  }

  const browse = async (): Promise<void> => {
    const chosen = await window.electron.environments.chooseFile()
    if (chosen) update({ variablesFile: chosen })
  }

  return (
    <form
      className="space-y-4 px-4 py-4"
      aria-labelledby={`${ids}-title`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <h2 id={`${ids}-title`} className="text-sm font-semibold text-text-display">
        {t(environment ? 'environments.editTitle' : 'environments.newTitle')}
      </h2>

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 basis-60 flex-col gap-2">
          <label htmlFor={`${ids}-name`} className={labelClass}>{t('environments.name')}</label>
          <input
            id={`${ids}-name`}
            type="text"
            className={`${settingsFieldClass} w-full`}
            value={values.name}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${ids}-name-error` : undefined}
            onChange={(event) => update({ name: event.target.value })}
          />
          {nameError && <p id={`${ids}-name-error`} role="alert" className="text-xs text-danger">{nameError}</p>}
        </div>

        <div
          className="flex min-w-0 flex-1 basis-60 flex-col items-start gap-2"
          role="group"
          aria-labelledby={`${ids}-connection`}
          aria-describedby={connectionError ? `${ids}-connection-error` : undefined}
        >
          <div id={`${ids}-connection`} className={labelClass}>{t('environments.connection')}</div>
          {connections.loading ? (
            <p role="status" className={hintClass}>{t('environments.connectionsLoading')}</p>
          ) : result?.status === 'not-found' ? (
            <p role="status" className="text-xs leading-5 text-warning">{t('environments.connectionsNotFound')}</p>
          ) : result?.status === 'error' ? (
            <>
              <p role="alert" className="text-xs leading-5 text-danger">
                {t('environments.connectionsError', { message: result.message })}
              </p>
              <button type="button" className={settingsButtonClass} onClick={connections.load}>
                {t('environments.retry')}
              </button>
            </>
          ) : listed.length === 0 ? (
            <p role="status" className={hintClass}>{t('environments.connectionsEmpty')}</p>
          ) : (
            <SelectMenu
              ariaLabel={t('environments.connection')}
              value={values.connectionId}
              placeholder={values.connectionName || t('environments.chooseConnection')}
              options={listed.map((connection) => ({ value: connection.id, label: connectionLabel(connection, listed) }))}
              onChange={(connectionId) => update({
                connectionId,
                connectionName: listed.find((connection) => connection.id === connectionId)?.name ?? '',
              })}
            />
          )}
          {connectionGone && <p className="text-xs leading-5 text-warning">{t('environments.connectionGone')}</p>}
          {connectionError && (
            <p id={`${ids}-connection-error`} role="alert" className="text-xs text-danger">{connectionError}</p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2" role="group" aria-labelledby={`${ids}-workspaces`}>
        <div id={`${ids}-workspaces`} className={labelClass}>{t('environments.workspaces')}</div>
        {workspaces && workspaces.length === 0 ? (
          <p className={hintClass}>{t('environments.noWorkspacesToChoose')}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <MultiSelectMenu
              values={values.workspaceIds}
              options={(workspaces ?? []).map((workspace) => ({ value: workspace.id, label: workspace.name }))}
              text={t('environments.chooseWorkspaces')}
              ariaLabel={t('environments.workspaces')}
              onChange={(workspaceIds) => update({ workspaceIds })}
            />
            {shownWorkspaceIds.map((id) => (
              <span key={id} className="inline-flex min-w-0 max-w-60 items-center gap-1 rounded-full border border-border-visible bg-bg-tertiary py-1 pl-3 pr-1.5 text-sm text-text-primary">
                <span className="min-w-0 truncate" title={workspaceName(id)}>{workspaceName(id)}</span>
                <button
                  type="button"
                  aria-label={t('environments.removeWorkspace', { workspace: workspaceName(id) })}
                  className={`shrink-0 rounded-full p-0.5 text-text-secondary hover:text-text-display ${focusClass}`}
                  onClick={() => update({ workspaceIds: values.workspaceIds.filter((other) => other !== id) })}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${ids}-file`} className={labelClass}>{t('environments.file')}</label>
        <div className="flex flex-wrap items-center gap-3">
          <input
            id={`${ids}-file`}
            type="text"
            className={`${settingsFieldClass} min-w-0 flex-1 basis-60 font-mono`}
            value={values.variablesFile}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={pathError ? true : undefined}
            aria-describedby={pathError ? `${ids}-file-error ${ids}-file-hint` : `${ids}-file-hint`}
            onChange={(event) => update({ variablesFile: event.target.value })}
          />
          <button type="button" className={settingsButtonClass} onClick={() => { void browse() }}>
            {t('environments.browse')}
          </button>
        </div>
        {pathError && <p id={`${ids}-file-error`} role="alert" className="text-xs text-danger">{pathError}</p>}
        <p id={`${ids}-file-hint`} className={hintClass}>{t('environments.fileHint')}</p>
      </div>

      {path && (
        <div className="flex flex-col items-start gap-2">
          <div className={labelClass}>{t('environments.mode')}</div>
          <SegmentedControl<EnvironmentVariablesMode>
            ariaLabel={t('environments.mode')}
            value={values.variablesMode}
            options={[
              { value: 'compose', label: t('environments.modeCompose') },
              { value: 'session', label: t('environments.modeSession') },
            ]}
            onChange={(variablesMode) => update({ variablesMode })}
          />
          <p className={hintClass}>
            {values.variablesMode === 'compose'
              ? t('environments.modeComposeHint', { project: composeProjectName(name) })
              : t('environments.modeSessionHint')}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {onDelete && (
          <button type="button" className={deleteButtonClass} onClick={onDelete}>
            {t('environments.delete')}
          </button>
        )}
        <div className="ml-auto flex items-center gap-3">
          <button type="button" className={settingsButtonClass} onClick={onCancel}>{t('common.cancel')}</button>
          <button type="submit" className={primaryButtonClass}>
            {t(environment ? 'environments.save' : 'environments.addSubmit')}
          </button>
        </div>
      </div>
    </form>
  )
}
