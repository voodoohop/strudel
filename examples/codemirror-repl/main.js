import { StrudelMirror } from '@strudel/codemirror';
import { blippyRhodes } from './tunes';
import { evalScope } from '@strudel/core';
import './style.css';
import { initAudioOnFirstClick } from '@strudel/webaudio';
import { transpiler } from '@strudel/transpiler';
import { getAudioContext, webaudioOutput, registerSynthSounds, samples, aliasBank, getDestinationGain } from '@strudel/webaudio';
import { registerSoundfonts } from '@strudel/soundfonts';
import { createAIAssistant } from './ai-assistant.js';
import { initHydra, clearHydra } from '@strudel/hydra';

// Initialize AI Assistant first (needed for error callback)
let aiAssistant;

const editor = new StrudelMirror({
  defaultOutput: webaudioOutput,
  getTime: () => getAudioContext().currentTime,
  transpiler,
  root: document.getElementById('editor'),
  initialCode: '',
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
      import('@strudel/tonal'),
      import('@strudel/webaudio'),
      import('@strudel/hydra'),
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
      soft(samples(gh('TristanCacqueray/mirus'))),
      soft(samples(gh('felixroos/estuary-samples'))),
      soft(samples(gh('salsicha/capoeira_strudel'))),
      soft(samples(gh('Bubobubobubobubo/Dough-Amen'))),
      soft(samples(gh('cleary/samples-flbass'))),
      // wyan/livecoding-samples — excluded, trailing comma in their strudel.json
      soft(samples({
        _base: 'https://raw.githubusercontent.com/wyan/livecoding-samples/main/',
        fr_birds: ['fr_birds/fr_birds_echo_humm_2s.wav', 'fr_birds/fr_birds_echo_humm_8s.wav', 'fr_birds/fr_birds_echo_humm_81s.wav', 'fr_birds/fr_birds_echo_humm_tape.wav'],
        fr_ocean: ['724582__sachajulien__atlantic-ocean-waves.wav'],
        bass: ['bass/drone0.wav'],
      })),
    ]);
    await initHydra({ feedStrudel: true });
  },
});

document.getElementById('play').addEventListener('click', () => editor.evaluate());
document.getElementById('stop').addEventListener('click', () => { editor.stop(); clearHydra(); });

// Toggle code editor visibility
const editorEl = document.getElementById('editor');
const toggleCodeBtn = document.getElementById('toggle-code');
toggleCodeBtn.addEventListener('click', () => {
  const hidden = editorEl.classList.toggle('hidden');
  toggleCodeBtn.classList.toggle('active', !hidden);
});

// Initialize AI Assistant (API key handled via BYOP auth flow in ai-assistant.js)
aiAssistant = createAIAssistant(editor);

// --- Recording ---
const recordBtn = document.getElementById('record-btn');
let recorder = null;

let audioDest = null; // persists across recordings

recordBtn.addEventListener('click', () => {
  if (recorder) {
    recorder.stop();
    return;
  }

  const canvas = document.getElementById('hydra-canvas');
  const gainNode = getDestinationGain();
  if (!canvas) { console.warn('No hydra-canvas found'); return; }
  if (!gainNode) { console.warn('Audio not initialized — play something first'); return; }

  const audioCtx = getAudioContext();
  const videoStream = canvas.captureStream(30);

  // Create audio destination once and keep it connected
  if (!audioDest) {
    audioDest = audioCtx.createMediaStreamDestination();
    gainNode.connect(audioDest);
  }

  const combined = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...audioDest.stream.getAudioTracks(),
  ]);

  const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    .find(t => MediaRecorder.isTypeSupported(t));

  recorder = new MediaRecorder(combined, { mimeType, videoBitsPerSecond: 2_000_000 });
  const chunks = [];

  recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
  recorder.onstop = () => {
    recorder = null;
    recordBtn.textContent = 'Rec';
    recordBtn.classList.remove('recording');

    const blob = new Blob(chunks, { type: mimeType });
    if (blob.size < 1000) { console.warn('Recording too small, likely empty'); return; }

    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.src = url;
    video.controls = true;
    video.style.cssText = 'position:fixed;bottom:20px;right:20px;width:320px;z-index:100;border-radius:8px;border:1px solid rgba(255,255,255,0.2);';
    video.addEventListener('dblclick', () => { video.remove(); URL.revokeObjectURL(url); });
    document.body.appendChild(video);
    console.log(`Recorded ${(blob.size / 1024 / 1024).toFixed(1)}MB ${mimeType}`);
  };

  recorder.start(1000); // collect data every 1s
  recordBtn.textContent = 'Stop';
  recordBtn.classList.add('recording');

  // Auto-stop after 10s
  setTimeout(() => { if (recorder) recorder.stop(); }, 10_000);
});

