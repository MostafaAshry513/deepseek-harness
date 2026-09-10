/** Composer file-draft action: picked files ride the unsent message like draft images. */

import { useCallback, useRef, useState } from 'react'
import type { DraftFileEntry, DraftFileId } from '../input/contract.ts'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { NS } from '../locales.ts'
import css from './UploadButton.module.css'

/** Registrant-owned dependencies of {@link UploadButton}. */
export interface UploadButtonInjected {
  /** Register one or more picked files as draft attachments; a localized error message, or null. */
  addFiles: ((files: readonly File[]) => string | null) | undefined
  /** Drop one drafted file (releases its bytes and removes its id from session input). */
  removeFile: ((id: DraftFileId) => void) | undefined
  /** Resolve ordered input ids to browser-owned drafted files. */
  draftFiles: ((ids: readonly DraftFileId[]) => readonly DraftFileEntry[]) | undefined
}

/** Full props for the composer upload action. */
export type UploadButtonProps =
  PropsRuntime<'conversation.input.upload'> & InjectFace<UploadButtonInjected> & PropsLocale<typeof NS>

/** Human-readable byte size for one chip (KB/MB, one decimal below 100 MB). */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const CHIP_LIMIT = 3

/**
 * The composer's upload action: a compact button next to the commands and
 * access controls. Picked files become draft attachments (name + size chips
 * with removal) that are uploaded only when the message is sent; nothing
 * crosses the wire at pick time.
 * @param props - session scope, the draft verbs, and localized copy.
 * @returns the button and its chip rail, or null without a session.
 */
export function UploadButton({ useInput, addFiles, removeFile, draftFiles, t }: UploadButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const fileIds = useInput(state => state?.fileIds ?? []) ?? []
  const entries = addFiles === undefined || draftFiles === undefined
    ? []
    : draftFiles(fileIds)

  const onFiles = useCallback((files: FileList | null): void => {
    if (files === null || files.length === 0) return
    if (addFiles === undefined) return
    setError(addFiles([...files]))
  }, [addFiles])

  return (
    <span className={css.action}>
      <span className={css.chips}>
        {entries.slice(0, CHIP_LIMIT).map(entry => (
          <span key={entry.id} className={css.chip} title={`${entry.file.name} · ${formatSize(entry.file.size)}`}>
            <span className={css.chipName}>{entry.file.name}</span>
            {removeFile !== undefined && (
              <button
                type="button"
                className={css.chipRemove}
                aria-label={t('file.remove', { name: entry.file.name })}
                onClick={() => { removeFile(entry.id) }}
              >
                ×
              </button>
            )}
          </span>
        ))}
        {entries.length > CHIP_LIMIT && (
          <span className={css.chip} title={entries.slice(CHIP_LIMIT).map(entry => entry.file.name).join(', ')}>
            +{entries.length - CHIP_LIMIT}
          </span>
        )}
      </span>
      {error !== null && (
        <span className={css.error} role="alert" title={error}>
          {error}
        </span>
      )}
      <button
        type="button"
        className={css.button}
        aria-label={t('upload.aria')}
        title={t('upload.label')}
        onClick={() => { inputRef.current?.click() }}
      >
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M10 13.5V5.2M7.2 8L10 5.2L12.8 8"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M4 12.5V14.5C4 15.6 4.9 16.5 6 16.5H14C15.1 16.5 16 15.6 16 14.5V12.5"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
      </button>
      <input
        ref={inputRef}
        className={css.input}
        type="file"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          onFiles(event.currentTarget.files)
          event.currentTarget.value = ''
        }}
      />
    </span>
  )
}
