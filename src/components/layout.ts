import { create } from 'zustand';
import type { Track } from '../types/music';

export type DockMode = 'open' | 'closed' | 'full';
interface Layout {
  readonly dock: DockMode;
  /** Height of the open editor, in pixels. */
  readonly dockHeight: number;
  readonly browser: boolean;
}

const KEY = 'hlab.layout.v1';
export const MIN_DOCK = 190;

function read(): Layout {
  const fallback: Layout = {
    dock: 'open',
    dockHeight: Math.round(Math.min(366, Math.max(MIN_DOCK, innerHeight * 0.42))),
    browser: innerWidth > 1000,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      dock: ['open', 'closed', 'full'].includes(saved.dock)
        ? saved.dock
        : fallback.dock,
      dockHeight: Number.isFinite(saved.dockHeight)
        ? saved.dockHeight
        : fallback.dockHeight,
      browser:
        typeof saved.browser === 'boolean' ? saved.browser : fallback.browser,
    };
  } catch {
    return fallback;
  }
}

export const useLayout = create<Layout>(read);
useLayout.subscribe((layout) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(layout));
  } catch {
    // Without storage the layout simply lasts for the session.
  }
});

export const showEditor = () => {
  if (useLayout.getState().dock === 'closed')
    useLayout.setState({ dock: 'open' });
};

/** What is being dragged out of the browser. The browser hides its data until the drop. */
export const dragged: {
  item: { track: Track; beats: number; pattern: () => string | null } | null;
} = { item: null };
