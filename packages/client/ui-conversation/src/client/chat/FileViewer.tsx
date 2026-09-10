/** In-app file viewer: a GitHub-style surfaced file with syntax highlighting. */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ReadBlock, type ReadBlockLine } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { NS } from '../locales.ts'
import css from './FileViewer.module.css'

/** One host file the viewer opens (store-written; the viewer owns the rest). */
export interface FilePreviewTarget {
  readonly path: string
}

/** Verbs the viewer needs, supplied by the chat view's inject. */
export interface FileViewerVerbs {
  readFile: (path: string) => Promise<{ name: string; dataBase64: string; mediaType?: string }>
  openExternally: (path: string) => void
}

/** Full props of the file viewer. */
export type FileViewerProps = FilePreviewTarget & FileViewerVerbs & PropsLocale<typeof NS> & {
  onClose: () => void
}

/** Prepared viewer content: decoded text (or a binary note) plus chrome facts. */
interface ViewContent {
  name: string
  size: number
  dataBase64: string
  mediaType: string | undefined
  lang?: string
  text?: string
  binary?: boolean
}

/** Extension → shiki language id for the common source/document sorts. */
const READ_LANGS: Readonly<Record<string, string>> = {
  ts: 'ts', tsx: 'tsx', js: 'js', jsx: 'jsx', mjs: 'js', cjs: 'js',
  json: 'json', md: 'md', yaml: 'yaml', yml: 'yaml',
  py: 'python', sh: 'bash', bash: 'bash', css: 'css', html: 'html', htm: 'html',
  rs: 'rust', go: 'go', java: 'java', c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp',
  vue: 'vue', toml: 'toml', xml: 'xml', sql: 'sql',
}

/** Media types rendered as text in the viewer. */
const TEXT_MEDIA = new Set([
  'text/html', 'text/plain', 'text/markdown', 'text/yaml', 'text/csv',
  'application/json', 'application/xhtml+xml', 'image/svg+xml',
])

/** One file name's last path segment. */
function baseName(path: string): string {
  return path.split(/[/\\]/).pop() ?? path
}

/** Extension-derived grammar hint (absent = plain monospace). */
function langFor(path: string): string | undefined {
  const dot = path.lastIndexOf('.')
  if (dot < 0) return undefined
  return READ_LANGS[path.slice(dot + 1).toLowerCase()]
}

/** Decode base64 into a byte array (the viewer's download source). */
function bytesOf(dataBase64: string): Uint8Array {
  const binary = atob(dataBase64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** Decode base64 to text, preferring UTF-8 when the browser can. */
function decodeText(dataBase64: string): string {
  const bytes = bytesOf(dataBase64)
  if (typeof TextDecoder !== 'undefined') {
    try { return new TextDecoder('utf-8', { fatal: false }).decode(bytes) } catch { /* fall through */ }
  }
  let binary = ''
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]!)
  return binary
}

/** Whether the fetched bytes are text we can render as source. */
function isText(content: { dataBase64: string; mediaType?: string }): boolean {
  if (content.mediaType !== undefined) return TEXT_MEDIA.has(content.mediaType)
  const probe = decodeText(content.dataBase64).slice(0, 4096)
  return !probe.includes('\u0000')
}

/**
 * The chat view's in-app file viewer: a modal over the conversation showing
 * the file's name + full path header, a line-numbered syntax-highlighted body
 * (the read surface ReadBlock already provides), and an "open outside"
 * escape hatch that keeps the native/browser open flow available.
 * @param props - the target path, read/open verbs, close callback, locale.
 * @returns the portaled modal.
 */
export function FileViewer({
  path, readFile, openExternally, onClose, t,
}: FileViewerProps) {
  const [content, setContent] = useState<ViewContent | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [openingExternal, setOpeningExternal] = useState(false)

  useEffect(() => {
    let cancelled = false
    setContent(null)
    setError(null)
    void readFile(path).then(
      (read) => {
        if (cancelled) return
        const size = Math.round((read.dataBase64.length * 3) / 4)
        const common = { name: read.name, size, dataBase64: read.dataBase64, mediaType: read.mediaType }
        if (isText(read)) {
          const lang = langFor(read.name)
          setContent(lang === undefined
            ? { ...common, text: decodeText(read.dataBase64) }
            : { ...common, lang, text: decodeText(read.dataBase64) })
        } else {
          setContent({ ...common, binary: true })
        }
      },
      (cause: unknown) => {
        if (cancelled) return
        setError(cause instanceof Error ? cause.message : String(cause))
      },
    )
    return () => { cancelled = true }
  }, [path, readFile])

  const close = useCallback(() => { onClose() }, [onClose])
  const download = useCallback(() => {
    if (content === null) return
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return
    const bytes = bytesOf(content.dataBase64)
    const blob = new Blob(
      [bytes.buffer as ArrayBuffer],
      content.mediaType === undefined ? {} : { type: content.mediaType },
    )
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = content.name
    anchor.click()
    setTimeout(() => { URL.revokeObjectURL(url) }, 60_000)
  }, [content])
  const openOutside = useCallback(() => {
    setOpeningExternal(true)
    try { openExternally(path) } finally { setOpeningExternal(false) }
  }, [path, openExternally])

  const lines = useMemo<readonly ReadBlockLine[] | undefined>(() => (
    content?.text === undefined
      ? undefined
      : content.text.split('\n').map((text, index) => ({ number: index + 1, text }))
  ), [content])

  const label = content?.name ?? baseName(path)

  return (
    <div
      className={css.overlay}
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div className={css.panel} role="dialog" aria-modal="true" aria-label={label}>
        <div className={css.header}>
          <div className={css.titleCluster}>
            <span className={css.title}>{label}</span>
            <span className={css.path} title={path}>{path}</span>
          </div>
          <div className={css.actions}>
            <button
              type="button"
              className={css.button}
              disabled={content === null}
              onClick={download}
            >
              {t('viewer.download')}
            </button>
            <button
              type="button"
              className={css.button}
              disabled={openingExternal}
              onClick={openOutside}
            >
              {t('viewer.openExternal')}
            </button>
            <button type="button" className={css.button} onClick={close}>
              {t('viewer.close')}
            </button>
          </div>
        </div>
        <div className={css.body}>
          {error !== null && <div className={css.notice} role="alert">{t('viewer.failed')}: {error}</div>}
          {content?.binary === true && (
            <div className={css.notice}>
              {t('viewer.binary')} ({content.size} B)
            </div>
          )}
          {lines !== undefined && (
            <ReadBlock
              label={path}
              lines={lines}
              totalLines={lines.length}
              lang={content?.lang}
              maxLines={500}
            />
          )}
          {content === null && error === null && (
            <div className={css.notice}>{t('viewer.loading')}</div>
          )}
        </div>
      </div>
    </div>
  )
}
