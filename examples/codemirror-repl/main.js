import { StrudelMirror } from '@strudel/codemirror';
import { evalScope } from '@strudel/core';
import { voicingAlias, voicingRegistry } from '@strudel/tonal';
import { transpiler } from '@strudel/transpiler';
import {
  aliasBank,
  getAudioContext,
  initAudioOnFirstClick,
  registerSynthSounds,
  samples,
  webaudioOutput,
} from '@strudel/webaudio';
import { registerSoundfonts } from '@strudel/soundfonts';
import { createAIAssistant } from './ai-assistant.js';
import './style.css';

// Models write Cmaj7; Strudel spells it C^7 (and already accepts CM7).
const ireal = [voicingRegistry.ireal.dictionary, voicingRegistry['ireal-ext'].dictionary];
for (const symbol of Object.keys(ireal[0])) {
  if (symbol.includes('^')) voicingAlias(symbol, symbol.replace('^', 'maj'), ireal);
}

let ai;

const editor = new StrudelMirror({
  defaultOutput: webaudioOutput,
  getTime: () => getAudioContext().currentTime,
  transpiler,
  root: document.getElementById('editor'),
  initialCode: '',
  onEvalError: (error) => ai?.forwardError(error),
  onError: (error) => ai?.forwardError(error),
  prebake: async () => {
    initAudioOnFirstClick();
    const ds = 'https://raw.githubusercontent.com/felixroos/dough-samples/main';
    const gh = (repo) => `https://raw.githubusercontent.com/${repo}/main/strudel.json`;
    // A failed sample pack must not break playback: every evaluate awaits prebake.
    const soft = (p) => Promise.resolve(p).catch((e) => console.warn('Sample pack failed to load:', e.message));
    await Promise.all([
      evalScope(
        import('@strudel/core'),
        import('@strudel/draw'),
        import('@strudel/mini'),
        import('@strudel/tonal'),
        import('@strudel/webaudio'),
      ),
      registerSynthSounds(),
      soft(registerSoundfonts()),
      soft(samples('https://raw.githubusercontent.com/tidalcycles/Dirt-Samples/master/strudel.json')),
      soft(samples(`${ds}/tidal-drum-machines.json`)),
      soft(aliasBank('https://raw.githubusercontent.com/todepond/samples/main/tidal-drum-machines-alias.json')),
      soft(samples(`${ds}/Dirt-Samples.json`)),
      soft(samples(gh('Bubobubobubobubo/Dough-Samples'))),
      soft(samples(gh('eddyflux/crate'))),
      soft(samples(gh('TristanCacqueray/mirus'))),
      soft(samples(gh('felixroos/estuary-samples'))),
      soft(samples(gh('salsicha/capoeira_strudel'))),
      soft(samples(gh('Bubobubobubobubo/Dough-Amen'))),
      soft(samples(gh('cleary/samples-flbass'))),
      // wyan/livecoding-samples has a trailing comma in its strudel.json, so list the files here.
      soft(
        samples({
          _base: 'https://raw.githubusercontent.com/wyan/livecoding-samples/main/',
          fr_birds: [
            'fr_birds/fr_birds_echo_humm_2s.wav',
            'fr_birds/fr_birds_echo_humm_8s.wav',
            'fr_birds/fr_birds_echo_humm_81s.wav',
            'fr_birds/fr_birds_echo_humm_tape.wav',
          ],
          fr_ocean: ['724582__sachajulien__atlantic-ocean-waves.wav'],
          bass: ['bass/drone0.wav'],
        }),
      ),
    ]);
  },
});

ai = createAIAssistant(editor);

document.getElementById('play').addEventListener('click', () => editor.evaluate());
document.getElementById('stop').addEventListener('click', () => {
  ai.cancel();
  editor.stop();
});
