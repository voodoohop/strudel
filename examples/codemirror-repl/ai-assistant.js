/**
 * AI Assistant for Strudel CodeMirror REPL
 * Minimal functional style — no classes
 */

import { strudelCheatsheet } from './strudel-cheatsheet.js';

const STORAGE_KEY = 'strudel_pollinations_api_key';
const API_BASE = 'https://gen.pollinations.ai';

// --- BYOP Auth ---

function initAuth() {
  // 1. Check URL hash for api_key (redirect back from enter.pollinations.ai)
  const hash = window.location.hash;
  if (hash.includes('api_key=')) {
    const params = new URLSearchParams(hash.slice(1));
    const key = params.get('api_key');
    if (key) {
      localStorage.setItem(STORAGE_KEY, key);
      // Clean hash from URL without reload
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }
  // 2. Return stored key or null (anonymous)
  return localStorage.getItem(STORAGE_KEY) || null;
}

function isUserKey(key) {
  return !!key;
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
    const profile = profileRes.ok ? await profileRes.json() : null;
    const balance = balanceRes.ok ? await balanceRes.json() : null;
    return { profile, balance };
  } catch {
    return { profile: null, balance: null };
  }
}

export function createAIAssistant(editor, { apiKey: initialKey = '' } = {}) {
  const apiUrl = `${API_BASE}/v1/chat/completions`;
  let apiKey = initAuth();
  const messages = [];
  const messageQueue = [];
  const state = {
    isProcessing: false,
    isOpen: false,
    pendingErrors: [],
    errorTimer: null,
    autoFixCount: 0,
    maxAutoFixes: 2,
  };

  // DOM refs
  const panel = document.getElementById('ai-panel');
  const messagesContainer = document.getElementById('ai-messages');
  const input = document.getElementById('ai-input');
  const sendBtn = document.getElementById('ai-send');
  const loading = document.getElementById('ai-loading');
  const modelSelect = document.getElementById('ai-model');
  const userBar = document.getElementById('ai-user-bar');

  // --- user info ---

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
        <button id="ai-disconnect" class="ai-disconnect-btn" title="Disconnect">×</button>
      `;
      userBar.querySelector('#ai-disconnect')?.addEventListener('click', () => {
        localStorage.removeItem(STORAGE_KEY);
        apiKey = null;
        stopBalanceRefresh();
        updateUserBar(null, null);
      });
    } else if (isUserKey(apiKey)) {
      userBar.innerHTML = `
        <div class="ai-user-info"><span class="ai-user-name">Connected</span></div>
        <button id="ai-disconnect" class="ai-disconnect-btn" title="Disconnect">×</button>
      `;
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

  // Fetch user info if we have a user key, refresh balance every 30s
  let cachedProfile = null;
  let balanceInterval = null;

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

  if (isUserKey(apiKey)) {
    refreshUserInfo();
    startBalanceRefresh();
  } else {
    updateUserBar(null, null);
  }

  // --- helpers ---

  const escapeHtml = (text) => {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  };

  const formatContent = (content, { maxCodeLines = 0 } = {}) =>
    content
      .replace(/<code>([\s\S]*?)<\/code>/g, (_, code) => {
        const trimmed = code.trim();
        let displayed = trimmed;
        let hiddenHeader = '';
        if (maxCodeLines > 0) {
          const lines = trimmed.split('\n');
          if (lines.length > maxCodeLines) {
            const hidden = lines.length - maxCodeLines;
            displayed = lines.slice(-maxCodeLines).join('\n');
            hiddenHeader = `<div class="code-truncated-hint">▲ ${hidden} line${hidden > 1 ? 's' : ''} above</div>`;
          }
        }
        return `<div class="code-block-container">${hiddenHeader}<pre><code>${escapeHtml(displayed)}</code></pre></div>`;
      })
      .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')
      .replace(/\n/g, '<br>');

  const scrollToBottom = () => {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  };

  const showLoading = (show) => loading.classList.toggle('hidden', !show);

  const addMessage = (role, content) => {
    const div = document.createElement('div');
    div.className = `ai-message ${role}`;
    div.innerHTML = formatContent(content);
    messagesContainer.appendChild(div);
    scrollToBottom();
    return div;
  };

  const extractCodeBlocks = (content) => {
    const blocks = [];
    let match;
    const re = /<code>([\s\S]*?)<\/code>/g;
    while ((match = re.exec(content)) !== null) {
      // strip accidental markdown headers inside code
      blocks.push(match[1].trim().replace(/^#[^\n]*\n/, '').trim());
    }
    return blocks;
  };

  // --- API (streaming) ---

  const fetchResponse = async (msgs) => {
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey && { 'Authorization': `Bearer ${apiKey}` }),
      },
      body: JSON.stringify({
        model: modelSelect.value,
        messages: msgs,
        stream: true,
        temperature: 0.7,
      }),
    });
    if (!response.ok) {
      let body = '';
      try { body = await response.text(); } catch {}
      throw new Error(`HTTP ${response.status}${body ? ': ' + body : ''}`);
    }

    // create message element for streaming into
    const el = document.createElement('div');
    el.className = 'ai-message assistant';
    messagesContainer.appendChild(el);

    let fullText = '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep incomplete line

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const data = line.slice(6);
        if (data === '[DONE]') continue;
        try {
          const chunk = JSON.parse(data);
          const delta = chunk.choices?.[0]?.delta?.content;
          if (delta) {
            fullText += delta;
            el.innerHTML = formatContent(fullText, { maxCodeLines: 20 });
            scrollToBottom();
          }
        } catch {}
      }
    }

    if (!fullText) return;

    messages.push({ role: 'assistant', content: fullText });

    // re-render final content and auto-apply code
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
  };

  // Keep history compact: for assistant messages that contain <code> blocks,
  // only retain the first and last two — the rest have their code stripped
  // so the model still has conversational context without giant code payloads.
  const trimHistory = (msgs) => {
    const hasCode = (m) => m.role === 'assistant' && /<code>[\s\S]*?<\/code>/.test(m.content);
    const codeIdxs = msgs.reduce((acc, m, i) => { if (hasCode(m)) acc.push(i); return acc; }, []);
    if (codeIdxs.length <= 3) return msgs; // first + last two already within budget
    // keep full content for: first code turn, and the last two code turns
    const keep = new Set([codeIdxs[0], codeIdxs[codeIdxs.length - 2], codeIdxs[codeIdxs.length - 1]]);
    return msgs.map((m, i) => {
      if (!codeIdxs.includes(i) || keep.has(i)) return m;
      // strip code from middle turns but preserve surrounding prose
      return { ...m, content: m.content.replace(/<code>[\s\S]*?<\/code>/g, '[code omitted]') };
    });
  };

  const callAI = async (contextMessages) => {
    state.isProcessing = true;
    showLoading(true);
    try {
      const system = { role: 'system', content: getSystemPrompt() };
      await fetchResponse([system, ...trimHistory(contextMessages).slice(-10)]);
    } catch (err) {
      console.error('AI Assistant Error:', err);
      const errMsg = err.message || err.toString();
      addMessage('assistant', `Error: ${errMsg}`);
    } finally {
      state.isProcessing = false;
      showLoading(false);
      drainQueue();
    }
  };

  const drainQueue = () => {
    if (state.isProcessing || messageQueue.length === 0) return;
    const next = messageQueue.shift();
    messages.push({ role: 'user', content: next });
    callAI(messages);
  };

  // --- user interaction ---

  const openPanel = () => {
    panel.classList.remove('hidden');
    state.isOpen = true;
    input.focus();
    if (messages.length === 0) {
      addMessage('assistant',
        'Welcome! I can help you write Strudel patterns, debug errors, and explore musical ideas.\n\n' +
        'Try asking me to:\n- Create a drum pattern or melody\n- Add effects to your code\n' +
        '- Explain how something works\n- Fix an error\n\n' +
        'Your current editor code is shared as context automatically. Code I suggest will be applied and run automatically.');
    }
  };

  const closePanel = () => {
    panel.classList.add('hidden');
    state.isOpen = false;
  };

  const sendMessage = async () => {
    const text = input.value.trim();
    if (!text) return;

    state.autoFixCount = 0;
    input.value = '';

    const code = editor.code;
    const fullMessage = code?.trim()
      ? `${text}\n\n**Current code:**\n<context>\n${code}\n</context>`
      : text;

    addMessage('user', text);

    if (state.isProcessing) {
      messageQueue.push(fullMessage);
      return;
    }

    messages.push({ role: 'user', content: fullMessage });
    callAI(messages);
  };

  // --- error forwarding ---
  // All errors (eval, scheduler, logger) go through one path:
  // deduplicate → accumulate for 2s → send to AI

  const queueError = (text) => {
    if (state.isProcessing || state.autoFixCount >= state.maxAutoFixes) return;
    if (state.pendingErrors.includes(text)) return;
    state.pendingErrors.push(text);
    if (!state.errorTimer) {
      state.errorTimer = setTimeout(flushPendingErrors, 2000);
    }
  };

  const flushPendingErrors = () => {
    state.errorTimer = null;
    if (state.pendingErrors.length === 0 || state.isProcessing) return;

    const errors = state.pendingErrors.splice(0);
    const msg = `Error${errors.length > 1 ? 's' : ''} after running:\n${errors.map(e => `- ${e}`).join('\n')}`;

    if (!state.isOpen) openPanel();
    addMessage('user', msg);
    messages.push({ role: 'user', content: `${msg}\n\nCurrent code:\n<context>\n${editor.code}\n</context>\n\nPlease fix.` });

    state.autoFixCount++;
    callAI(messages);
  };

  const forwardError = (error) => {
    queueError(error.message || error.toString());
  };

  // --- event listeners ---

  document.getElementById('ai-assistant').addEventListener('click', () => state.isOpen ? closePanel() : openPanel());
  document.getElementById('ai-close').addEventListener('click', closePanel);
  sendBtn.addEventListener('click', sendMessage);
  input.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
  document.addEventListener('strudel.log', (e) => {
    const msg = e.detail.message;
    if (/^\[\w+\]/.test(msg) && /error|not found|invalid|unknown|warn|can't/i.test(msg)) {
      queueError(msg);
    }
  });

  // open by default
  openPanel();

  // public API for main.js error callbacks
  return { forwardError };
}

// --- system prompt ---

function getSystemPrompt() {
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
