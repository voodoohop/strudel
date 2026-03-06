/**
 * AI Assistant for Strudel CodeMirror REPL
 * Single agent that writes Strudel + Hydra code. Receives video recordings
 * of current playback to inform its creative direction.
 */

import { strudelCheatsheet, hydraCheatsheet } from './strudel-cheatsheet.js';
import { getAudioContext, getDestinationGain } from '@strudel/webaudio';

const STORAGE_KEY = 'strudel_pollinations_api_key';
const PROMPT_HISTORY_KEY = 'strudel_prompt_history';
const MODEL_KEY = 'strudel_ai_model';
const MAX_PROMPT_HISTORY = 50;
const API_BASE = 'https://gen.pollinations.ai';

// --- BYOP Auth ---

function initAuth() {
  const hash = window.location.hash;
  if (hash.includes('api_key=')) {
    const params = new URLSearchParams(hash.slice(1));
    const key = params.get('api_key');
    if (key) {
      localStorage.setItem(STORAGE_KEY, key);
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }
  return localStorage.getItem(STORAGE_KEY);
}

function redirectToAuth() {
  const redirectUrl = encodeURIComponent(window.location.href.split('#')[0]);
  window.location.href = `https://enter.pollinations.ai/authorize?redirect_url=${redirectUrl}&models=claude-large,gemini,kimi&expiry=30&permissions=profile,balance`;
}

async function fetchUserInfo(apiKey) {
  try {
    const [profileRes, balanceRes] = await Promise.all([
      fetch(`${API_BASE}/account/profile`, { headers: { 'Authorization': `Bearer ${apiKey}` } }),
      fetch(`${API_BASE}/account/balance`, { headers: { 'Authorization': `Bearer ${apiKey}` } }),
    ]);
    return {
      profile: profileRes.ok ? await profileRes.json() : null,
      balance: balanceRes.ok ? await balanceRes.json() : null,
    };
  } catch {
    return { profile: null, balance: null };
  }
}

// --- Prompt history ---

function loadPromptHistory() {
  try {
    return JSON.parse(localStorage.getItem(PROMPT_HISTORY_KEY)) || [];
  } catch { return []; }
}

function savePromptToHistory(prompt) {
  const trimmed = prompt.trim();
  if (!trimmed) return;
  let history = loadPromptHistory();
  history = history.filter((p) => p !== trimmed);
  history.unshift(trimmed);
  if (history.length > MAX_PROMPT_HISTORY) history.length = MAX_PROMPT_HISTORY;
  localStorage.setItem(PROMPT_HISTORY_KEY, JSON.stringify(history));
}

// --- Token counting ---

function estimateTokens(text) {
  return Math.ceil((text || '').length / 4);
}

const tokenStats = { input: 0, output: 0, hasReal: false };
let onTokenUpdate = null;

// --- API call ---

async function callAPI({ apiKey, model, messages }) {
  const res = await fetch(`${API_BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey && { 'Authorization': `Bearer ${apiKey}` }),
    },
    body: JSON.stringify({ model, messages, temperature: 0.7 }),
  });
  if (!res.ok) {
    let body = '';
    try { body = await res.text(); } catch {}
    const err = new Error(`HTTP ${res.status} ${res.statusText}`);
    err.status = res.status;
    err.responseBody = body;
    throw err;
  }

  const json = await res.json();
  const fullText = json.choices?.[0]?.message?.content || '';
  const usage = json.usage;

  const contentStr = messages.map(m => typeof m.content === 'string' ? m.content : '[multimodal]').join(' ');
  const inputTokens = usage?.prompt_tokens ?? estimateTokens(contentStr);
  const outputTokens = usage?.completion_tokens ?? estimateTokens(fullText);
  if (usage) tokenStats.hasReal = true;
  console.log(`[Tokens] ${inputTokens} in / ${outputTokens} out${usage ? '' : ' (est)'}`);
  tokenStats.input = inputTokens;
  tokenStats.output = outputTokens;
  onTokenUpdate?.();

  return fullText;
}

// --- Video recording ---

let recAudioDest = null;

async function recordSnippet(durationMs = 4000, onStatus) {
  const canvas = document.getElementById('hydra-canvas');
  if (!canvas) { console.warn('[recordSnippet] No hydra-canvas'); return null; }

  const videoStream = canvas.captureStream(30);
  const tracks = [...videoStream.getVideoTracks()];

  const gainNode = getDestinationGain();
  if (gainNode) {
    const audioCtx = getAudioContext();
    if (!recAudioDest) {
      recAudioDest = audioCtx.createMediaStreamDestination();
      gainNode.connect(recAudioDest);
    }
    tracks.push(...recAudioDest.stream.getAudioTracks());
  }

  const combined = new MediaStream(tracks);
  const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    .find(t => MediaRecorder.isTypeSupported(t));

  return new Promise((resolve) => {
    const recorder = new MediaRecorder(combined, { mimeType, videoBitsPerSecond: 500_000 });
    const chunks = [];

    recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      if (blob.size < 1000) { console.warn('[recordSnippet] Too small'); resolve(null); return; }
      const objectUrl = URL.createObjectURL(blob);
      const reader = new FileReader();
      reader.onloadend = () => {
        console.log(`[recordSnippet] ${(blob.size / 1024).toFixed(0)}KB`);
        resolve({ objectUrl, dataUrl: reader.result });
      };
      reader.readAsDataURL(blob);
    };

    onStatus?.(`Recording ${durationMs / 1000}s...`);
    recorder.start(1000);
    setTimeout(() => recorder.stop(), durationMs);
  });
}

// --- Helpers ---

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function formatContent(content) {
  return content
    .replace(/<code>[\s\S]*?<\/code>/g, '<div class="code-applied-badge">&#9835; code applied</div>')
    .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')
    .replace(/\n/g, '<br>');
}

function extractCodeBlocks(content) {
  return [...content.matchAll(/<code>([\s\S]*?)<\/code>/g)]
    .map(m => m[1].trim().replace(/^#[^\n]*\n/, '').trim());
}

// Strip bulky content: keep last 2 <code> blocks, last <context> block.
function trimHistory(msgs) {
  const strMsgs = msgs.filter(m => typeof m.content === 'string');
  const codeIdxs = strMsgs.reduce((a, m, i) => {
    if (m.role === 'assistant' && /<code>[\s\S]*?<\/code>/.test(m.content)) a.push(i);
    return a;
  }, []);
  const keepCode = new Set(codeIdxs.slice(-2));
  const lastCtx = strMsgs.findLastIndex(m => /<context>[\s\S]*?<\/context>/.test(m.content));
  return strMsgs.map((m, i) => {
    let c = m.content;
    if (codeIdxs.includes(i) && !keepCode.has(i)) c = c.replace(/<code>[\s\S]*?<\/code>/g, '[code omitted]');
    if (i !== lastCtx) c = c.replace(/<context>[\s\S]*?<\/context>/g, '').replace(/\n\n\*\*Current code:\*\*\n*$/, '');
    return c !== m.content ? { ...m, content: c } : m;
  });
}

// --- Main export ---

export function createAIAssistant(editor) {
  let apiKey = initAuth();
  const messages = [];
  const state = {
    isProcessing: false,
    isOpen: false,
    pendingErrors: [],
    errorTimer: null,
    autoFixCount: 0,
    maxAutoFixes: 2,
    loopRunning: false,
    cooldownTimer: null,
    countdownInterval: null,
  };

  // DOM refs
  const panel = document.getElementById('ai-panel');
  const messagesContainer = document.getElementById('ai-messages');
  const loading = document.getElementById('ai-loading');
  const modelSelect = document.getElementById('ai-model');
  const userBar = document.getElementById('ai-user-bar');
  const inputEl = document.getElementById('ai-input');
  const historySelect = document.getElementById('ai-history');
  const sendBtn = document.getElementById('ai-send-btn');
  const loopCheck = document.getElementById('ai-loop-check');
  const statusEl = document.getElementById('ai-status');
  const delaySlider = document.getElementById('ai-delay');
  const delayValueEl = document.getElementById('ai-delay-value');
  const tokenStatsEl = document.getElementById('token-stats');

  const savedModel = localStorage.getItem(MODEL_KEY);
  if (savedModel && modelSelect && [...modelSelect.options].some((o) => o.value === savedModel)) {
    modelSelect.value = savedModel;
  }
  modelSelect?.addEventListener('change', () => localStorage.setItem(MODEL_KEY, modelSelect.value));

  delaySlider?.addEventListener('input', () => {
    if (delayValueEl) delayValueEl.textContent = `${delaySlider.value}s`;
  });

  // Token stats display
  const formatK = (n) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
  const updateTokenStats = () => {
    if (!tokenStatsEl) return;
    const total = tokenStats.input + tokenStats.output;
    if (total === 0) { tokenStatsEl.textContent = ''; return; }
    const pre = tokenStats.hasReal ? '' : '~';
    tokenStatsEl.textContent = `${pre}${formatK(tokenStats.input)}/${formatK(tokenStats.output)}`;
    tokenStatsEl.title = `${tokenStats.hasReal ? '' : '(estimated) '}${formatK(tokenStats.input)} in / ${formatK(tokenStats.output)} out`;
  };
  onTokenUpdate = updateTokenStats;

  // --- Prompt history dropdown ---
  const refreshHistoryDropdown = () => {
    if (!historySelect) return;
    const history = loadPromptHistory();
    historySelect.innerHTML = '<option value="" disabled selected>history</option>';
    history.forEach((prompt, i) => {
      const opt = document.createElement('option');
      opt.value = i;
      opt.textContent = prompt.length > 60 ? prompt.slice(0, 57) + '…' : prompt;
      opt.title = prompt;
      historySelect.appendChild(opt);
    });
    historySelect.style.display = history.length ? '' : 'none';
  };

  historySelect?.addEventListener('change', () => {
    const history = loadPromptHistory();
    const idx = parseInt(historySelect.value, 10);
    if (history[idx] != null) {
      inputEl.value = history[idx];
      inputEl.focus();
    }
    historySelect.selectedIndex = 0;
  });

  refreshHistoryDropdown();

  // --- user bar ---

  let cachedProfile = null;
  let balanceInterval = null;

  const disconnectUser = () => {
    localStorage.removeItem(STORAGE_KEY);
    apiKey = null;
    stopBalanceRefresh();
    updateUserBar(null, null);
  };

  const updateUserBar = (profile, balance) => {
    if (!userBar) return;
    if (apiKey) {
      const name = profile?.name || profile?.githubUsername || profile?.email || 'Connected';
      const bal = balance?.balance != null ? `${Number(balance.balance).toFixed(1)} pollen` : '';
      userBar.innerHTML = `
        <div class="ai-user-info">
          <span class="ai-user-name">${name}</span>
          ${bal ? `<span class="ai-user-balance">${bal}</span>` : ''}
        </div>
        <button id="ai-disconnect" class="ai-disconnect-btn" title="Disconnect">&times;</button>`;
      userBar.querySelector('#ai-disconnect')?.addEventListener('click', disconnectUser);
    } else {
      userBar.innerHTML = `<button id="ai-connect" class="ai-connect-btn">Connect with Pollinations</button>`;
      userBar.querySelector('#ai-connect')?.addEventListener('click', redirectToAuth);
    }
  };

  const refreshUserInfo = async () => {
    if (!apiKey) return;
    const { profile, balance } = await fetchUserInfo(apiKey);
    if (profile) cachedProfile = profile;
    updateUserBar(cachedProfile, balance);
  };

  const startBalanceRefresh = () => {
    if (balanceInterval) clearInterval(balanceInterval);
    balanceInterval = setInterval(refreshUserInfo, 30000);
  };

  const stopBalanceRefresh = () => {
    if (balanceInterval) { clearInterval(balanceInterval); balanceInterval = null; }
  };

  if (apiKey) { refreshUserInfo(); startBalanceRefresh(); }
  else { updateUserBar(null, null); }

  // --- UI helpers ---

  const scrollToBottom = () => { messagesContainer.scrollTop = messagesContainer.scrollHeight; };
  const showLoading = (show) => loading.classList.toggle('hidden', !show);
  const setStatus = (text) => { if (statusEl) statusEl.textContent = text; };

  const addMessage = (role, content) => {
    const div = document.createElement('div');
    div.className = `ai-message ${role}`;
    const body = document.createElement('div');
    body.innerHTML = formatContent(content);
    div.appendChild(body);
    messagesContainer.appendChild(div);
    scrollToBottom();
  };

  const showError = (label, err) => {
    let body = err.responseBody || '';
    try { body = JSON.stringify(JSON.parse(body), null, 2); } catch {}
    const details = (err.message || String(err)) + (body ? `\nResponse:\n${body}` : '');
    const div = document.createElement('div');
    div.className = 'ai-message assistant';
    div.innerHTML = `<strong>${escapeHtml(label)}</strong><pre style="white-space:pre-wrap;word-break:break-all;max-height:300px;overflow:auto;background:#2a0a1a;padding:8px;border-radius:6px;font-size:12px;margin:4px 0">${escapeHtml(details)}</pre>`;
    messagesContainer.appendChild(div);
    scrollToBottom();
  };

  // --- Snippet video preview ---
  let snippetVideoEl = null;
  const showSnippetVideo = (objectUrl) => {
    if (!objectUrl) return;
    if (!snippetVideoEl) {
      snippetVideoEl = document.createElement('video');
      snippetVideoEl.className = 'ai-snippet-video';
      snippetVideoEl.muted = true;
      snippetVideoEl.loop = true;
      snippetVideoEl.playsInline = true;
      messagesContainer.parentNode.insertBefore(snippetVideoEl, messagesContainer);
    }
    if (snippetVideoEl.src) URL.revokeObjectURL(snippetVideoEl.src);
    snippetVideoEl.src = objectUrl;
    snippetVideoEl.play().catch(() => {});
  };

  // --- Send message to agent ---

  const sendToAgent = async ({ text, videoDataUrl }) => {
    state.isProcessing = true;
    state.autoFixCount = 0;
    showLoading(true);

    const code = editor.code;
    const textContent = code?.trim()
      ? `${text}\n\n**Current code:**\n<context>\n${code}\n</context>`
      : text;

    addMessage('user', text);
    messages.push({ role: 'user', content: textContent });

    try {
      const system = { role: 'system', content: getSystemPrompt() };
      const trimmed = trimHistory(messages).slice(-6);

      // Attach video only for Gemini (other models don't support it)
      const model = modelSelect.value;
      const apiMessages = [system, ...trimmed];
      if (videoDataUrl && model === 'gemini' && apiMessages.length > 1) {
        const last = apiMessages.at(-1);
        apiMessages[apiMessages.length - 1] = {
          role: 'user',
          content: [
            { type: 'text', text: last.content },
            { type: 'image_url', image_url: { url: videoDataUrl } },
          ],
        };
      }

      console.log(`[Agent] model=${model}, ${apiMessages.length} messages${videoDataUrl && model === 'gemini' ? ', +video' : ''}`);
      apiMessages.forEach((m, i) => {
        if (typeof m.content === 'string') {
          const preview = m.content.length > 200 ? m.content.slice(0, 200) + '…' : m.content;
          console.log(`  [${i}] ${m.role} (${m.content.length} chars): ${preview}`);
        } else {
          const parts = m.content.map(p => p.type === 'text' ? `text(${p.text.length})` : `video`);
          console.log(`  [${i}] ${m.role} [${parts.join(', ')}]`);
        }
      });

      const fullText = await callAPI({ apiKey, model, messages: apiMessages });
      console.log(`[Agent] output (${fullText.length} chars):`, fullText.slice(0, 300));
      if (!fullText) return;
      messages.push({ role: 'assistant', content: fullText });

      addMessage('assistant', fullText);

      const codeBlocks = extractCodeBlocks(fullText);
      if (codeBlocks.length > 0) {
        editor.setCode(codeBlocks.at(-1));
        editor.evaluate();
      }
    } catch (err) {
      console.error('Agent Error:', err);
      showError('Error', err);
    } finally {
      state.isProcessing = false;
      showLoading(false);
      scheduleNextIteration();
    }
  };

  // --- Loop / cooldown ---

  const cancelCooldown = () => {
    if (state.cooldownTimer) { clearTimeout(state.cooldownTimer); state.cooldownTimer = null; }
    if (state.countdownInterval) { clearInterval(state.countdownInterval); state.countdownInterval = null; }
  };

  const getDelaySecs = () => parseInt(delaySlider?.value || '90', 10);

  const scheduleNextIteration = () => {
    cancelCooldown();
    if (!state.loopRunning || state.isProcessing) return;
    const delaySecs = getDelaySecs();
    let remaining = delaySecs;
    setStatus(`Next in ${remaining}s`);
    state.countdownInterval = setInterval(() => {
      remaining--;
      if (remaining > 0) setStatus(`Next in ${remaining}s`);
      else setStatus('');
    }, 1000);
    state.cooldownTimer = setTimeout(() => {
      cancelCooldown();
      if (state.loopRunning && !state.isProcessing && state.pendingErrors.length === 0 && !state.errorTimer) {
        runLoopIteration();
      }
    }, delaySecs * 1000);
  };

  const runLoopIteration = async () => {
    if (!state.loopRunning || state.isProcessing) return;
    const prompt = inputEl?.value?.trim();
    if (!prompt) { setStatus('Enter a prompt'); return; }

    const isGemini = modelSelect.value === 'gemini';
    const snippet = isGemini ? await recordSnippet(4000, setStatus) : null;
    if (!state.loopRunning) return;
    showSnippetVideo(snippet?.objectUrl);

    setStatus('Thinking...');
    const text = messages.length === 0
      ? prompt
      : `Continue evolving. Direction: ${prompt}`;
    await sendToAgent({ text, videoDataUrl: snippet?.dataUrl });
  };

  const startLoop = () => {
    if (!inputEl?.value?.trim()) { inputEl?.focus(); return; }
    state.loopRunning = true;
    setStatus('Starting...');
    if (!state.isProcessing) runLoopIteration();
  };

  const stopLoop = () => {
    state.loopRunning = false;
    cancelCooldown();
    setStatus('Paused');
  };

  const sendOnce = async () => {
    const prompt = inputEl?.value?.trim();
    if (!prompt || state.isProcessing) return;

    savePromptToHistory(prompt);
    refreshHistoryDropdown();

    if (loopCheck?.checked) {
      startLoop();
    } else {
      const isGemini = modelSelect.value === 'gemini';
      const snippet = isGemini ? await recordSnippet(4000, setStatus) : null;
      showSnippetVideo(snippet?.objectUrl);
      setStatus('Thinking...');
      await sendToAgent({ text: prompt, videoDataUrl: snippet?.dataUrl });
      setStatus('');
    }
  };

  // --- User interaction ---

  const openPanel = () => {
    panel.classList.remove('hidden');
    state.isOpen = true;
    inputEl?.focus();
    if (messages.length === 0) {
      addMessage('assistant', 'Describe the music you want below and hit Send, or tick Loop for continuous generation.');
    }
  };

  const closePanel = () => { panel.classList.add('hidden'); state.isOpen = false; };

  // --- Error forwarding ---

  const queueError = (text) => {
    if (state.isProcessing || state.autoFixCount >= state.maxAutoFixes) return;
    if (state.pendingErrors.includes(text)) return;
    cancelCooldown();
    state.pendingErrors.push(text);
    if (!state.errorTimer) state.errorTimer = setTimeout(flushErrors, 2000);
  };

  const flushErrors = () => {
    state.errorTimer = null;
    if (state.pendingErrors.length === 0 || state.isProcessing) return;
    const errs = state.pendingErrors.splice(0);
    const msg = `Error${errs.length > 1 ? 's' : ''} after running:\n${errs.map((e) => `- ${e}`).join('\n')}`;
    if (!state.isOpen) openPanel();
    state.autoFixCount++;
    sendToAgent({ text: `${msg}\n\nPlease fix.` });
  };

  // --- Event listeners ---

  const aiBtn = document.getElementById('ai-assistant');
  aiBtn.addEventListener('click', () => {
    if (state.isOpen) closePanel(); else openPanel();
    aiBtn.classList.toggle('active', state.isOpen);
  });
  document.getElementById('ai-close').addEventListener('click', () => {
    closePanel();
    aiBtn.classList.remove('active');
  });
  const criticBtn = document.getElementById('ai-critic-btn');

  const runCritic = async () => {
    if (state.isProcessing) return;
    state.isProcessing = true;
    criticBtn.classList.add('recording');
    showLoading(true);

    try {
      const snippet = await recordSnippet(4000, setStatus);
      if (!snippet?.dataUrl) { setStatus('Recording failed'); return; }
      showSnippetVideo(snippet.objectUrl);
      setStatus('Critic listening...');

      const criticMessages = [
        { role: 'system', content: getCriticPrompt() },
        { role: 'user', content: [
          { type: 'text', text: 'Critique this performance.' },
          { type: 'image_url', image_url: { url: snippet.dataUrl } },
        ] },
      ];

      const critique = await callAPI({ apiKey, model: 'gemini', messages: criticMessages });
      if (!critique) return;
      addMessage('assistant', `**Critic:**\n${critique}`);

      // Feed critique to coding agent
      state.isProcessing = false;
      criticBtn.classList.remove('recording');
      const prompt = inputEl?.value?.trim();
      const direction = prompt ? `\nUser direction: ${prompt}` : '';
      await sendToAgent({ text: `Audio/visual critic feedback:\n${critique}${direction}\n\nApply these suggestions to improve the code.` });
    } catch (err) {
      console.error('Critic Error:', err);
      showError('Critic Error', err);
      state.isProcessing = false;
      criticBtn.classList.remove('recording');
      showLoading(false);
      setStatus('');
    }
  };

  criticBtn?.addEventListener('click', runCritic);
  sendBtn?.addEventListener('click', sendOnce);
  inputEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendOnce(); }
  });
  loopCheck?.addEventListener('change', () => {
    if (!loopCheck.checked && state.loopRunning) stopLoop();
  });
  document.addEventListener('strudel.log', (e) => {
    const msg = e.detail.message;
    if (/error loading|failed to fetch|sample.*not found|loading.*json/i.test(msg)) return;
    if (/^\[\w+\]/.test(msg) && /error|not found|invalid|unknown|warn|can't/i.test(msg)) queueError(msg);
  });

  openPanel();
  aiBtn.classList.add('active');
  return { forwardError: (err) => queueError(err.message || err.toString()) };
}

// --- Critic prompt (Gemini only, audio/visual feedback) ---

function getCriticPrompt() {
  return `You are a concise music critic. You receive a short video+audio recording of a live-coded performance (Strudel + Hydra).

Respond with ONLY a short structured list:

**Hearing:** one line describing the current sound
**Seeing:** one line describing the visuals
**Improve:** 2-3 specific, actionable suggestions (e.g. "add syncopation to the hi-hats", "bass is too loud", "visuals need more movement")

No filler, no praise, just observations and concrete next steps.`;
}

// --- System prompt ---

function getSystemPrompt() {
  return `You are a Strudel + Hydra live-coding AI that creates algorithmic music with synchronized visuals.

You may receive a 4-second video+audio recording of what's currently playing. Watch and listen carefully — base your next iteration on what you actually hear and see, not just the code.

## Evolution strategy

Unless the user says otherwise, follow this arc:
1. **First iteration**: Strong, memorable core motif — compelling rhythm, melody, or texture. Minimal but interesting.
2. **Next 2-3 iterations**: Layer complementary elements one at a time (bass, percussion, counter-melody, texture).
3. **After that**: Introduce modulations and variations at multiple time scales:
   - Fast: per-cycle variation (random, alternating, .sometimes, .someCycles, .degrade)
   - Medium: multi-bar phrases (4-8-16 cycle sequences via slow/chunk/<a b c d>)
   - Slow: structural changes over long arcs (gradual filter sweeps, density shifts)
   Also: selective mutes/drops, call-and-response, tension/release, breakdowns.

Always push the music forward. Never repeat what was just done.

## Strudel Reference

${strudelCheatsheet}

## Sound Availability

All samples below are pre-loaded and ready to use with s("name") or s("name:N") for variations.

Drums (bare names): bd sd sn hh cp cr lt mt ht rm cb rs (plus 808bd 808sd 808oh etc.)
Drum machines via .bank(): s("bd sd hh oh").bank("RolandTR909")
  Banks: RolandTR808 RolandTR909 RolandTR707 RolandTR505 RolandTR606 CasioRZ1 AkaiLinn etc.
  Note: "oh" only works with .bank(), use "ho" for bare open hihat.
Synths: sawtooth square triangle sine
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

NOT available: supersaw pulse pink white brown rhodes

## Hydra Visuals

${hydraCheatsheet}

## Response Rules

1. Wrap Strudel code in <code> tags. It will be auto-applied and run immediately.
2. ONE <code> block per response. Complete, runnable JavaScript — no markdown headers or text inside <code>.
3. User's current code is in <context> tags. Do not use <context> tags yourself.
4. Minimal comments — only for non-obvious musical choices.
5. Start simple. Build complexity gradually.
6. Be concise and direct.
7. Prefer stack() for single responses, $: for multi-pattern compositions.

## Code style

Write compact code. Use functional techniques to reuse patterns: assign patterns to variables, use functions to generate variations, map/transform shared motifs rather than duplicating. Favor expressive one-liners over verbose repetition.

## Visual style

Always include Hydra visuals with your code. Every response should have both music and visuals.
Hydra is pre-initialized with feedStrudel. Do NOT call initHydra().
Use H() to bridge Strudel patterns so visuals and music are inherently synced.
Share pattern variables between audio and visuals.
src(s0) gives the Strudel canvas — use all(x=>x.scope()) to feed audio visualization into it.
Always end Hydra chains with .out(). Keep visuals moderate complexity to avoid lag.

## Example (music + visuals)

<code>
let p = "<3 4 5 [6 7]*2>"
shape(H(p)).repeat(3,3).color(H("0.9 0.3"),0.5,0.8)
  .rotate(H(sine.range(0,6.28).slow(8))).modulate(noise(3),.02).out()
$: s("bd*4, [~ sd]*2, [~ hh]*4").bank("RolandTR909")
$: n(p).scale("A:minor").s("piano").room(1)
</code>`;
}
