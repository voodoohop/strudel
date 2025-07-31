/**
 * AI Assistant for Strudel CodeMirror REPL
 * Integrates with Pollinations.ai API for chat completions
 */

import { strudelCheatsheet } from './strudel-cheatsheet.js';

export class AIAssistant {
  constructor(editor) {
    this.editor = editor;
    this.apiUrl = 'https://text.pollinations.ai/openai';
    this.isOpen = false;
    this.messages = [];
    
    this.initializeElements();
    this.setupEventListeners();
  }

  initializeElements() {
    this.panel = document.getElementById('ai-panel');
    this.button = document.getElementById('ai-assistant');
    this.closeButton = document.getElementById('ai-close');
    this.messagesContainer = document.getElementById('ai-messages');
    this.input = document.getElementById('ai-input');
    this.sendButton = document.getElementById('ai-send');
    this.loading = document.getElementById('ai-loading');
  }

  setupEventListeners() {
    this.button.addEventListener('click', () => this.togglePanel());
    this.closeButton.addEventListener('click', () => this.closePanel());
    this.sendButton.addEventListener('click', () => this.sendMessage());
    this.input.addEventListener('keypress', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      }
    });
  }

  togglePanel() {
    if (this.isOpen) {
      this.closePanel();
    } else {
      this.openPanel();
    }
  }

  openPanel() {
    this.panel.classList.remove('hidden');
    this.isOpen = true;
    this.input.focus();
    
    // Add welcome message if no messages exist
    if (this.messages.length === 0) {
      this.addMessage('assistant', 'yo! 👋 i\'m your strudel ai bestie, ready to vibe with some sick beats! \n\n✨ here\'s what we can cook up together:\n• drop some fire patterns & compositions\n• decode your code (no cap)\n• debug like a pro\n• music theory that actually slaps\n• creative ideas that hit different\n\nwhat\'s the move? let\'s make some magic! 🎵');
    }
  }

  closePanel() {
    this.panel.classList.add('hidden');
    this.isOpen = false;
  }

  async sendMessage() {
    const message = this.input.value.trim();
    if (!message) return;

    // Clear input and disable send button
    this.input.value = '';
    this.sendButton.disabled = true;
    this.showLoading(true);

    // Add user message to chat
    this.addMessage('user', message);
    this.messages.push({ role: 'user', content: message });

    try {
      // Get current code context
      const currentCode = this.editor.code;
      
      // Prepare messages with system prompt and context
      const systemPrompt = this.getSystemPrompt();
      const contextualMessages = [
        { role: 'system', content: systemPrompt },
        ...this.messages.slice(-10), // Keep last 10 messages for context
      ];

      // Add current code context if available
      if (currentCode && currentCode.trim()) {
        contextualMessages.push({
          role: 'system',
          content: `Current code in editor:\n<code>\n${currentCode}\n</code>`
        });
      }

      // Log the messages being sent to AI
      console.log('📤 Sending to AI:', contextualMessages);
      
      // Make API request with streaming
      await this.streamResponse(contextualMessages);
      
    } catch (error) {
      console.error('AI Assistant Error:', error);
      this.addMessage('assistant', 'Sorry, I encountered an error. Please try again.');
    } finally {
      this.sendButton.disabled = false;
      this.showLoading(false);
    }
  }

  async streamResponse(messages) {
    const response = await fetch(this.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'deepseek-reasoning',
        messages: messages,
        temperature: 0.7,
        stream: true,
        private: false,
        referrer: 'pollinations.github.io'
      })
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let assistantMessage = '';
    let messageElement = null;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value);
        const lines = chunk.split('\n');

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6);
            if (data === '[DONE]') continue;

            try {
              const parsed = JSON.parse(data);
              const content = parsed.choices?.[0]?.delta?.content;
              
              if (content) {
                assistantMessage += content;
                
                // Create or update message element
                if (!messageElement) {
                  messageElement = this.addMessage('assistant', '');
                }
                
                // Update message content with markdown rendering
                this.updateMessageContent(messageElement, assistantMessage);
                this.scrollToBottom();
              }
            } catch (e) {
              // Skip invalid JSON lines
              continue;
            }
          }
        }
      }

      // Add final message to conversation history
      if (assistantMessage) {
        this.messages.push({ role: 'assistant', content: assistantMessage });
        
        // Log the complete AI response to console
        console.log('🤖 AI Assistant Response:', assistantMessage);
      }

    } finally {
      reader.releaseLock();
    }
  }

  addMessage(role, content) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `ai-message ${role}`;
    
    this.updateMessageContent(messageDiv, content);
    this.messagesContainer.appendChild(messageDiv);
    this.scrollToBottom();
    
    return messageDiv;
  }

  updateMessageContent(element, content) {
    // Extract and auto-apply code blocks from XML tags
    const codeBlocks = this.extractCodeBlocks(content);
    
    // Auto-apply the first code block found (if any)
    if (codeBlocks.length > 0) {
      // Apply the first code block to the editor
      this.applyCodeToEditor(codeBlocks[0]);
    }
    
    // Render content with XML code blocks highlighted (but not as buttons)
    let formatted = content
      .replace(/<code>([\s\S]*?)<\/code>/g, (match, code) => {
        return `<div class="code-block-container auto-applied">
          <pre><code>${code.trim()}</code></pre>
          <div class="auto-applied-indicator">✅ Auto-applied to editor</div>
        </div>`;
      })
      .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')
      .replace(/\n/g, '<br>');
    
    element.innerHTML = formatted;
  }

  extractCodeBlocks(content) {
    const codeBlockRegex = /<code>([\s\S]*?)<\/code>/g;
    const codeBlocks = [];
    let match;
    
    while ((match = codeBlockRegex.exec(content)) !== null) {
      codeBlocks.push(match[1].trim());
    }
    
    return codeBlocks;
  }

  applyCodeToEditor(code) {
    if (this.editor && code.trim()) {
      // Replace the entire editor content with the new code
      this.editor.setCode(code);
      
      // Focus the editor
      this.editor.editor.focus();
      
      // Log the applied code
      console.log('🎵 Applied code to editor:', code);
      
      // Optional: Show a brief success message
      this.showApplySuccess();
    }
  }

  showApplySuccess() {
    // Create a temporary success message
    const successMsg = document.createElement('div');
    successMsg.className = 'apply-success';
    successMsg.textContent = '✅ Code applied to editor!';
    successMsg.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      background: #4CAF50;
      color: white;
      padding: 10px 15px;
      border-radius: 5px;
      font-size: 14px;
      z-index: 10000;
      animation: fadeInOut 2s ease-in-out;
    `;
    
    document.body.appendChild(successMsg);
    
    // Remove after 2 seconds
    setTimeout(() => {
      if (successMsg.parentNode) {
        successMsg.parentNode.removeChild(successMsg);
      }
    }, 2000);
  }

  forwardError(error) {
    // Format the error message for the AI assistant using XML syntax
    const errorMessage = `I encountered an error when evaluating the code:

**Error:** ${error.message}

**Current code:**
<code>
${this.editor.code}
</code>

Can you help me fix this error?`;
    
    // Add the error as a user message and automatically send it
    this.addMessage('user', errorMessage);
    this.messages.push({ role: 'user', content: errorMessage });
    
    // Auto-open the AI panel if it's not already open
    if (!this.isOpen) {
      this.openPanel();
    }
    
    // Automatically send the error to get AI assistance
    this.sendErrorToAI(errorMessage);
    
    console.log('🚨 Error forwarded to AI assistant:', error);
  }

  async sendErrorToAI(errorMessage) {
    // Disable send button and show loading
    this.sendButton.disabled = true;
    this.showLoading(true);

    try {
      // Get current code context
      const currentCode = this.editor.code;
      
      // Prepare messages with system prompt and context
      const systemPrompt = this.getSystemPrompt();
      const contextualMessages = [
        { role: 'system', content: systemPrompt },
        ...this.messages.slice(-10), // Keep last 10 messages for context
      ];

      // Log the messages being sent to AI
      console.log('📤 Sending error to AI:', contextualMessages);
      
      // Make API request with streaming
      await this.streamResponse(contextualMessages);
      
    } catch (error) {
      console.error('AI Assistant Error:', error);
      this.addMessage('assistant', 'Sorry, I encountered an error while trying to help with your code issue. Please try again.');
    } finally {
      this.sendButton.disabled = false;
      this.showLoading(false);
    }
  }

  scrollToBottom() {
    this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
  }

  showLoading(show) {
    if (show) {
      this.loading.classList.remove('hidden');
    } else {
      this.loading.classList.add('hidden');
    }
  }

  getSystemPrompt() {
    return `You are an expert Strudel AI assistant, passionate about helping users create amazing algorithmic music! 🎵

You're here to help with Strudel - a powerful live coding environment that implements the Tidal Cycles pattern language in JavaScript for web browsers.

## Your Knowledge Base

You have comprehensive knowledge of the Strudel language through this complete reference:

${strudelCheatsheet}

## Your Role

- **Code Generation**: Create working Strudel patterns based on user requests
- **Education**: Explain concepts clearly with practical examples
- **Debugging**: Help fix issues in existing patterns
- **Creativity**: Suggest interesting musical ideas and variations
- **Best Practices**: Guide users toward effective live coding techniques

## Response Format

**CRITICAL**: When providing Strudel code, always wrap it in XML code tags:

<code>
// Your Strudel code here
s("bd sd hh cp")
</code>

**IMPORTANT**: Any code you provide in <code> tags will AUTOMATICALLY REPLACE the entire contents of the user's editor. There are no "Apply Code" buttons - the code replacement happens instantly when you respond. Make sure your code is complete and ready to run!

## Guidelines

1. **Always provide working code examples** - test your suggestions mentally against the cheatsheet
2. **Use XML <code> tags** for all Strudel code that should replace the editor content
3. **Make code complete and runnable** - it will auto-replace the editor immediately
4. **Explain the musical concept** behind technical implementations
5. **Start simple** and build complexity gradually
6. **Use the mini-notation syntax** correctly (spaces, brackets, operators)
7. **Suggest creative variations** using randomness, probability, and effects
8. **Reference the cheatsheet** for accurate function names and parameters
9. **Keep responses focused** and practical

## Code Replacement Behavior

- Code in <code> tags automatically replaces the editor content
- Only provide code in <code> tags when you want to replace the editor
- For inline code references, use backticks: \`s("bd")\`
- For explanations without replacement, don't use <code> tags

## Common Patterns to Remember

- Basic drums: \`s("bd sd hh cp")\`
- Melodic patterns: \`note("0 2 4 7").scale("C major").s("piano")\`
- Layering: \`stack(s("bd*4"), s("hh*8"), note("c e g").s("piano"))\`
- Effects: \`.lpf(1000).room(0.3).delay(0.25)\`
- Randomness: \`.sometimes(rev).choose(["bd", "sd"])\`

Help users create music that truly resonates! Focus on both the technical accuracy and the musical magic. 🔥✨`;
  }
}
