class LoFiBitcrusherProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'bitDepth',
        defaultValue: 10,
        minValue: 4,
        maxValue: 16,
        automationRate: 'k-rate',
      },
      {
        name: 'sampleRateReduction',
        defaultValue: 0.35,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate',
      },
    ];
  }

  constructor() {
    super();
    this.port.onmessage = ({ data }) => { if (data === 'dispose') this.disposed = true; };
    this._phases = [];
    this._held = [];
  }

  process(inputs, outputs, parameters) {
    if (this.disposed) return false;
    const input = inputs[0];
    const output = outputs[0];
    if (!output) return true;

    const bits = Math.max(4, Math.min(16, parameters.bitDepth[0] ?? 10));
    const reduction = Math.max(
      0,
      Math.min(1, parameters.sampleRateReduction[0] ?? 0.35),
    );
    const holdSamples = Math.max(1, Math.round(1 + Math.pow(reduction, 1.5) * 24));
    const stepSize = 1 / holdSamples;
    const quantLevels = Math.pow(2, bits - 1);

    for (let ch = 0; ch < output.length; ch++) {
      const outCh = output[ch];
      const inCh = input?.[ch] ?? input?.[0];
      if (this._phases[ch] === undefined) {
        this._phases[ch] = 0;
        this._held[ch] = 0;
      }
      let phase = this._phases[ch];
      let held = this._held[ch];

      for (let i = 0; i < outCh.length; i++) {
        const sample = inCh ? inCh[i] : 0;
        phase += stepSize;
        if (phase >= 1) {
          phase -= 1;
          held = Math.max(
            -1,
            Math.min(1, Math.round(sample * quantLevels) / quantLevels),
          );
        }
        outCh[i] = held;
      }

      this._phases[ch] = phase;
      this._held[ch] = held;
    }

    return true;
  }
}

registerProcessor('lofi-bitcrusher', LoFiBitcrusherProcessor);
