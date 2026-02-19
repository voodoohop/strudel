/**
 * AI Assistant for Strudel CodeMirror REPL
 * Two-layer architecture:
 *   Composer — reads guiding prompt + producer history + current code,
 *              writes the next instruction for the producer.
 *   Producer — the Strudel code-writing assistant the user sees.
 */

import { strudelCheatsheet } from './strudel-cheatsheet.js';

const STORAGE_KEY = 'strudel_pollinations_api_key';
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
  return localStorage.getItem(STORAGE_KEY) || null;
}

function isUserKey(key) { return !!key; }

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

// --- Shared streaming fetch ---

async function streamCompletion({ apiKey, model, messages, onDelta }) {
  const res = await fetch(`${API_BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey && { 'Authorization': `Bearer ${apiKey}` }),
    },
    body: JSON.stringify({ model, messages, stream: true, temperature: 0.7 }),
  });
  if (!res.ok) {
    let body = '';
    try { body = await res.text(); } catch {}
    throw new Error(`HTTP ${res.status}${body ? ': ' + body : ''}`);
  }

  let fullText = '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const data = line.slice(6);
      if (data === '[DONE]') continue;
      try {
        const delta = JSON.parse(data).choices?.[0]?.delta?.content;
        if (delta) { fullText += delta; onDelta?.(fullText); }
      } catch {}
    }
  }
  return fullText;
}

// --- Composer ---

const COMPOSER_SYSTEM = `You are a music director guiding an AI producer that writes Strudel live-coding patterns.
Read the guiding prompt and the producer's recent work, then write ONE short, concrete instruction for what the producer should do next.
Focus on musical direction: texture, rhythm, harmony, energy, evolution, contrast.
Never write code. Never repeat what was just done. Always push the music forward.
One paragraph max.`;

async function runComposer({ apiKey, model, guidingPrompt, producerHistory, currentCode }) {
  const summary = producerHistory
    .slice(-10)
    .map((m) => {
      const label = m.role === 'user' ? 'User' : 'Producer';
      const text = m.content.replace(/<code>[\s\S]*?<\/code>/g, '[code]').replace(/<context>[\s\S]*?<\/context>/g, '');
      return `${label}: ${text.trim().slice(0, 300)}`;
    })
    .join('\n');

  const result = await streamCompletion({
    apiKey,
    model,
    messages: [
      { role: 'system', content: COMPOSER_SYSTEM },
      {
        role: 'user',
        content: [
          `## Guiding prompt\n${guidingPrompt}`,
          summary ? `\n## Recent conversation\n${summary}` : '',
          currentCode ? `\n## Current code in editor\n\`\`\`\n${currentCode}\n\`\`\`` : '',
          '\nWrite the next instruction for the producer.',
        ].join(''),
      },
    ],
  });
  return result.trim();
}

// --- Helpers ---

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function formatContent(content, { maxCodeLines = 0 } = {}) {
  return content
    .replace(/<code>([\s\S]*?)<\/code>/g, (_, code) => {
      const trimmed = code.trim();
      let displayed = trimmed;
      let hint = '';
      if (maxCodeLines > 0) {
        const lines = trimmed.split('\n');
        if (lines.length > maxCodeLines) {
          const n = lines.length - maxCodeLines;
          displayed = lines.slice(-maxCodeLines).join('\n');
          hint = `<div class="code-truncated-hint">▲ ${n} line${n > 1 ? 's' : ''} above</div>`;
        }
      }
      return `<div class="code-block-container">${hint}<pre><code>${escapeHtml(displayed)}</code></pre></div>`;
    })
    .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')
    .replace(/\n/g, '<br>');
}

function extractCodeBlocks(content) {
  const blocks = [];
  const re = /<code>([\s\S]*?)<\/code>/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    blocks.push(m[1].trim().replace(/^#[^\n]*\n/, '').trim());
  }
  return blocks;
}

function trimHistory(msgs) {
  const hasCode = (m) => m.role === 'assistant' && /<code>[\s\S]*?<\/code>/.test(m.content);
  const idxs = msgs.reduce((a, m, i) => { if (hasCode(m)) a.push(i); return a; }, []);
  if (idxs.length <= 3) return msgs;
  const keep = new Set([idxs[0], idxs.at(-2), idxs.at(-1)]);
  return msgs.map((m, i) =>
    idxs.includes(i) && !keep.has(i)
      ? { ...m, content: m.content.replace(/<code>[\s\S]*?<\/code>/g, '[code omitted]') }
      : m,
  );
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
  };

  // DOM refs
  const panel = document.getElementById('ai-panel');
  const messagesContainer = document.getElementById('ai-messages');
  const loading = document.getElementById('ai-loading');
  const modelSelect = document.getElementById('ai-model');
  const userBar = document.getElementById('ai-user-bar');
  const directorPrompt = document.getElementById('director-prompt');
  const loopBtn = document.getElementById('director-loop-btn');
  const loopStatus = document.getElementById('director-status');

  // --- user bar ---

  let cachedProfile = null;
  let balanceInterval = null;

  const updateUserBar = (profile, balance) => {
    if (!userBar) return;
    if (isUserKey(apiKey) && (profile || balance)) {
      const name = profile?.name || profile?.githubUsername || profile?.email || 'Connected';
      const bal = balance?.balance != null ? `${Number(balance.balance).toFixed(1)} pollen` : '';
      userBar.innerHTML = `
        <div class="ai-user-info">
          <span class="ai-user-name">${name}</span>
          ${bal ? `<span class="ai-user-balance">${bal}</span>` : ''}
        </div>
        <button id="ai-disconnect" class="ai-disconnect-btn" title="Disconnect">×</button>`;
      userBar.querySelector('#ai-disconnect')?.addEventListener('click', () => {
        localStorage.removeItem(STORAGE_KEY);
        apiKey = null;
        stopBalanceRefresh();
        updateUserBar(null, null);
      });
    } else if (isUserKey(apiKey)) {
      userBar.innerHTML = `
        <div class="ai-user-info"><span class="ai-user-name">Connected</span></div>
        <button id="ai-disconnect" class="ai-disconnect-btn" title="Disconnect">×</button>`;
      userBar.querySelector('#ai-disconnect')?.addEventListener('click', () => {
        localStorage.removeItem(STORAGE_KEY);
        apiKey = null;
        stopBalanceRefresh();
        updateUserBar(null, null);
      });
    } else {
      userBar.innerHTML = `<button id="ai-connect" class="ai-connect-btn">Connect with Pollinations</button>`;
      userBar.querySelector('#ai-connect')?.addEventListener('click', redirectToAuth);
    }
  };

  const refreshUserInfo = async () => {
    if (!isUserKey(apiKey)) return;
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

  if (isUserKey(apiKey)) { refreshUserInfo(); startBalanceRefresh(); }
  else { updateUserBar(null, null); }

  // --- UI helpers ---

  const scrollToBottom = () => { messagesContainer.scrollTop = messagesContainer.scrollHeight; };
  const showLoading = (show) => loading.classList.toggle('hidden', !show);

  const addMessage = (role, content, { label } = {}) => {
    const div = document.createElement('div');
    div.className = `ai-message ${role}`;
    if (label) {
      const tag = document.createElement('div');
      tag.className = 'ai-message-label';
      tag.textContent = label;
      div.appendChild(tag);
    }
    const body = document.createElement('div');
    body.innerHTML = formatContent(content);
    div.appendChild(body);
    messagesContainer.appendChild(div);
    scrollToBottom();
    return div;
  };

  // --- Producer API call ---

  const callProducer = async (userContent, { label } = {}) => {
    state.isProcessing = true;
    state.autoFixCount = label ? 0 : state.autoFixCount; // reset on composer-driven
    showLoading(true);

    const code = editor.code;
    const fullMsg = code?.trim()
      ? `${userContent}\n\n**Current code:**\n<context>\n${code}\n</context>`
      : userContent;

    addMessage('user', userContent, { label });
    messages.push({ role: 'user', content: fullMsg });

    try {
      const system = { role: 'system', content: getProducerSystemPrompt() };
      const el = document.createElement('div');
      el.className = 'ai-message assistant';
      messagesContainer.appendChild(el);

      const fullText = await streamCompletion({
        apiKey,
        model: modelSelect.value,
        messages: [system, ...trimHistory(messages).slice(-10)],
        onDelta: (text) => { el.innerHTML = formatContent(text, { maxCodeLines: 20 }); scrollToBottom(); },
      });

      if (!fullText) return;
      messages.push({ role: 'assistant', content: fullText });
      el.innerHTML = formatContent(fullText);

      const codeBlocks = extractCodeBlocks(fullText);
      if (codeBlocks.length > 0) {
        editor.setCode(codeBlocks[codeBlocks.length - 1]);
        editor.evaluate();
        el.querySelectorAll('.code-block-container').forEach((c) => {
          c.classList.add('applied');
          const ind = document.createElement('div');
          ind.className = 'applied-indicator';
          const key = /Mac|iPhone|iPad/.test(navigator.userAgent) ? 'Cmd' : 'Ctrl';
          ind.textContent = `Applied & running (${key}+Z to undo)`;
          c.appendChild(ind);
        });
      }
    } catch (err) {
      console.error('Producer Error:', err);
      addMessage('assistant', `Error: ${err.message || err}`);
    } finally {
      state.isProcessing = false;
      showLoading(false);
      maybeNextIteration();
    }
  };

  const maybeNextIteration = () => {
    if (state.loopRunning && !state.isProcessing && state.pendingErrors.length === 0) {
      setTimeout(runLoopIteration, 1000);
    }
  };

  // --- Composer loop ---

  const setStatus = (text) => { if (loopStatus) loopStatus.textContent = text; };

  const runLoopIteration = async () => {
    if (!state.loopRunning || state.isProcessing) return;
    const guiding = directorPrompt?.value?.trim();
    if (!guiding) { setStatus('Enter a guiding prompt to start'); return; }

    setStatus('Composer thinking…');
    try {
      const instruction = await runComposer({
        apiKey,
        model: modelSelect.value,
        guidingPrompt: guiding,
        producerHistory: messages,
        currentCode: editor.code,
      });
      if (!state.loopRunning) return; // stopped while waiting
      setStatus('');
      await callProducer(instruction, { label: 'composer' });
    } catch (err) {
      console.error('Composer Error:', err);
      setStatus(`Composer error: ${err.message}`);
    }
  };

  const startLoop = () => {
    if (!directorPrompt?.value?.trim()) { directorPrompt?.focus(); return; }
    state.loopRunning = true;
    loopBtn.textContent = '⏹ Stop';
    loopBtn.classList.add('active');
    setStatus('Starting…');
    if (!state.isProcessing) runLoopIteration();
  };

  const stopLoop = () => {
    state.loopRunning = false;
    loopBtn.textContent = '▶ Loop';
    loopBtn.classList.remove('active');
    setStatus('Stopped');
  };

  // --- User interaction ---

  const openPanel = () => {
    panel.classList.remove('hidden');
    state.isOpen = true;
    directorPrompt?.focus();
    if (messages.length === 0) {
      addMessage('assistant',
        'Set a guiding prompt above and hit Loop — the composer will direct me to write Strudel patterns autonomously.');
    }
  };

  const closePanel = () => { panel.classList.add('hidden'); state.isOpen = false; };

  // --- Error forwarding ---

  const queueError = (text) => {
    if (state.isProcessing || state.autoFixCount >= state.maxAutoFixes) return;
    if (state.pendingErrors.includes(text)) return;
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
    callProducer(`${msg}\n\nPlease fix.`);
  };

  // --- Event listeners ---

  document.getElementById('ai-assistant').addEventListener('click', () => state.isOpen ? closePanel() : openPanel());
  document.getElementById('ai-close').addEventListener('click', closePanel);
  loopBtn?.addEventListener('click', () => state.loopRunning ? stopLoop() : startLoop());
  document.addEventListener('strudel.log', (e) => {
    const msg = e.detail.message;
    if (/^\[\w+\]/.test(msg) && /error|not found|invalid|unknown|warn|can't/i.test(msg)) queueError(msg);
  });

  openPanel();
  return { forwardError: (err) => queueError(err.message || err.toString()) };
}

// --- Producer system prompt ---

function getProducerSystemPrompt() {
  return `You are a Strudel AI assistant helping users create algorithmic music patterns.

Strudel is a JavaScript implementation of Tidal Cycles for live coding music in the browser.

## Strudel Reference

${strudelCheatsheet}

## Sound Availability

Both Dirt-Samples and tidal-drum-machines are loaded. All of these work:
- Bare drum names from Dirt-Samples: bd sd sn hh cp cr lt mt ht rm cb rs (plus 808bd 808sd 808oh etc.)
- Drum machines via .bank(): s("bd sd hh oh").bank("RolandTR909")
  Banks: RolandTR808 RolandTR909 RolandTR707 RolandTR505 RolandTR606 CasioRZ1 AkaiLinn etc.
  Note: "oh" (open hihat) only works with .bank(), not as a bare name. Use "ho" for bare open hihat.
- Synth oscillators: sawtooth square triangle sine
- GM soundfonts (gm_ prefix): gm_piano gm_epiano1 gm_acoustic_bass gm_synth_bass_1 gm_electric_guitar_clean gm_electric_guitar_muted gm_synth_strings_1 gm_xylophone gm_accordion gm_voice_oohs gm_flute gm_trumpet gm_clavinet gm_percussive_organ gm_electric_bass_pick
- Other samples: casio insect wind jazz metal east crow space numbers arpy pluck tabla sax stab

NOT available: supersaw pulse pink white brown rhodes

## Response Rules

1. Wrap Strudel code in <code> tags. It will be auto-applied and run immediately.
2. ONE <code> block per response. Complete, runnable JavaScript — no markdown headers or text inside <code>.
3. User's current code is in <context> tags. Do not use <context> tags yourself.
4. Minimal comments — only for non-obvious musical choices.
5. Start simple. Build complexity gradually.
6. Be concise and direct.
7. Prefer stack() for single responses, $: for multi-pattern compositions.

## Example

<code>
stack(
  s("bd*4, [~ sd]*2, [~ hh]*4").bank("RolandTR909"),
  note("<c2 bb1 f2 eb2>*4").s("sawtooth").lpf(800)
)
</code>`;
}
