// @vitest-environment jsdom
// Browser-open fallback: when the Host has no desktop to hand a path to,
// workspaces.openPath fetches the bytes and opens them in the browser.
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SessionRuntime } from '../src/client/sessions/service.ts'
import { WorkspaceRuntime } from '../src/client/workspaces/service.ts'
import { FakeApiClient, err, fakeRemote, ok } from './fake-api.client.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function runtime() {
  const ctx = new Context()
  const api = new FakeApiClient()
  const sessions = new SessionRuntime(ctx, api, fakeRemote())
  const workspaces = new WorkspaceRuntime(ctx, api, sessions)
  return { api, workspaces }
}

describe('workspaces.openPath browser fallback', () => {
  it('opens the fetched bytes in a new browser tab when no desktop can take the path', async () => {
    const { api, workspaces } = runtime()
    api.onOpenPath = () => Promise.resolve(err({
      code: 'native-open-unavailable',
      message: 'headless',
      details: { path: '/f/a.txt' },
    }))
    api.onReadFile = () => Promise.resolve(ok({
      name: 'a.txt', dataBase64: 'aGVsbG8=', mediaType: 'text/plain',
    }))
    const open = vi.fn(() => ({} as Window))
    Object.defineProperty(window, 'open', { value: open, configurable: true })
    const createObjectURL = vi.fn(() => 'blob:stub')
    const revokeObjectURL = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true })

    await expect(workspaces.openPath('/f/a.txt')).resolves.toBeUndefined()
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith('blob:stub', '_blank', 'noopener')
    expect(api.callsOf('host.readFile')).toEqual([{ path: '/f/a.txt' }])
  })

  it('falls back to a named download when the tab is blocked', async () => {
    const { api, workspaces } = runtime()
    api.onOpenPath = () => Promise.resolve(err({
      code: 'native-open-unavailable',
      message: 'headless',
      details: { path: '/f/a.txt' },
    }))
    api.onReadFile = () => Promise.resolve(ok({
      name: 'a.txt', dataBase64: 'aGVsbG8=',
    }))
    Object.defineProperty(window, 'open', { value: vi.fn(() => null), configurable: true })
    Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:stub'), configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true })
    const click = vi.fn()
    const createElement = vi.spyOn(document, 'createElement').mockReturnValue({
      href: '', download: '', click,
    } as unknown as HTMLAnchorElement)

    await expect(workspaces.openPath('/f/a.txt')).resolves.toBeUndefined()
    expect(createElement).toHaveBeenCalledWith('a')
    expect(click).toHaveBeenCalledTimes(1)
  })

  it('surfaces a read failure when the fallback fetch itself is refused', async () => {
    const { api, workspaces } = runtime()
    api.onOpenPath = () => Promise.resolve(err({
      code: 'native-open-unavailable',
      message: 'headless',
      details: { path: '/f/a.txt' },
    }))
    api.onReadFile = () => Promise.resolve(err({ code: 'internal', message: 'denied', details: {} }))
    await expect(workspaces.openPath('/f/a.txt')).rejects.toThrow(/file read failed/)
  })
})
