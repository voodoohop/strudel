import { StrudelMirror } from '@strudel/codemirror';
import { blippyRhodes } from './tunes';
import { evalScope } from '@strudel/core';
import { drawPianoroll } from '@strudel/draw';
import './style.css';
import { initAudioOnFirstClick } from '@strudel/webaudio';
import { transpiler } from '@strudel/transpiler';
import { getAudioContext, webaudioOutput, registerSynthSounds, samples, aliasBank } from '@strudel/webaudio';
import { registerSoundfonts } from '@strudel/soundfonts';
import { createAIAssistant } from './ai-assistant.js';

// init canvas
const canvas = document.getElementById('roll');
canvas.width = canvas.width * 2;
canvas.height = canvas.height * 2;
const drawContext = canvas.getContext('2d');
const drawTime = [-2, 2]; // time window of drawn haps

// Initialize AI Assistant first (needed for error callback)
let aiAssistant;

const editor = new StrudelMirror({
  defaultOutput: webaudioOutput,
  getTime: () => getAudioContext().currentTime,
  transpiler,
  root: document.getElementById('editor'),
  initialCode: '',
  drawTime,
  onDraw: (haps, time) => drawPianoroll({ haps, time, ctx: drawContext, drawTime, fold: 0 }),
  onEvalError: (error) => {
    // Forward evaluation errors to AI assistant
    if (aiAssistant) {
      aiAssistant.forwardError(error);
    }
  },
  onError: (error) => {
    // Forward scheduler/runtime errors to AI assistant
    if (aiAssistant) {
      aiAssistant.forwardError(error);
    }
  },
  prebake: async () => {
    initAudioOnFirstClick();
    const ds = 'https://raw.githubusercontent.com/felixroos/dough-samples/main';
    const loadModules = evalScope(
      import('@strudel/core'),
      import('@strudel/draw'),
      import('@strudel/mini'),
      import('@strudel/edo'),
      import('@strudel/tonal'),
      import('@strudel/webaudio'),
    );
    const gh = (repo) => `https://raw.githubusercontent.com/${repo}/main/strudel.json`;
    const soft = (p) => p.catch((e) => console.warn('Sample pack failed to load:', e.message));
    await Promise.all([
      loadModules,
      registerSynthSounds(),
      registerSoundfonts(),
      samples('https://raw.githubusercontent.com/tidalcycles/Dirt-Samples/master/strudel.json'),
      samples(`${ds}/tidal-drum-machines.json`),
      samples(`${ds}/Dirt-Samples.json`),
      // Extra sample packs — wrapped in soft() so one failure doesn't break the rest
      soft(samples(gh('Bubobubobubobubo/Dough-Samples'))),
      soft(samples(gh('eddyflux/crate'))),
      soft(samples(gh('wyan/livecoding-samples'))),
      soft(samples(gh('TristanCacqueray/mirus'))),
      soft(samples(gh('felixroos/estuary-samples'))),
      soft(samples(gh('salsicha/capoeira_strudel'))),
      soft(samples(gh('Bubobubobubobubo/Dough-Amen'))),
      soft(samples(gh('cleary/samples-flbass'))),
    ]);
    aliasBank(`${ds}/tidal-drum-machines-alias.json`);
  },
});

document.getElementById('play').addEventListener('click', () => editor.evaluate());
document.getElementById('stop').addEventListener('click', () => editor.stop());

// Initialize AI Assistant (API key handled via BYOP auth flow in ai-assistant.js)
aiAssistant = createAIAssistant(editor);
