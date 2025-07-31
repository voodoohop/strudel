// Strudel Language Cheatsheet
// Comprehensive reference for AI assistant prompts

export const strudelCheatsheet = `# Strudel Language Cheatsheet

A comprehensive reference for the Strudel live coding language - a JavaScript implementation of Tidal Cycles for algorithmic pattern making and music composition.

## Table of Contents
- [Basic Concepts](#basic-concepts)
- [Mini-Notation Syntax](#mini-notation-syntax)
- [Samples](#samples)
- [Notes and Scales](#notes-and-scales)
- [Time Modifiers](#time-modifiers)
- [Audio Effects](#audio-effects)
- [Pattern Functions](#pattern-functions)
- [Conditional Modifiers](#conditional-modifiers)
- [Random Functions](#random-functions)
- [Input/Output](#input-output)
- [Synths](#synths)
- [Examples](#examples)

## Basic Concepts

### Cycles
- Everything in Strudel happens within **cycles** (default 1 second)
- Events are distributed evenly within each cycle
- Adding more events makes each event shorter, not the cycle longer

### Pattern Strings
- Use double quotes \`"pattern"\` for single-line mini-notation
- Use backticks \`\`pattern\`\` for multi-line patterns
- Use single quotes \`'text'\` for literal strings (not parsed as patterns)

## Mini-Notation Syntax

### Basic Sequences
\`\`\`javascript
// Space-separated events in one cycle
s("bd sd hh cp")

// Multiple cycles with commas
s("bd sd, hh*8")
\`\`\`

### Grouping and Subdivision
\`\`\`javascript
// Square brackets create subdivisions
s("bd [sd cp] hh")  // sd and cp share one beat

// Nested subdivisions
s("bd [sd [cp hh]] rim")
\`\`\`

### Repetition and Speed
\`\`\`javascript
// Multiply with *
s("bd*4")           // Play bd 4 times per cycle
s("[bd sd]*2")      // Repeat pattern twice per cycle

// Divide with /
s("bd sd/2")        // Pattern plays over 2 cycles
s("[bd sd cp]/3")   // Pattern plays over 3 cycles
\`\`\`

### Rests and Holds
\`\`\`javascript
// ~ represents silence/rest
s("bd ~ sd ~")

// _ holds previous event
s("bd _ sd _")
\`\`\`

### Alternation
\`\`\`javascript
// < > alternates between options each cycle
s("bd <sd cp>")     // Alternates: bd sd, bd cp, bd sd...

// ! repeats current choice
s("bd <sd!3 cp>")   // sd plays 3 times before switching
\`\`\`

### Polyrhythms
\`\`\`javascript
// { } creates polyrhythms (different cycle lengths)
s("{bd sd, hh*3}")  // bd sd in 2 steps, hh*3 in 3 steps
\`\`\`

### Euclidean Rhythms
\`\`\`javascript
// (steps, pulses) creates euclidean patterns
s("bd(3,8)")        // 3 bd hits distributed over 8 steps
s("bd(5,8,2)")      // 5 hits over 8 steps, rotated by 2
\`\`\`

## Samples

### Default Sample Names
\`\`\`javascript
// Drum samples
s("bd sd rim cp hh oh cr rd")  // Basic drum kit
s("ht mt lt")                  // Toms
s("sh cb tb perc misc fx")     // Percussion & effects
\`\`\`

### Sample Banks
\`\`\`javascript
// Use specific drum machines
s("bd sd hh").bank("RolandTR808")
s("bd sd hh").bank("RolandTR909")

// Pattern banks
s("bd sd hh").bank("<RolandTR808 RolandTR909>")
\`\`\`

### Sample Selection
\`\`\`javascript
// Select specific samples with n()
s("hh*8").n("0 1 2 3")        // Cycle through 4 hihat samples
s("bd").n("<0 1 2>")          // Alternate between 3 kick samples
\`\`\`

### Custom Samples
\`\`\`javascript
// Load custom samples
samples({
  kick: 'https://example.com/kick.wav',
  snare: 'https://example.com/snare.wav'
})

s("kick snare")
\`\`\`

## Notes and Scales

### Basic Notes
\`\`\`javascript
// Chromatic notes
note("c d e f g a b")
note("c3 d3 e3")              // Specific octaves
note("c# db")                 // Sharps and flats
\`\`\`

### Scales and Modes
\`\`\`javascript
// Scale degrees (0-based)
note("0 2 4 7").scale("C major")
note("0 1 2 3").scale("C minor")

// Common scales
.scale("major")      // Ionian
.scale("minor")      // Natural minor
.scale("dorian")
.scale("mixolydian")
.scale("pentatonic")
.scale("blues")
\`\`\`

### MIDI Numbers
\`\`\`javascript
// Direct MIDI note numbers
n("60 64 67 72")              // C major chord
\`\`\`

## Time Modifiers

### Speed Control
\`\`\`javascript
// Fast/slow
.fast(2)            // Double speed
.slow(2)            // Half speed
.fast("<1 2 4>")    // Variable speed

// Early/late timing
.early(0.1)         // Play 0.1 cycles early
.late(0.1)          // Play 0.1 cycles late
\`\`\`

### Rhythm Manipulation
\`\`\`javascript
// Swing
.swing()            // Default swing
.swing(0.1)         // Custom swing amount

// Humanize timing
.jux(rev)           // Different pattern in each ear
.sometimes(rev)     // Sometimes reverse
\`\`\`

## Audio Effects

### Filters
\`\`\`javascript
// Low-pass filter
.lpf(1000)          // Cutoff frequency
.lpq(1000, 10)      // With resonance (Q factor)

// High-pass filter
.hpf(200)
.hpq(200, 5)

// Band-pass filter
.bpf(1000)
.bpq(1000, 10)

// Vowel filter
.vowel("a e i o u")
\`\`\`

### Modulation
\`\`\`javascript
// Amplitude modulation
.am(4)              // Tremolo at 4Hz
.tremolo(4)         // Same as am

// Frequency modulation
.fm(200)            // FM synthesis
.fmh(2)             // FM harmonicity
.fmi(10)            // FM intensity
\`\`\`

### Spatial Effects
\`\`\`javascript
// Reverb
.room(0.5)          // Room size
.size(0.8)          // Reverb size

// Delay
.delay(0.25)        // Delay time
.delaytime(0.5)     // Delay time
.delayfeedback(0.6) // Feedback amount

// Panning
.pan("0 0.5 1")     // Left, center, right
.panspread()        // Auto-spread across stereo field
\`\`\`

### Distortion
\`\`\`javascript
// Overdrive/distortion
.distort(0.5)       // Distortion amount
.crush(4)           // Bit crushing
.shape(0.8)         // Wave shaping
\`\`\`

### Dynamics
\`\`\`javascript
// Volume
.gain(0.8)          // Overall gain
.amp(0.5)           // Same as gain

// Envelope
.attack(0.1)        // Attack time
.decay(0.2)         // Decay time
.sustain(0.7)       // Sustain level
.release(0.5)       // Release time
\`\`\`

## Pattern Functions

### Transformations
\`\`\`javascript
// Reverse
.rev()              // Reverse pattern
.palindrome()       // Forward then backward

// Rotation
.rotate(1)          // Rotate by 1 step
.rotate("<0 1 2>")  // Variable rotation

// Repetition
.ply(3)             // Repeat each event 3 times
.stutter(4)         // Stutter effect
\`\`\`

### Combination
\`\`\`javascript
// Layer patterns
stack(
  s("bd*4"),
  s("hh*8"),
  s("~ sd ~ sd")
)

// Sequence patterns
cat(
  s("bd sd"),
  s("hh*4")
)
\`\`\`

### Selection
\`\`\`javascript
// Choose randomly
choose(["bd", "sd", "cp"])

// Weighted choice
wchoose([
  ["bd", 3],    // Weight 3
  ["sd", 1]     // Weight 1
])
\`\`\`

## Conditional Modifiers

### Probability
\`\`\`javascript
// Sometimes apply function
.sometimes(rev)           // 50% chance
.often(rev)              // 75% chance
.rarely(rev)             // 25% chance
.almostNever(rev)        // 10% chance
.almostAlways(rev)       // 90% chance

// Custom probability
.sometimesBy(0.3, rev)   // 30% chance
\`\`\`

### Conditional Logic
\`\`\`javascript
// Apply on specific cycles
.when(x => x % 4 == 0, rev)     // Every 4th cycle
.unless(x => x % 2 == 0, rev)   // Skip even cycles

// Mask patterns
.mask("1 0 1 0")         // Only play on 1s
.unmask("0 1 0 1")       // Inverse of mask
\`\`\`

## Random Functions

### Random Values
\`\`\`javascript
// Random numbers
rand                // 0 to 1
irand(8)           // 0 to 7 (integers)
range(20, 20000)   // Random in range

// Random choice
choose(["a", "b", "c"])
wchoose([["a", 3], ["b", 1]])  // Weighted

// Perlin noise
perlin.range(200, 2000)  // Smooth random values
\`\`\`

### Chaos and Randomness
\`\`\`javascript
// Shuffle
.shuffle(4)        // Shuffle every 4 cycles
.scramble(8)       // Scramble pattern

// Degradation
.degrade(0.2)      // 20% chance to skip events
.degradeBy(0.5)    // 50% degradation
\`\`\`

## Input/Output

### MIDI
\`\`\`javascript
// MIDI input
.ccv(1)            // CC value 1
.ccn(1)            // CC number 1

// MIDI output
.midi()            // Send to MIDI
.midichan(2)       // MIDI channel 2
\`\`\`

### OSC
\`\`\`javascript
// OSC output
.osc()             // Send OSC messages
.oscport(8000)     // OSC port
\`\`\`

### Audio Input
\`\`\`javascript
// Microphone input
.mic()             // Use microphone
.in(0)             // Audio input 0
\`\`\`

## Synths

### Built-in Synths
\`\`\`javascript
// Basic synths
.s("sawtooth")     // Sawtooth wave
.s("sine")         // Sine wave
.s("square")       // Square wave
.s("triangle")     // Triangle wave

// Complex synths
.s("piano")        // Piano synth
.s("bass")         // Bass synth
.s("pad")          // Pad synth
.s("lead")         // Lead synth
\`\`\`

### Synth Parameters
\`\`\`javascript
// Oscillator control
.wave("sawtooth")  // Waveform
.freq(440)         // Frequency in Hz

// Filter envelope
.cutoff(1000)      // Filter cutoff
.resonance(5)      // Filter resonance
\`\`\`

## Examples

### Basic Drum Pattern
\`\`\`javascript
stack(
  s("bd*4"),
  s("~ sd ~ sd"),
  s("hh*8").gain(0.3),
  s("~ ~ oh ~").gain(0.5)
)
\`\`\`

### Melodic Pattern
\`\`\`javascript
note("0 2 [4 7] 5")
  .scale("C minor")
  .s("piano")
  .lpf(sine.range(200, 2000))
  .room(0.3)
\`\`\`

### Polyrhythmic Pattern
\`\`\`javascript
stack(
  s("bd(3,8)"),
  s("sd(5,16)").gain(0.7),
  s("hh*16").sometimes(rev).gain(0.4)
)
\`\`\`

### Generative Pattern
\`\`\`javascript
note(choose([0,2,4,7,9]))
  .scale(choose(["major", "minor", "dorian"]))
  .s("piano")
  .sometimes(x => x.fast(2))
  .rarely(rev)
  .lpf(perlin.range(400, 4000))
\`\`\`

### Complex Composition
\`\`\`javascript
stack(
  // Drums
  s("bd*4").mask("1 1 1 <1 0>"),
  s("~ sd ~ sd").sometimes(ply(2)),
  s("hh*16").degrade(0.1).gain(0.3),
  
  // Bass
  note("c2*4").when(x => x % 8 >= 4, x => x.add(7))
    .s("sawtooth").lpf(800).gain(0.8),
  
  // Lead
  note("0 2 4 7".fast("<1 2 4>"))
    .scale("C minor")
    .s("square")
    .lpf(sine.range(800, 3200))
    .delay(0.125).room(0.4)
    .pan(sine.range(0, 1))
).slow(2)
\`\`\`

## Tips and Best Practices

1. **Start Simple**: Begin with basic patterns and gradually add complexity
2. **Use Comments**: Add \`//\` comments to document your patterns
3. **Layer Gradually**: Build compositions by stacking simple patterns
4. **Experiment with Randomness**: Use \`sometimes\`, \`choose\`, and \`rand\` for variation
5. **Control Dynamics**: Use \`.gain()\` to balance different elements
6. **Add Space**: Use rests (\`~\`) and filters to create breathing room
7. **Save Patterns**: Use the REPL's save functionality for your creations

## Resources

- [Strudel REPL](https://strudel.cc/) - Main live coding environment
- [Strudel Documentation](https://strudel.cc/learn/) - Complete learning resources
- [Tidal Cycles](https://tidalcycles.org/) - Original pattern language
- [Examples](https://strudel.cc/examples/) - Community patterns and compositions

---

*This cheatsheet covers the core Strudel language features. For the most up-to-date information and advanced features, visit the official Strudel documentation.*`;

export default strudelCheatsheet;
