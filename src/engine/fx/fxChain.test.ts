import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fxMock = vi.hoisted(() => ({
  createdNodes: [] as Array<{
    kind: string;
    dispose: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }>,
  gainNodes: [] as Array<{
    gain: {
      value: number;
      rampTo: ReturnType<typeof vi.fn>;
      cancelScheduledValues: ReturnType<typeof vi.fn>;
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }>,
}));

vi.mock('tone', () => {
  const makeNode = (kind: string) => {
    const node = {
      kind,
      connect: vi.fn(),
      disconnect: vi.fn(),
      chain: vi.fn(),
      dispose: vi.fn(),
      start: vi.fn(() => node),
      stop: vi.fn(),
      frequency: { rampTo: vi.fn(), value: 1000 },
      Q: { rampTo: vi.fn(), value: 1 },
      delayTime: { rampTo: vi.fn(), value: 0.2 },
      feedback: { rampTo: vi.fn(), value: 0.3 },
      threshold: { rampTo: vi.fn(), value: -1 },
      curve: null as unknown,
      decay: 2.8,
      preDelay: 0.03,
      ready: Promise.resolve(),
    };
    fxMock.createdNodes.push(node);
    return node;
  };

  return {
    now: vi.fn(() => 5),
    connect: vi.fn(),
    disconnect: vi.fn(),
    getContext: vi.fn(() => ({ rawContext: {} })),
    Gain: vi.fn((initial = 0) => {
      const g = {
        gain: {
          value: initial,
          rampTo: vi.fn((val: number) => {
            g.gain.value = val;
          }),
          cancelScheduledValues: vi.fn(),
          setValueAtTime: vi.fn((val: number) => {
            g.gain.value = val;
          }),
          linearRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        chain: vi.fn(),
        disconnect: vi.fn(),
        dispose: vi.fn(),
      };
      fxMock.createdNodes.push({
        kind: 'Gain',
        dispose: g.dispose,
        connect: g.connect,
        disconnect: g.disconnect,
      });
      fxMock.gainNodes.push(g);
      return g;
    }),
    WaveShaper: vi.fn(() => makeNode('WaveShaper')),
    Filter: vi.fn(() => makeNode('Filter')),
    Delay: vi.fn(() => makeNode('Delay')),
    FeedbackDelay: vi.fn(() => makeNode('FeedbackDelay')),
    LFO: vi.fn(() => makeNode('LFO')),
    Noise: vi.fn(() => makeNode('Noise')),
    Compressor: vi.fn(() => makeNode('Compressor')),
    Chorus: vi.fn(() => makeNode('Chorus')),
    Tremolo: vi.fn(() => makeNode('Tremolo')),
    Analyser: vi.fn(() => ({
      ...makeNode('Analyser'),
      getValue: () => [new Float32Array([1, -1]), new Float32Array([-1, 1])],
    })),
    MidSideSplit: vi.fn(() => ({
      ...makeNode('Split'),
      mid: { connect: vi.fn() },
      side: { chain: vi.fn() },
    })),
    MidSideMerge: vi.fn(() => makeNode('Merge')),
    Reverb: vi.fn(() => makeNode('Reverb')),
    Limiter: vi.fn(() => makeNode('Limiter')),
  };
});

import { FX_CATEGORIES } from '../../types/fx';
import { FxChainEngine } from './fxChainEngine';
import {
  FX_PLUGIN_LIST,
  FX_PLUGINS,
  FX_PLUGINS_BY_CATEGORY,
  createDefaultFxRack,
  createFxInstance,
  createFxNode,
} from './fxRegistry';

describe('FX plugin registry & dynamic chain engine', () => {
  beforeEach(() => {
    fxMock.createdNodes.length = 0;
    fxMock.gainNodes.length = 0;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('registers all 17 plugins with valid defaults inside parameter bounds', () => {
    expect(FX_PLUGIN_LIST).toHaveLength(17);
    expect(FX_PLUGINS_BY_CATEGORY.map((c) => c.category)).toEqual([
      ...FX_CATEGORIES,
    ]);

    for (const plugin of FX_PLUGIN_LIST) {
      expect(plugin.shortName.length).toBeGreaterThan(0);
      for (const param of plugin.params) {
        const def = plugin.defaultParams[param.key];
        expect(def).toBeGreaterThanOrEqual(param.min);
        expect(def).toBeLessThanOrEqual(param.max);
        expect(typeof param.format(def)).toBe('string');
      }
    }

    const rack = createDefaultFxRack({
      lpfCutoffHz: 2400,
      tapeWobble: 0.4,
      vinylNoise: 0.25,
      reverbWet: 0.5,
    });
    expect(rack.chords).toHaveLength(0);
    expect(rack.bass).toHaveLength(0);
    expect(rack.melody).toHaveLength(0);
    expect(rack.drums).toHaveLength(0);
    expect(rack.master.map((fx) => fx.type)).toEqual([
      'tape',
      'lofi-reverb',
      'soft-clipper',
    ]);
    expect(rack.master[0].params.tone).toBe(2400);
    expect(rack.master[0].params.wow).toBe(0.4);
    expect(rack.master[1].params.mix).toBe(0.5);
  });

  it('constructs, updates, triggers sidechain steps, silences and disposes every plugin cleanly', () => {
    for (const meta of FX_PLUGIN_LIST) {
      fxMock.createdNodes.length = 0;
      fxMock.gainNodes.length = 0;

      const node = createFxNode(meta.type, meta.defaultParams, 88);
      node.setEnabled(false);
      node.setEnabled(true);
      node.update(
        {
          ...meta.defaultParams,
          ...(meta.type === 'dj-filter' ? { cutoff: -0.6 } : {}),
        },
        104,
      );
      if (meta.type === 'dj-filter') {
        node.update({ ...meta.defaultParams, cutoff: 0.7 }, 104);
      }
      node.onTransportStep?.(0, 1.5, 104);

      node.silence(5);
      for (const g of fxMock.gainNodes) {
        expect(g.gain.value).toBe(0);
      }
      node.restore();

      const beforeDispose = [...fxMock.createdNodes];
      node.dispose();
      for (const created of beforeDispose) {
        expect(created.dispose).toHaveBeenCalled();
      }
    }
  });

  it.each(['transient-shaper', 'bitcrusher'] as const)(
    'keeps the %s fallback connected without AudioWorklet',
    async (type) => {
      const node = createFxNode(type, FX_PLUGINS[type].defaultParams, 80);
      await Promise.resolve();
      node.update(FX_PLUGINS[type].defaultParams, 110);
      expect(
        fxMock.createdNodes.find((n) => n.kind === 'WaveShaper'),
      ).toBeDefined();
      expect(
        fxMock.gainNodes.some((g) =>
          g.gain.rampTo.mock.calls.some(([v, t]) => v === 1 && t === 0.02),
        ),
      ).toBe(true);
      node.dispose();
    },
  );

  it('reads phase cancellation from the stereo analyser', () => {
    const node = createFxNode(
      'stereo-imager',
      FX_PLUGINS['stereo-imager'].defaultParams,
      80,
    );
    expect(node.getStereoTelemetry?.().correlation).toBe(-1);
    node.dispose();
    const split = fxMock.createdNodes.find((n) => n.kind === 'Split')!;
    expect(split.disconnect).not.toHaveBeenCalled();
    expect(split.dispose).toHaveBeenCalledOnce();
  });

  it('wires, reorders, bypasses without reconnecting, and strictly disposes removed FX nodes', () => {
    const engine = new FxChainEngine();
    const a = createFxInstance('saturator', 'c-sat-1');
    const b = createFxInstance('dj-filter', 'c-dj-2');
    const c = createFxInstance('bitcrusher', 'c-crush-3');

    engine.syncBus('chords', [a, b, c], 84);
    expect(engine.getActiveNodeCount('chords')).toBe(3);

    const busInput = engine.getBusInput('chords');
    const disconnectCallsBeforeEdit = (
      busInput.disconnect as unknown as ReturnType<typeof vi.fn>
    ).mock.calls.length;

    // Parameter & bypass updates do not rewire the chain graph
    engine.syncBus(
      'chords',
      [
        { ...a, params: { ...a.params, drive: 0.9 } },
        { ...b, enabled: false },
        c,
      ],
      84,
    );
    expect(
      (busInput.disconnect as unknown as ReturnType<typeof vi.fn>).mock.calls
        .length,
    ).toBe(disconnectCallsBeforeEdit);
    expect(engine.getActiveNodeCount('chords')).toBe(3);

    // Reorder triggers click-free rewire without leaking nodes
    engine.syncBus('chords', [c, a, b], 84);
    expect(engine.getActiveNodeCount('chords')).toBe(3);
    expect(
      (busInput.disconnect as unknown as ReturnType<typeof vi.fn>).mock.calls
        .length,
    ).toBeGreaterThan(disconnectCallsBeforeEdit);

    // Removing 1 node disposes all its internal Tone objects
    const nodesBeforeRemove = fxMock.createdNodes.length;
    engine.syncBus('chords', [c, a], 84);
    expect(engine.getActiveNodeCount('chords')).toBe(2);
    expect(fxMock.createdNodes.length).toBe(nodesBeforeRemove);
    const disposedCount = fxMock.createdNodes.filter(
      (n) => n.dispose.mock.calls.length > 0,
    ).length;
    expect(disposedCount).toBeGreaterThanOrEqual(4);

    // Full dispose cleans up remaining plugins and buses
    engine.dispose();
    expect(engine.getActiveNodeCount()).toBe(0);
    for (const node of fxMock.createdNodes) {
      expect(node.dispose).toHaveBeenCalled();
    }
    expect(FX_PLUGINS.bitcrusher.category).toBe('LO-FI TEXTURE');
  });

  it('drops automated values with the plugin they belong to', () => {
    const engine = new FxChainEngine();
    const tape = { ...createFxInstance('tape', 'reused'), id: 'reused' };
    const clipper = { ...createFxInstance('soft-clipper', 'reused'), id: 'reused' };
    const chains = (
      engine as unknown as {
        chains: Map<string, { automated: Map<string, Record<string, number>> }>;
      }
    ).chains;
    const { automated } = chains.get('chords')!;

    engine.syncBus('chords', [tape], 80);
    engine.automate('chords', 'reused', 'wow', 0.9);
    expect(automated.get('reused')).toEqual({ wow: 0.9 });
    engine.syncBus('chords', [clipper], 80);
    expect(automated.has('reused')).toBe(false);

    engine.automate('chords', 'reused', 'drive', 0.7);
    engine.syncBus('chords', [], 80);
    expect(automated.has('reused')).toBe(false);

    // Lanes hand their values back a moment later, when the plugin may be gone.
    automated.set('reused', { wow: 0.9 });
    engine.automate('chords', 'reused', 'wow', null);
    expect(automated.has('reused')).toBe(false);
    engine.dispose();
  });
});
