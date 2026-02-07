/**
 * AI Assistant for Strudel CodeMirror REPL
 * Minimal functional style — no classes
 */

import { strudelCheatsheet } from './strudel-cheatsheet.js';

export function createAIAssistant(editor, { apiKey = '' } = {}) {
  const apiUrl = 'https://gen.pollinations.ai/v1/chat/completions';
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

  // --- helpers ---

  const escapeHtml = (text) => {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  };

  const formatContent = (content) =>
    content
      .replace(/<code>([\s\S]*?)<\/code>/g, (_, code) =>
        `<div class="code-block-container"><pre><code>${escapeHtml(code.trim())}</code></pre></div>`)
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
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'openai-fast',
        messages: msgs,
        stream: true,
        temperature: 0.7,
      }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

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
            el.innerHTML = formatContent(fullText);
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

  const callAI = async (contextMessages) => {
    state.isProcessing = true;
    showLoading(true);
    try {
      const system = { role: 'system', content: getSystemPrompt() };
      await fetchResponse([system, ...contextMessages.slice(-10)]);
    } catch (err) {
      console.error('AI Assistant Error:', err);
      addMessage('assistant', 'Sorry, I encountered an error. Please try again.');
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
    if (/^\[\w+\]/.test(msg) && /error|not found|invalid/.test(msg)) {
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
