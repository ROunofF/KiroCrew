/**
 * The folder tree while a search is active, for a person whose lane is the tree: it
 * stays the tree. Folders holding a title match sort first, then folders holding only
 * text matches; inside a folder the title matches come first; a folder holding a match
 * draws open even when it is collapsed; text matches show the server's snippet. The
 * server's reply only adds rows below the title matches the instant filter showed, and
 * clearing the query restores the tree as it was.
 *
 * The server ranks the text matches ABOVE the title matches here, the order a busy
 * transcript repeating a word can earn, so a tree that followed the rank would move
 * the title matches down when the reply lands.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createTestStore } from './helpers'
import { ThemeProvider } from '../hooks/useTheme'

const { sessionsSearchMock, updateChatFolderMock } = vi.hoisted(() => ({
  sessionsSearchMock: vi.fn(),
  updateChatFolderMock: vi.fn().mockResolvedValue({}),
}))

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return {
    ...actual,
    api: {
      ...Object.fromEntries(
        ['sessions', 'chatSlots', 'chatSlotDetail', 'createChatSlot', 'deleteChatSlot', 'resumeChatSlot',
          'deleteSession', 'agentDetail', 'spawnList', 'fetchHistory', 'renameSlot', 'forkSession',
        ].map(k => [k, vi.fn().mockResolvedValue({})]),
      ),
      updateChatFolder: updateChatFolderMock,
      setPinnedOrder: vi.fn(async (keys: string[]) => ({ ok: true, order: keys })),
      chatFolders: vi.fn().mockResolvedValue([]),
      chatTags: vi.fn().mockResolvedValue([]),
      crewWorkers: vi.fn(async (root: string) => ({ root, workers: [] })),
      sessionsSearch: sessionsSearchMock,
    },
  }
})

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  })),
})
globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }) as unknown as typeof fetch

import ChatSidebar from '../pages/ChatSidebar'
import type { ChatFolder, ChatSlot } from '../types'
import type { RootState } from '../store'

const FOLDERS: ChatFolder[] = [
  { id: 'f-alpha', name: 'Alpha', collapsed: false, order: 0 },
  { id: 'f-beta', name: 'Beta', collapsed: false, order: 1 },
  { id: 'f-plat', name: 'Platform', collapsed: true, order: 2 },
  { id: 'f-ctrl', name: 'Controllers', collapsed: false, order: 0, parent_id: 'f-plat' },
  { id: 'f-misc', name: 'Misc', collapsed: false, order: 3 },
]

const slot = (key: string, title: string, folder: string | undefined, lastTs: string): ChatSlot => ({
  key, title, messages: 3, running: false, mode: '', created: '', last_ts: lastTs,
  folder_id: folder, last_message: `last message of ${key}`,
} as ChatSlot)

const SLOTS = [
  slot('k-alpha', 'Cluster work', 'f-alpha', '2026-11-30T12:00:00Z'),
  slot('k-beta', 'Node pool', 'f-beta', '2026-11-30T11:00:00Z'),
  slot('k-runbook', 'Upgrade runbook', 'f-beta', '2026-10-20T00:00:00Z'),
  slot('k-ctrl', 'Upgrade Controller', 'f-ctrl', '2026-05-15T00:00:00Z'),
  slot('k-misc', 'Lunch', 'f-misc', '2026-11-30T10:00:00Z'),
  slot('k-loose', 'Scratch', undefined, '2026-11-30T09:00:00Z'),
]

// The text matches first, as a server ranking by how often a word repeats would.
const RANKED = {
  sessions: [
    { key: 'dashboard_k-alpha', title: 'Cluster work', snippet: '…upgrade the cluster, then upgrade…' },
    { key: 'dashboard_k-beta', title: 'Node pool', snippet: '…upgrade the nodes…' },
    { key: 'dashboard_k-loose', title: 'Scratch', snippet: '…upgrade the addons…' },
    { key: 'dashboard_k-runbook', title: 'Upgrade runbook', snippet: '…steps to upgrade…' },
    { key: 'dashboard_k-ctrl', title: 'Upgrade Controller' },
  ],
}

function renderSidebar() {
  const defaults = createTestStore().getState()
  const store = createTestStore({
    dashboard: {
      ...defaults.dashboard,
      status: {}, connected: true, slots: SLOTS, approvalMode: 'normal',
      channelTrusted: false, refreshTrigger: 0, unreadSlots: [], updateProgress: null, slotsLoaded: true,
      subagentRunning: {}, subagentDetails: {}, subagentText: {},
      sessionDefaultColor: null, sessionColorsMode: 'tint', sessionColorsPalette: 'horizon', sessionColorsIntensity: 'clear',
    } as unknown as RootState['dashboard'],
    chat: { ...defaults.chat, activeSlot: null, slotStatusDetail: {} } as unknown as RootState['chat'],
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } } })
  qc.setQueryData(['chat-folders'], FOLDERS)
  qc.setQueryData(['tag-columns'], [])
  return render(
    <QueryClientProvider client={qc}>
      <Provider store={store}>
        <ThemeProvider>
          <MemoryRouter>
            <ChatSidebar slots={SLOTS} activeSlot={null} unreadSlots={[]} history={[]} historyHasMore={false} defaultAgent="default" installedAgents={[]} />
          </MemoryRouter>
        </ThemeProvider>
      </Provider>
    </QueryClientProvider>,
  )
}

const search = (text: string) => fireEvent.change(screen.getByPlaceholderText(/search sessions/i), { target: { value: text } })
const row = (key: string) => document.querySelector<HTMLElement>(`[data-session-row="${key}"]`)
// A collapsed folder keeps its body mounted, hidden (FolderBody): only what is shown counts.
const shown = (selector: string, attr: string) => [...document.querySelectorAll<HTMLElement>(selector)]
  .filter(el => !el.closest('[aria-hidden="true"]')).map(el => el.getAttribute(attr))
const drawnKeys = () => shown('[data-session-row]', 'data-session-row')
const folderRows = () => shown('[data-folder-row]', 'data-folder-row')
const treeLane = () => document.querySelector('[data-testid="tree-view-lane"]')

beforeEach(() => {
  sessionsSearchMock.mockReset()
  sessionsSearchMock.mockResolvedValue(RANKED)
  updateChatFolderMock.mockClear()
  localStorage.clear()
  localStorage.setItem('mc-session-stale-collapse-ms', '0')
  localStorage.setItem('mc-sidebar-lane', 'tree')
})

describe('the folder tree while a search is active', () => {
  it('keeps the tree, title-match folders first, and opens a collapsed folder holding a match', async () => {
    renderSidebar()
    await waitFor(() => expect(folderRows()).toEqual(['f-alpha', 'f-beta', 'f-plat', 'f-misc']))
    search('upgrade')
    await waitFor(() => expect(screen.getByTestId('sidebar-search-count')).not.toBeNull())
    expect(treeLane()).not.toBeNull()
    // Beta and Platform hold title matches (Platform through Controllers) and keep
    // their own order; Alpha holds only a text match; Misc holds none.
    expect(folderRows()).toEqual(['f-beta', 'f-plat', 'f-ctrl', 'f-alpha'])
    // Platform is collapsed, and its match is drawn anyway.
    expect(drawnKeys()).toEqual(['k-runbook', 'k-beta', 'k-ctrl', 'k-alpha', 'k-loose'])
  })

  it('keeps the title matches the instant filter showed in order, each first in its folder, when the reply lands', async () => {
    let answer!: (v: unknown) => void
    sessionsSearchMock.mockImplementationOnce(() => new Promise(r => { answer = r }))
    renderSidebar()
    search('upgrade')
    await waitFor(() => expect(sessionsSearchMock).toHaveBeenCalled())
    const before = ['k-runbook', 'k-ctrl']
    await waitFor(() => expect(drawnKeys()).toEqual(before))
    const foldersBefore = folderRows()
    answer(RANKED)
    await waitFor(() => expect(screen.getByTestId('sidebar-search-count')).not.toBeNull())
    // The reply adds text matches below the title matches of each folder, and its
    // folders below theirs; it never reorders what was on screen.
    const after = drawnKeys()
    expect(after.filter(k => before.includes(k as string))).toEqual(before)
    expect(after[0]).toBe('k-runbook')
    expect(folderRows().slice(0, foldersBefore.length)).toEqual(foldersBefore)
  })

  it('shows the snippet on a text match and the last message on a title match', async () => {
    renderSidebar()
    search('upgrade')
    await waitFor(() => expect(row('k-alpha')?.querySelector('[data-session-search-snippet]')?.textContent).toBe('…upgrade the cluster, then upgrade…'))
    expect(row('k-runbook')?.querySelector('[data-session-search-snippet]')).toBeNull()
    expect(row('k-runbook')?.textContent).toContain('last message of k-runbook')
    // The tree already shows the folder, so the row carries no folder label.
    expect(row('k-alpha')?.querySelector('[data-testid="session-search-folder"]')).toBeNull()
  })

  it('sorts a folder whose name matched first and opens it', async () => {
    sessionsSearchMock.mockResolvedValue({ sessions: [{ key: 'dashboard_k-alpha', title: 'Cluster work', snippet: '…the platform team…' }] })
    renderSidebar()
    search('platform')
    await waitFor(() => expect(screen.getByTestId('sidebar-search-count')).not.toBeNull())
    expect(folderRows()).toEqual(['f-plat', 'f-ctrl', 'f-alpha'])
    expect(drawnKeys()).toEqual(['k-ctrl', 'k-alpha'])
  })

  it('restores the folder order and collapsed state when the query is cleared, writing nothing', async () => {
    renderSidebar()
    await waitFor(() => expect(folderRows()).toEqual(['f-alpha', 'f-beta', 'f-plat', 'f-misc']))
    const before = { rows: drawnKeys(), folders: folderRows() }
    expect(before.rows).not.toContain('k-ctrl')
    search('upgrade')
    await waitFor(() => expect(folderRows()).toEqual(['f-beta', 'f-plat', 'f-ctrl', 'f-alpha']))
    search('')
    await waitFor(() => expect(folderRows()).toEqual(before.folders))
    expect(drawnKeys()).toEqual(before.rows)
    expect(document.querySelector('[data-session-search-snippet]')).toBeNull()
    expect(updateChatFolderMock).not.toHaveBeenCalled()
  })
})
