import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const displayMock = vi.hoisted(() => ({
  draw: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
  update: vi.fn(),
}));

vi.mock('./signal', () => {
  class MockSignal {
    level = 0.25;
    aspect = 1;
    update = displayMock.update;
  }
  return {
    modes: ['3D Wave', 'Harmonic Orb', 'OLED Scope'],
    Signal: MockSignal,
    canvasDisplay: vi.fn(() => ({
      draw: displayMock.draw,
      resize: displayMock.resize,
      dispose: displayMock.dispose,
    })),
  };
});

import { Oscilloscope } from './Oscilloscope';

describe('Oscilloscope rAF lifecycle', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('pauses requestAnimationFrame when inactive and resumes cleanly when active', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    let rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = [];
    let nextRafId = 1;
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        const id = nextRafId++;
        rafQueue.push({ id, cb });
        return id;
      });
    const cancelRafSpy = vi
      .spyOn(window, 'cancelAnimationFrame')
      .mockImplementation((id: number) => {
        rafQueue = rafQueue.filter((item) => item.id !== id);
      });

    const { container, rerender } = render(<Oscilloscope active={true} />);

    // Flush microtask that initializes Canvas/WebGL display fallback
    await Promise.resolve();
    await Promise.resolve();

    const scope = container.querySelector('.scope');
    expect(scope?.getAttribute('data-paused')).toBe('false');
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Simulate one active animation frame tick -> schedules next frame
    const firstFrame = rafQueue.shift()!;
    firstFrame.cb(100);
    expect(displayMock.draw).toHaveBeenCalledTimes(1);
    expect(rafSpy).toHaveBeenCalledTimes(2);
    expect(rafQueue).toHaveLength(1);

    const stalePendingFrame = rafQueue[0];

    // Switch away from PERFORM (active={false})
    rerender(<Oscilloscope active={false} />);
    expect(scope?.getAttribute('data-paused')).toBe('true');
    expect(cancelRafSpy).toHaveBeenCalledWith(stalePendingFrame.id);

    const callsWhenPaused = rafSpy.mock.calls.length;

    // Invoking a captured frame callback while paused must NOT reschedule rAF
    stalePendingFrame.cb(132);
    expect(rafSpy).toHaveBeenCalledTimes(callsWhenPaused);
    expect(rafQueue).toHaveLength(0);

    // Return to PERFORM (active={true}) -> resumes loop immediately
    rerender(<Oscilloscope active={true} />);
    expect(scope?.getAttribute('data-paused')).toBe('false');
    expect(rafSpy).toHaveBeenCalledTimes(callsWhenPaused + 1);
    expect(rafQueue).toHaveLength(1);
  });
});
