// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { FileViewer } from '../src/client/chat/FileViewer.tsx'
import type { FileViewerProps } from '../src/client/chat/FileViewer.tsx'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t: FileViewerProps['t'] = key => (zh as Record<string, string>)[key] ?? key

const textFile = (): FileViewerProps['readFile'] =>
  vi.fn(async () => ({ name: 'a.txt', dataBase64: 'aGVsbG8=', mediaType: 'text/plain' }))

describe('FileViewer', () => {
  it('shows a line-numbered highlighted file body with the path header', async () => {
    const readFile = textFile()
    render(<FileViewer path="/w/notes/a.txt" readFile={readFile} openExternally={vi.fn()} onClose={vi.fn()} t={t} />)
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'a.txt' })).toBeTruthy()
    })
    expect(screen.getAllByText('/w/notes/a.txt').length).toBeGreaterThan(0)
    expect(screen.getByText('hello')).toBeTruthy()
    expect(readFile).toHaveBeenCalledWith('/w/notes/a.txt')
  })

  it('annotates a binary file instead of rendering bytes', async () => {
    render(<FileViewer
      path="/w/notes/pic.png"
      readFile={vi.fn(async () => ({ name: 'pic.png', dataBase64: 'aGk=', mediaType: 'image/png' }))}
      openExternally={vi.fn()}
      onClose={vi.fn()}
      t={t}
    />)
    await waitFor(() => {
      expect(screen.getByText(/二进制文件/)).toBeTruthy()
    })
  })

  it('surfaces the read failure reason', async () => {
    render(<FileViewer
      path="/w/notes/big.md"
      readFile={vi.fn(async () => { throw new Error('file exceeds the read limit') })}
      openExternally={vi.fn()}
      onClose={vi.fn()}
      t={t}
    />)
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('file exceeds the read limit')
    })
  })

  it('closes on the close action and exposes the outside-open escape hatch', async () => {
    const onClose = vi.fn()
    const openExternally = vi.fn()
    render(<FileViewer
      path="/w/notes/a.txt"
      readFile={textFile()}
      openExternally={openExternally}
      onClose={onClose}
      t={t}
    />)
    await waitFor(() => { expect(screen.getByRole('dialog')).toBeTruthy() })
    fireEvent.click(screen.getByRole('button', { name: '在浏览器中打开' }))
    expect(openExternally).toHaveBeenCalledWith('/w/notes/a.txt')
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('downloads the exact bytes under the file name', async () => {
    const createObjectURL = vi.fn(() => 'blob:dl')
    const revokeObjectURL = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true })
    let captured: { href: string; download: string } | undefined
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        captured = { href: this.href, download: this.download }
      })
    render(<FileViewer
      path="/w/notes/a.txt"
      readFile={textFile()}
      openExternally={vi.fn()}
      onClose={vi.fn()}
      t={t}
    />)
    await waitFor(() => { expect(screen.getByRole('button', { name: '下载' })).toBeTruthy() })
    fireEvent.click(screen.getByRole('button', { name: '下载' }))
    await waitFor(() => { expect(click).toHaveBeenCalledTimes(1) })
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(captured).toEqual({ href: 'blob:dl', download: 'a.txt' })
  })
})
