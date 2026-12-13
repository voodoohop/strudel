/**
 * AI chat for the Strudel CodeMirror REPL: the visitor describes music, the
 * model answers with Strudel code, and the code is applied and played.
 * Visitors connect their own Pollinations account through <polli-connect>.
 */

import { initAudio } from '@strudel/webaudio';
import { strudelCheatsheet } from './strudel-cheatsheet.js';

const API_URL = 'https://gen.pollinations.ai/v1/chat/completions';
const MODEL_KEY = 'strudel_ai_model';
const HISTORY_KEY = 'strudel_prompt_history';
const MAX_HISTORY = 50;
const MAX_AUTO_FIXES = 2;
const CONTEXT_MESSAGES = 6;

// The old sign-in kept the key in localStorage; never read it again.
localStorage.removeItem('strudel_pollinations_api_key');

const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const CODE_RE = /<code>([\s\S]*?)<\/code>|```[\w-]*\n([\s\S]*?)```/g;

// Escape first, then turn code blocks into a badge (the code itself is in the editor).
const formatContent = (content) =>
  escapeHtml(content)
    .replace(/&lt;code&gt;[\s\S]*?&lt;\/code&gt;|```[\w-]*\n[\s\S]*?```/g, '<div class="code-badge">♫ code applied</div>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>');

// Some models HTML-escape inside <code> tags; Strudel mini-notation needs the raw characters.
const unescapeHtml = (text) =>
  text.replace(/&(lt|gt|quot|#39|amp);/g, (_, e) => ({ lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' })[e]);

const extractCode = (content) => {
  const blocks = [...content.matchAll(CODE_RE)].map((m) => unescapeHtml((m[1] ?? m[2]).trim()));
  return blocks.at(-1) || null;
};

const loadHistory = () => {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY)) || [];
  } catch {
    return [];
  }
};

const saveToHistory = (prompt) => {
  const history = [prompt, ...loadHistory().filter((p) => p !== prompt)].slice(0, MAX_HISTORY);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
};

async function callAPI({ apiKey, model, messages, signal }) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, messages }),
    signal,
  });
  const body = await res.text();
  let json = null;
  try {
    json = JSON.parse(body);
  } catch {}
  if (!res.ok) {
    const detail = json?.error?.message || json?.message || body.slice(0, 300);
    throw new Error(`${res.status}: ${detail}`);
  }
  const content = json?.choices?.[0]?.message?.content;
  if (!content) throw new Error('The model returned an empty reply.');
  return content;
}

export function createAIAssistant(editor) {
  const connect = document.querySelector('polli-connect');
  const panel = document.getElementById('ai-panel');
  const toggleBtn = document.getElementById('ai-toggle');
  const messagesEl = document.getElementById('ai-messages');
  const form = document.getElementById('ai-form');
  const inputEl = document.getElementById('ai-input');
  const sendBtn = document.getElementById('ai-send');
  const modelSelect = document.getElementById('ai-model');
  const historySelect = document.getElementById('ai-history');

  const messages = []; // chat history without editor context
  let busy = false;
  let controller = null;
  let autoFixes = MAX_AUTO_FIXES; // armed by the user's prompt, not by pressing play on their own code
  let pendingErrors = [];
  let errorTimer = null;

  const addMessage = (role, content) => {
    const div = document.createElement('div');
    div.className = `ai-message ${role}`;
    div.innerHTML = formatContent(content);
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return div;
  };

  const setBusy = (value) => {
    busy = value;
    sendBtn.disabled = value;
  };

  const send = async (text) => {
    const apiKey = connect?.apiKey;
    if (!apiKey) return;
    setBusy(true);
    addMessage('user', text);
    messages.push({ role: 'user', content: text });
    const thinking = addMessage('assistant thinking', 'Thinking…');

    // Only the newest message carries the current code, so history stays small.
    const recent = messages.slice(-CONTEXT_MESSAGES);
    const code = editor.code?.trim();
    const last = recent.at(-1);
    const apiMessages = [
      { role: 'system', content: systemPrompt },
      ...recent.slice(0, -1),
      code ? { ...last, content: `${last.content}\n\nCurrent code:\n<context>\n${code}\n</context>` } : last,
    ];

    controller = new AbortController();
    try {
      const reply = await callAPI({ apiKey, model: modelSelect.value, messages: apiMessages, signal: controller.signal });
      messages.push({ role: 'assistant', content: reply });
      addMessage('assistant', reply);
      const newCode = extractCode(reply);
      if (newCode) {
        editor.setCode(newCode);
        editor.evaluate();
      }
    } catch (err) {
      messages.pop(); // drop the unanswered prompt so the next request starts clean
      if (err.name !== 'AbortError') addMessage('error', err.message);
    } finally {
      thinking.remove();
      controller = null;
      setBusy(false);
    }
  };

  const cancel = () => {
    controller?.abort();
    clearTimeout(errorTimer);
    errorTimer = null;
    pendingErrors = [];
  };

  // --- Auto-fix: send errors from running the code back to the model, at most twice in a row ---

  const flushErrors = () => {
    errorTimer = null;
    if (busy || pendingErrors.length === 0) return;
    const errors = pendingErrors.splice(0);
    autoFixes++;
    send(`Error${errors.length > 1 ? 's' : ''} after running:\n${errors.map((e) => `- ${e}`).join('\n')}\n\nPlease fix.`);
  };

  const queueError = (text) => {
    if (busy || autoFixes >= MAX_AUTO_FIXES || !connect?.apiKey || pendingErrors.includes(text)) return;
    pendingErrors.push(text);
    errorTimer ??= setTimeout(flushErrors, 2000);
  };

  document.addEventListener('strudel.log', (e) => {
    const msg = e.detail.message;
    if (/error loading|failed to fetch|sample.*not found|loading.*json/i.test(msg)) return;
    if (/^\[\w+\]/.test(msg) && /error|not found|invalid|unknown|can't/i.test(msg)) queueError(msg);
  });

  // --- Prompt history and model choice ---

  const refreshHistory = () => {
    const history = loadHistory();
    historySelect.innerHTML = '<option value="" selected disabled>history</option>';
    for (const prompt of history) {
      const opt = document.createElement('option');
      opt.value = prompt;
      opt.textContent = prompt.length > 60 ? `${prompt.slice(0, 57)}…` : prompt;
      historySelect.appendChild(opt);
    }
    historySelect.hidden = history.length === 0;
  };

  historySelect.addEventListener('change', () => {
    inputEl.value = historySelect.value;
    historySelect.selectedIndex = 0;
    inputEl.focus();
  });

  const savedModel = localStorage.getItem(MODEL_KEY);
  if ([...modelSelect.options].some((o) => o.value === savedModel)) modelSelect.value = savedModel;
  modelSelect.addEventListener('change', () => localStorage.setItem(MODEL_KEY, modelSelect.value));

  // --- Input ---

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const prompt = inputEl.value.trim();
    if (!prompt || busy) return;
    if (!connect?.apiKey) {
      addMessage('error', 'Connect your Pollinations account above to chat.');
      return;
    }
    initAudio(); // Enter is not a click, so unlock audio here too
    cancel(); // errors queued from earlier code don't belong to this prompt
    autoFixes = 0;
    saveToHistory(prompt);
    refreshHistory();
    inputEl.value = '';
    send(prompt);
  });

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  connect?.addEventListener('change', () => connect.apiKey || cancel());

  toggleBtn.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggleBtn.classList.toggle('active', !panel.hidden);
  });

  refreshHistory();
  addMessage('assistant', 'Describe the music you want and press Send. The AI writes Strudel code and plays it.');

  return { cancel };
}

const systemPrompt = `You are a Strudel live-coding assistant. You write algorithmic music in Strudel (JavaScript Tidal Cycles) that plays in the browser.

Follow the user's request. When there is current code, change it as asked instead of starting over, unless the user wants something new. Start simple and build up over several requests.

## Strudel Reference

${strudelCheatsheet}

## Sound Availability

All samples below are pre-loaded and ready to use with s("name") or s("name:N") for variations.

Drums (bare names): bd sd sn hh cp cr lt mt ht rm cb rs (plus 808bd 808sd 808oh etc.)
Drum machines via .bank(): s("bd sd hh oh").bank("RolandTR909")
  Banks: RolandTR808 RolandTR909 RolandTR707 RolandTR505 RolandTR606 CasioRZ1 AkaiLinn etc.
  Note: "oh" only works with .bank(), use "ho" for bare open hihat.
Synths: sawtooth square triangle sine supersaw pulse | Noise: white pink brown crackle
GM soundfonts: gm_piano gm_epiano1 gm_acoustic_bass gm_synth_bass_1 gm_electric_guitar_clean gm_electric_guitar_muted gm_synth_strings_1 gm_xylophone gm_accordion gm_voice_oohs gm_flute gm_trumpet gm_clavinet gm_percussive_organ gm_electric_bass_pick
Dirt-Samples: casio insect wind jazz metal east crow space numbers arpy pluck tabla sax stab

### Extra sample packs (all pre-loaded)

Dough-Samples — electronic production:
  kick(32) snare(27) snare2(17) hat(36) clap(1) crash(6) cowbell(7) shaker(1) perc(27) perc2(39)
  bass(51) bass2(30) bass3(30) synth(41) synth2(40) pad(16) stab(3) zap(5) fx(17)
  drone(2) ambiance(1) impact(1) loop(9) vocal(14) voc(20) bell(1) tom(8)

Crate — world percussion (prefix crate_):
  crate_bd crate_sd crate_hh crate_oh crate_cp crate_cr crate_rd crate_rim
  crate_djembe crate_conga crate_bongo crate_clave crate_block crate_bell
  crate_cowbell crate_sh crate_tb crate_stick crate_perc

Field recordings: fr_birds(4) fr_ocean(1)

Estuary — Latin/world instruments:
  acordeon bajo cuerdas guira quinto tumba ukulele tarola teclado jamblock
  flbass cbow cpluck sprvibe vgut coffee altavoz contratiempos efecto

Capoeira: hits(49) loops(25) — berimbau and caxixi
Amen breaks: amen1(20) amen2(40) amen3(20)
Fretless bass: flbass(17) — finger, pick, palm mute, harmonics
Mirus: haunted(7 notes: C2-C4) small-plate get-it-wet sillica-beads (impulse responses)

NOT available: rhodes

## Response Rules

1. Wrap Strudel code in <code> tags. It is applied and played immediately.
2. ONE <code> block per response with complete, runnable code — no markdown or prose inside <code>. Write < > & " literally inside <code>, never as HTML entities.
3. The user's current code is in <context> tags. Do not use <context> tags yourself.
4. Keep the text outside <code> to one or two short sentences.
5. Prefer $: for multi-pattern compositions. Write compact code: reuse patterns through variables and functions instead of repeating them.
6. Chords: chord("<Dm7 G7 C^7>").voicing(). Chord names go in chord(), never in note().

## Example

<code>
let p = "<0 2 4 [6 7]*2>"
$: s("bd*4, [~ sd]*2, [~ hh]*4").bank("RolandTR909")
$: n(p).scale("A:minor").s("gm_epiano1").room(0.5)
</code>`;
