// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { UploadButton } from '../src/client/input/UploadButton.tsx'
import type { UploadButtonProps } from '../src/client/input/UploadButton.tsx'
import type { DraftFileEntry } from '../src/client/input/contract.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

// The seat's locale seat; the stub answers from the package dictionary with {param} interpolation.
const t: UploadButtonProps['t'] = (key, params) => {
  const value = (en as Record<string, string>)[key] ?? key
  return params === undefined
    ? value
    : value.replace(/\{(\w+)\}/g, (_match, name: string) => String(params[name as keyof typeof params] ?? ''))
}

// Global standard kit stubs: this component consumes none of the hooks.
function kit(inputFileIds: readonly unknown[] = []) {
  const unusedHook = (() => { throw new Error('unused by UploadButton') }) as never
  return {
    sessionId: 's' as never,
    useSession: unusedHook,
    useSessions: unusedHook,
    useWorkspaces: unusedHook,
    useProjection: unusedHook,
    useInput: (() => inputFileIds) as unknown as UploadButtonProps['useInput'],
    inputActions: unusedHook,
  }
}

/** One drafted entry with a stable branded id. */
function entry(name: string, bytes: number): DraftFileEntry {
  return { id: `file-${name}` as DraftFileEntry['id'], file: new File(['x'.repeat(bytes)], name) }
}

describe('UploadButton', () => {
  it('renders the add-file action with its localized accessible name', () => {
    render(<UploadButton
      {...kit()}
      addFiles={vi.fn(() => null)}
      removeFile={vi.fn()}
      draftFiles={vi.fn(() => [])}
      t={t}
    />)
    expect(screen.getByRole('button', { name: 'Add files to this message' })).toBeTruthy()
  })

  it('hands one chosen file to the draft attachment verbs', async () => {
    const addFiles = vi.fn((_files: readonly File[]) => null)
    const { container } = render(<UploadButton
      {...kit()}
      addFiles={addFiles}
      removeFile={vi.fn()}
      draftFiles={vi.fn(() => [])}
      t={t}
    />)
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(input).not.toBeNull()
    fireEvent.change(input!, { target: { files: [new File(['hello'], 'notes.txt')] } })
    await waitFor(() => expect(addFiles).toHaveBeenCalledTimes(1))
    expect(addFiles.mock.calls[0]![0]).toHaveLength(1)
    const files = addFiles.mock.calls[0]![0] as unknown as File[]
    expect(files[0]!.name).toBe('notes.txt')
  })

  it('shows the drafted files as removable chips', () => {
    const removeFile = vi.fn()
    render(<UploadButton
      {...kit([entry('a.txt', 10).id])}
      addFiles={vi.fn(() => null)}
      removeFile={removeFile}
      draftFiles={vi.fn(() => [entry('a.txt', 2048)])}
      t={t}
    />)
    expect(screen.getByText('a.txt')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove a.txt' }))
    expect(removeFile).toHaveBeenCalledWith('file-a.txt')
  })

  it('surfaces the failure copy when the Host refuses a drafted file', async () => {
    const { container } = render(<UploadButton
      {...kit()}
      addFiles={vi.fn(() => 'File exceeds the 32MB limit')}
      removeFile={vi.fn()}
      draftFiles={vi.fn(() => [])}
      t={t}
    />)
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    fireEvent.change(input!, { target: { files: [new File(['x'], 'x.txt')] } })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('File exceeds the 32MB limit'))
  })
})
