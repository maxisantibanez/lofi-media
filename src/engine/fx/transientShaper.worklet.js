class LoFiTransientShaperProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'attack',
        defaultValue: 0,
        minValue: -1,
        maxValue: 1,
        automationRate: 'k-rate',
      },
      {
        name: 'sustain',
        defaultValue: 0,
        minValue: -1,
        maxValue: 1,
        automationRate: 'k-rate',
      },
    ];
  }

  constructor() {
    super();
    this.port.onmessage = ({ data }) => { if (data === 'dispose') this.disposed = true; };
    this._fast = [];
    this._slow = [];
    this._gain = [];
  }

  process(inputs, outputs, parameters) {
    if (this.disposed) return false;
    const input = inputs[0];
    const output = outputs[0];
    if (!output) return true;

    const attackAmt = Math.max(-1, Math.min(1, parameters.attack[0] ?? 0));
    const sustainAmt = Math.max(-1, Math.min(1, parameters.sustain[0] ?? 0));

    const sr =
      typeof sampleRate === 'number' && sampleRate > 0 ? sampleRate : 44100;
    const fastAtt = 1 - Math.exp(-1 / (0.0015 * sr));
    const fastRel = 1 - Math.exp(-1 / (0.025 * sr));
    const slowAtt = 1 - Math.exp(-1 / (0.025 * sr));
    const slowRel = 1 - Math.exp(-1 / (0.22 * sr));
    const gainSmooth = 1 - Math.exp(-1 / (0.001 * sr));

    for (let ch = 0; ch < output.length; ch++) {
      const outCh = output[ch];
      const inCh = input?.[ch] ?? input?.[0];
      if (this._fast[ch] === undefined) {
        this._fast[ch] = 0;
        this._slow[ch] = 0;
        this._gain[ch] = 1;
      }

      let fast = this._fast[ch];
      let slow = this._slow[ch];
      let gain = this._gain[ch];

      for (let i = 0; i < outCh.length; i++) {
        const sample = inCh ? inCh[i] : 0;
        const absSample = Math.abs(sample);

        fast += (absSample - fast) * (absSample > fast ? fastAtt : fastRel);
        slow += (absSample - slow) * (absSample > slow ? slowAtt : slowRel);

        const norm = fast + slow + 1e-4;
        const transRatio = Math.max(0, fast - slow) / norm;
        const sustainRatio = Math.max(0, slow - fast) / norm;

        const targetDb = Math.max(
          -18,
          Math.min(14, attackAmt * transRatio * 24 + sustainAmt * sustainRatio * 22),
        );
        const targetGain = Math.pow(10, targetDb / 20);
        gain += (targetGain - gain) * gainSmooth;

        outCh[i] = Math.max(-1.5, Math.min(1.5, sample * gain));
      }

      this._fast[ch] = fast;
      this._slow[ch] = slow;
      this._gain[ch] = gain;
    }

    return true;
  }
}

registerProcessor('lofi-transient-shaper', LoFiTransientShaperProcessor);
