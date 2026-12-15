# SPEC.md — Lo-Fi & Jazz Harmonic Lab (v1.0 MVP)

## 1. Objetivo del Producto
Aplicación web interactiva tipo *hardware sketchpad* (estética minimalista táctil estilo Teenage Engineering / Dieter Rams) para construir progresiones de acordes Lo-Fi, Neo-Soul y R&B Jazz, escucharlas en tiempo real con humanización orgánica y exportarlas como archivo `.mid` multipista listo para DAWs (Ableton, FL Studio, Logic).

## 2. Stack Tecnológico Obligatorio
- **Framework:** React 19 + TypeScript (strict mode) + Vite
- **Estilos:** Tailwind CSS (tema oscuro/grafito con acentos cálidos naranja/ámbar y tipografía monoespaciada)
- **Estado Global:** Zustand (lectura directa vía `useStore.getState()` dentro del reloj de audio para evitar re-renders de React en cada beat)
- **Motor de Audio:** `tone` (Tone.js)
- **Teoría Musical:** `tonal` (Tonal.js)
- **Exportación MIDI:** `@tonejs/midi`
- **Testing:** Vitest + Testing Library

## 3. Arquitectura de Carpetas
```text
src/
├── types/
│   └── music.ts            # Contratos de datos inmutables
├── store/
│   └── useLabStore.ts      # Estado global + serialización URL (Base64)
├── engine/
│   ├── voiceLeading.ts     # Algoritmo puro de voicings e inversiones (sin Tone.js)
│   ├── humanizer.ts        # Cálculo puro de strum, jitter, swing y velocity
│   ├── midiExporter.ts     # Generador de archivo .mid Tipo 1 (multipista)
│   └── audioEngine.ts      # Singleton de Tone.js (Transport, FM Rhodes, FX, Analyser)
├── data/
│   └── presets.ts          # 6 progresiones curadas por mood (80-90 BPM)
└── components/
    ├── TransportBar.tsx    # Play/Stop, BPM, Key, Preset selector, Export MIDI, Share URL
    ├── ChordGrid.tsx       # 4 a 8 pads táctiles editables (cifrado, duración, octava, mute)
    ├── ChordEditor.tsx     # Selector rápido de raíz, cualidad (maj7, m7, 9, m9, 13) y bajo invertido
    ├── KnobControl.tsx     # Perilla arrastrable verticalmente (mouse + touch)
    ├── FxRack.tsx          # Controles de Humanize + LPF Cutoff, Tape Wobble, Vinyl Noise, Reverb
    └── Oscilloscope.tsx    # Visualizador Canvas 2D a 60fps leyendo Tone.Analyser
```

## 4. Reglas del Motor Musical (Invariantes)

### 4.1 Parseo y Bajo Invertido (Slash Chords)
- Debe soportar acordes complejos y bajos invertidos: `Fmaj7`, `C/E`, `Am9`, `Em/G`, `Dm11`, `G13`.
- La **pista de bajo** toma siempre la nota del slash si existe (`E` en `C/E`, `G` en `Em/G`); de lo contrario, la fundamental del acorde. Se posiciona en la octava 2 (rango MIDI 36–52).
- Las **notas del voicing** (mano derecha) se posicionan alrededor de la octava 3–4 (rango MIDI 48–76) y nunca colisionan con el registro grave del bajo.

### 4.2 Algoritmo de Voice Leading (`voiceLeading.ts`)
- Función pura y determinista: `resolveProgression(slots: ChordSlot[], enableVoiceLeading: boolean): ResolvedChord[]`.
- Para el primer acorde activo, usar la inversión más cercana al centro tonal (MIDI 60 / C4).
- Para cada acorde siguiente, generar las inversiones válidas dentro del rango MIDI 48–76 y elegir la que minimice la **suma de distancias absolutas en semitonos** (o distancia al centroide del acorde previo), evitando saltos bruscos de octava.

### 4.3 Humanización (`humanizer.ts`)
- Determinista mediante semilla opcional (`seed`) para que los tests y la exportación MIDI coincidan exactamente con lo escuchado.
- **Strum:** Desfase progresivo entre las notas del voicing (0 a 30 ms, ascendente).
- **Timing Jitter:** Variación aleatoria acotada (`-timingJitterMs` a `+timingJitterMs`), truncada para que ninguna nota del compás 1 comience en tiempo negativo (`time >= 0`).
- **Velocity:** Base `0.72` para acordes y `0.82` para bajo, modulada por `velocityVariance` y acotada entre `0.25` y `1.0`.

### 4.4 Cadena de Audio en Tiempo Real (`audioEngine.ts`)
- **Instrumento base (sin assets externos obligatorios):** `Tone.PolySynth(Tone.FMSynth)` configurado con envolvente suave y modulación cálida estilo Rhodes eléctrico + `Tone.MonoSynth` (sub-bajo limpio sinusoidal/triangular).
- **Cadena FX:** `Synth -> Tone.Filter (lowpass) -> Tone.Vibrato (tape wobble lento) -> Tone.Reverb -> Tone.Analyser -> Destination`.
- **Textura de vinilo:** Generador procedural en Web Audio (`Tone.Noise("pink")` + filtro paso-banda + micro-pops sutiles) con ganancia controlada por `fx.vinylNoise`.
- Cambiar BPM, filtros o humanización en vivo **no** debe generar clics ni fugas de memoria al reiniciar el `Transport`.

### 4.5 Exportación MIDI (`midiExporter.ts`)
- Genera un archivo `.mid` estándar (Formato 1) usando `@tonejs/midi` con el BPM del proyecto en el header.
- **Track 0 (`Chords`):** Notas del voicing con `voiceLeading`, `strum`, `jitter` y `velocity` ya horneados.
- **Track 1 (`Bass`):** Línea de bajo limpia (incluyendo notas invertidas de slash chords) en octava 2.

## 5. Presets Iniciales Obligatorios (`presets.ts`)
Incluir al menos 6 progresiones listas para tocar al cargar la app:
1. **Late Night Walk (82 BPM, C Major):** `Fmaj7` → `C/E` → `Am9` → `Em/G`
2. **Rainy Rhodes (78 BPM, F Minor):** `Fm9` → `Bbm9` → `Eb13` → `Abmaj7`
3. **Neo-Soul Velvet (86 BPM, D Minor):** `Dm9` → `G13` → `Cmaj9` → `A7alt`
4. **Tokyo Subway (84 BPM, G Major):** `Cmaj7` → `Bm7` → `Am9` → `Gmaj7`
5. **Sunday Coffee (80 BPM, Eb Major):** `Abmaj7` → `Gm7` → `Fm9` → `Eb/G`
6. **Midnight Loop (88 BPM, A Minor):** `Am9` → `Fmaj7` → `Dm9` → `E7#9`

## 6. Criterios de Aceptación (MVP)
- [ ] `npm run build` y `npm run test` pasan con 0 errores y 0 warnings de TypeScript.
- [ ] Tests unitarios en Vitest verifican:
  1. Parseo correcto de slash chords (`C/E` coloca `E2` en el bajo).
  2. El *voice leading* reduce la distancia promedio en semitonos respecto a acordes en posición fundamental.
  3. El archivo MIDI generado tiene exactamente 2 pistas, BPM correcto, tiempos no negativos y velocities dentro de `[0.25, 1.0]`.
- [ ] Al presionar Play por primera vez se desbloquea `Tone.start()` correctamente según políticas de autoplay del navegador.
- [ ] Botón "Share" copia una URL con el estado serializado en query param `?p=...` que restaura la progresión al abrirla.