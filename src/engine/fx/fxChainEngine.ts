import * as Tone from 'tone';
import {
  FX_BUS_IDS,
  type FxBusId,
  type FxInstance,
  type FxRackState,
  type FxStereoTelemetry,
} from '../../types/fx';
import { safeDisconnect, setGainAt } from './dspUtils';
import { createFxNode } from './fxRegistry';
import type { FxDspNode } from './types';

interface BusChain {
  readonly input: Tone.Gain;
  readonly output: Tone.Gain;
  readonly nodes: Map<string, FxDspNode>;
  order: string[];
  readonly automated: Map<string, Record<string, number>>;
  previous?: readonly FxInstance[];
  bpm?: number;
}

export class FxChainEngine {
  private chains = new Map<FxBusId, BusChain>();
  private silenced = false;
  private disposed = false;

  constructor() {
    for (const bus of FX_BUS_IDS) this.ensure(bus);
  }

  private ensure(bus: FxBusId): BusChain {
    const known = this.chains.get(bus);
    if (known) return known;
    const input = new Tone.Gain(1);
    const output = new Tone.Gain(1);
    input.connect(output);
    const chain: BusChain = {
      input,
      output,
      nodes: new Map(),
      order: [],
      automated: new Map(),
    };
    this.chains.set(bus, chain);
    return chain;
  }

  removeBus(bus: FxBusId): void {
    const chain = this.chains.get(bus);
    if (!chain) return;
    this.chains.delete(bus);
    this.disposeChain(chain);
  }

  getBusInput(bus: FxBusId): Tone.Gain {
    return this.ensure(bus).input;
  }

  getBusOutput(bus: FxBusId): Tone.Gain {
    return this.ensure(bus).output;
  }

  syncAll(fxRack: FxRackState, bpm: number): void {
    if (this.disposed) return;
    for (const bus of this.chains.keys()) {
      this.syncBus(bus, fxRack[bus] ?? [], bpm);
    }
  }

  syncBus(bus: FxBusId, instances: readonly FxInstance[], bpm: number): void {
    if (this.disposed) return;
    const chain = this.chains.get(bus);
    if (!chain) return;
    if (chain.previous === instances && chain.bpm === bpm) return;

    const toDispose: FxDspNode[] = [];
    const nextOrder: string[] = [];
    const nextIds = new Set<string>();
    let topologyChanged = false;

    for (const inst of instances) {
      if (nextIds.has(inst.id)) continue;
      nextIds.add(inst.id);
      nextOrder.push(inst.id);

      const existing = chain.nodes.get(inst.id);
      let isNew = false;
      let node: FxDspNode;

      if (!existing || existing.type !== inst.type) {
        if (existing) {
          toDispose.push(existing);
        }
        // Overrides belong to the plugin that left, not to its id.
        chain.automated.delete(inst.id);
        node = createFxNode(inst.type, inst.params, bpm);
        if (this.silenced) {
          node.silence(Tone.now());
        }
        chain.nodes.set(inst.id, node);
        topologyChanged = true;
        isNew = true;
      } else {
        node = existing;
        const previous = chain.previous?.find((item) => item.id === inst.id);
        if (previous?.params !== inst.params || chain.bpm !== bpm)
          node.update({ ...inst.params, ...chain.automated.get(inst.id) }, bpm);
        if (previous?.enabled === inst.enabled) continue;
      }

      node.setEnabled(inst.enabled, isNew || this.silenced);
    }

    for (const [id, oldNode] of chain.nodes) {
      if (!nextIds.has(id)) {
        chain.nodes.delete(id);
        chain.automated.delete(id);
        toDispose.push(oldNode);
        topologyChanged = true;
      }
    }

    if (
      !topologyChanged &&
      (nextOrder.length !== chain.order.length ||
        nextOrder.some((id, idx) => chain.order[idx] !== id))
    ) {
      topologyChanged = true;
    }

    if (topologyChanged) {
      chain.order = nextOrder;
      const now = Tone.now();
      if (!this.silenced) {
        chain.output.gain.cancelScheduledValues(now);
        chain.output.gain.setValueAtTime(0, now);
      }

      safeDisconnect(chain.input);
      for (const node of chain.nodes.values()) {
        safeDisconnect(node.output);
      }

      const ordered = nextOrder
        .map((id) => chain.nodes.get(id))
        .filter((n): n is FxDspNode => Boolean(n));

      if (ordered.length === 0) {
        chain.input.connect(chain.output);
      } else {
        chain.input.connect(ordered[0].input);
        for (let i = 0; i < ordered.length - 1; i++) {
          ordered[i].output.connect(ordered[i + 1].input);
        }
        ordered[ordered.length - 1].output.connect(chain.output);
      }

      if (!this.silenced) {
        chain.output.gain.rampTo(1, 0.018);
      }
    }

    for (const old of toDispose) {
      safeDisconnect(old.output);
      old.dispose();
    }
    chain.previous = instances;
    chain.bpm = bpm;
  }

  /** Overrides one parameter while a lane drives it; null hands it back to the rack. */
  automate(bus: FxBusId, id: string, param: string, value: number | null): void {
    const chain = this.chains.get(bus);
    const inst = chain?.previous?.find((item) => item.id === id);
    const node = chain?.nodes.get(id);
    if (this.disposed || !chain) return;
    if (!inst || !node) {
      chain.automated.delete(id);
      return;
    }
    const values = { ...chain.automated.get(id) };
    if (value === null) delete values[param];
    else if (values[param] === value) return;
    else values[param] = value;
    chain.automated.set(id, values);
    node.update({ ...inst.params, ...values }, chain.bpm ?? 82);
  }

  notifyTransportStep(stepIndex: number, time: number, bpm: number): void {
    if (this.disposed || this.silenced) return;
    for (const chain of this.chains.values()) {
      for (const id of chain.order) {
        chain.nodes.get(id)?.onTransportStep?.(stepIndex, time, bpm);
      }
    }
  }

  getTelemetry(bus: FxBusId, id: string): number {
    if (this.disposed) return 0;
    return this.chains.get(bus)?.nodes.get(id)?.getTelemetry?.() ?? 0;
  }

  getStereoTelemetry(bus: FxBusId, id: string): FxStereoTelemetry | null {
    if (this.disposed) return null;
    return this.chains.get(bus)?.nodes.get(id)?.getStereoTelemetry?.() ?? null;
  }

  silence(now = Tone.now()): void {
    if (this.disposed) return;
    this.silenced = true;
    for (const chain of this.chains.values()) {
      setGainAt(chain.input, 0, now);
      setGainAt(chain.output, 0, now);
      for (const node of chain.nodes.values()) {
        node.silence(now);
      }
    }
  }

  restore(): void {
    if (this.disposed || !this.silenced) return;
    this.silenced = false;
    const now = Tone.now();
    for (const chain of this.chains.values()) {
      setGainAt(chain.input, 1, now);
      setGainAt(chain.output, 1, now);
      for (const node of chain.nodes.values()) {
        node.restore();
      }
    }
  }

  getActiveNodeCount(bus?: FxBusId): number {
    if (bus) {
      return this.chains.get(bus)?.nodes.size ?? 0;
    }
    let total = 0;
    for (const chain of this.chains.values()) {
      total += chain.nodes.size;
    }
    return total;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const chain of this.chains.values()) this.disposeChain(chain);
    this.chains.clear();
  }

  private disposeChain(chain: BusChain): void {
    safeDisconnect(chain.input);
    safeDisconnect(chain.output);
    for (const node of chain.nodes.values()) {
      safeDisconnect(node.output);
      node.dispose();
    }
    chain.nodes.clear();
    chain.order = [];
    try {
      chain.input.dispose();
    } catch {
      // ignore mock dispose issues
    }
    try {
      chain.output.dispose();
    } catch {
      // ignore mock dispose issues
    }
  }
}
