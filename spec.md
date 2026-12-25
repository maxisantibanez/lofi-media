# SPEC.md — Lo-Fi & Jazz Harmonic Lab (v2.0)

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
│   ├── useLabStore.ts      # Estado global + validación y enlaces
│   ├── songActions.ts      # Edición de patrones, clips y automatización
│   ├── history.ts          # Deshacer / rehacer
│   └── projects.ts         # Proyectos .hlab.json y ranuras locales
├── engine/
│   ├── voiceLeading.ts     # Algoritmo puro de voicings e inversiones (sin Tone.js)
│   ├── humanizer.ts        # Cálculo puro de strum, jitter, swing y velocity
│   ├── song.ts             # Compila patrones y clips a un timeline de semicorcheas
│   ├── arranger.ts         # Forma de canción y conversión de proyectos antiguos
│   ├── bend.ts             # Curvas de bend
│   ├── automation.ts       # Destinos y lectura de curvas
│   ├── pluckedString.ts    # Cuerda pulsada
│   ├── midiExporter.ts     # Generador de archivo .mid Tipo 1 (multipista)
│   └── audioEngine.ts      # Transporte, mezcla, automatización y FX
├── data/
│   └── presets.ts          # Presets de proyecto
└── components/
    ├── Timeline.tsx        # Arreglo: clips, gestos, partes y zoom
    ├── Browser.tsx         # Patrones del proyecto y biblioteca
    ├── Dock.tsx            # Editor inferior redimensionable
    ├── AutomationLane.tsx  # Curvas de automatización
    ├── BendView.tsx        # Editor de bend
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

### 4.5 Canción
- Un proyecto tiene **patrones** por pista (acordes, bajo, melodía, batería) y **clips** que los colocan en el timeline. Varios clips pueden compartir patrón; "Make unique" los separa.
- El patrón abierto de cada pista vive en la raíz del estado y no lleva `content` en `song.patterns`. Los demás guardan ahí el suyo.
- Cada pista carga **un instrumento** (sintetizador o batería) y se puede añadir, sustituir, renombrar o borrar, sin límite práctico. Tiene su sonido, efectos, mezcla y automatización, guardados por id. Sin `song.tracks` son las cuatro por defecto, cuyo id es su tipo.
- El tipo de una pista (`chords`, `bass`, `melody`, `drums`) decide cómo se escribe, no qué suena: cualquier sonido puede tocar cualquiera de los tres primeros.
- Los patrones son de un tipo, no de una pista: cualquier pista del mismo tipo puede tocarlos. `song.opens` recuerda en cuál trabaja cada una.
- Con varias pistas de acordes, la superior guía al bajo y la melodía; las de abajo cubren sus huecos.
- En táctil, un dedo desplaza y solo arrastra clips seleccionados. Tocar añade o selecciona, dos toques editan, mantener abre el menú y dos dedos hacen zoom.
- Una pista toca un clip a la vez: el que se suelta recorta a los que cubre. Un clip más largo que su patrón lo repite; `offset` indica por dónde empieza.
- El bajo y la melodía generados siguen a los acordes que suenan debajo. Dibujados a mano, tienen longitud propia.
- La automatización y los marcadores van en beats de la canción.
- Modos de reproducción: `section` (Pattern) repite solo el patrón de la pista seleccionada, aunque otra esté en solo; `song` recorre los clips, con bucle opcional de toda la canción o de un rango.
- Los proyectos y enlaces anteriores (secciones y bloques) se convierten a clips al abrirlos, en `arranger.ts`.
- Todo está en 4/4, sobre una rejilla de semicorcheas.
- La automatización y sus curvas solo actúan en modo `song`. Al parar, cada control vuelve a su valor.

### 4.6 Bend de acordes
- `bend.ts` es la única fuente de la curva: la usan la pantalla, el sintetizador y el MIDI.
- Alcance: por defecto el bend se edita para toda la canción; "Only <patrón>" lo limita al que está abierto.
- Afinación: **In key** (cada nota se detiene en notas de la tonalidad y pasa de una a otra con un glide corto), **Tape** (acordes, bajo y melodía se mueven juntos) y **Free** (la curva tal cual, solo en los acordes). Los archivos sin este dato abren en In key.
- Modos: Global (una curva continua para toda la canción), Retrigger (reinicia en cada ataque) y MPE (una curva por nota).

### 4.7 Sonidos
- 42 presets de fábrica: 17 de acordes, 15 de melodía y 10 de bajo. Las guitarras y bajos de cuerda usan un modelo de cuerda pulsada (`pluckedString.ts`), sin samples externos.

- Siete kits de batería (`drumKits.ts`): Lo-Fi, Hip-Hop, House y Techno, más tres variantes con clap en la pista de caja. El kit es del proyecto entero; las muestras propias lo sustituyen solo en esa sesión.

### 4.8 Exportación MIDI (`midiExporter.ts`)
- Archivo Formato 1 con el BPM y 4/4 en la cabecera. Exporta lo que reproduce el transporte: la canción o el patrón seleccionado.
- Pistas `Chords` y `Bass` siempre; `Melody` y `Drums` (canal 10) si contienen notas. Las notas que necesitan curvas de bend distintas a la vez usan pistas y canales adicionales.
- El bend se escribe con un rango de 12 semitonos (RPN 0). En modo canción hay un marcador por cada parte con nombre.
- Por defecto incluye todas las pistas; opcionalmente, solo las audibles según mute y solo.
- La automatización de volumen, panorama y efectos no se exporta.

## 5. Presets de proyecto (`presets.ts`)
Nueve progresiones, cada una abre como canción completa: Late Night Walk, Rainy Rhodes, Neo-Soul Velvet, Tokyo Subway, Sunday Coffee, Midnight Loop, Rooftop Strings, Neon Rain y Glass Arcade.

## 6. Criterios de aceptación
- `npm run build` y `npm test` pasan sin errores.
- Los proyectos y enlaces de versiones anteriores siguen abriendo.
- Un archivo exportado siempre se puede volver a importar, y un enlace nunca omite contenido sin avisar.
- Lo que suena y el MIDI exportado coinciden en notas, tiempos y bend.
- Parar deja silencio completo, sin voces ni nodos retenidos.
