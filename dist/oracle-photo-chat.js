// PALMA Oracle photo attachments: two real photos -> Gemini vision -> inline chat.
// Standalone companion to studio.js. This path does not require Palm Studio.
(() => {
  'use strict';
  const form = document.getElementById('chat-form');
  const messages = document.getElementById('chat-messages');
  const input = document.getElementById('chat-input');
  const send = form?.querySelector('button[type="submit"]');
  const panel = document.getElementById('palma-oracle-attachments');
  const consent = document.getElementById('palma-oracle-photo-consent');
  const mode = document.getElementById('chat-mode');
  if (!form || !messages || !input || !panel || !send || !consent) return;
  const photos = { left: null, right: null };
  const previews = { left: null, right: null };
  let sessionId = null;
  let busy = false;
  const feedback = document.getElementById('palma-oracle-photo-status');
  const $ = id => document.getElementById(id);
  const defaultInputPlaceholder = input.placeholder;

  function bubble(role, text) {
    const b = document.createElement('div');
    b.className = 'chat-bubble ' + role;
    b.textContent = text;
    b.style.whiteSpace = 'pre-wrap';
    messages.appendChild(b);
    messages.scrollTop = messages.scrollHeight;
    return b;
  }
  // PALMA_CHAT_TYPING_V1: display a visual character reveal AFTER the real reply arrives.
  // This is a UI animation, not streamed model tokens. No fabricated content.

  // PALMA_ORACLE_RICH_TEXT_V1: safe Markdown subset; never turn AI text into HTML.
  // Supports headings, paragraphs, lists, bold, italic and inline code.
  function oracleInline(target, source) {
    const text = String(source || '');
    const pattern = /\*\*([^*\n]+)\*\*|__([^_\n]+)__|`([^`\n]+)`|\*([^*\n]+)\*/g;
    let match, last = 0;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > last) target.appendChild(document.createTextNode(text.slice(last, match.index)));
      const tag = (match[1] || match[2]) ? 'strong' : match[3] ? 'code' : 'em';
      const el = document.createElement(tag);
      el.textContent = match[1] || match[2] || match[3] || match[4];
      target.appendChild(el);
      last = pattern.lastIndex;
    }
    if (last < text.length) target.appendChild(document.createTextNode(text.slice(last)));
  }
  function oracleRenderReply(target, rawText) {
    const lines = String(rawText ?? '').replace(/\r\n?/g, '\n').split('\n');
    const result = document.createDocumentFragment();
    let list = null, paragraph = null, code = null;
    for (const line of lines) {
      const trimmed = line.trim();
      if (/^```/.test(trimmed)) {
        if (code) { code = null; } else {
          const pre = document.createElement('pre');
          code = document.createElement('code'); pre.appendChild(code); result.appendChild(pre);
          list = null; paragraph = null;
        }
        continue;
      }
      if (code) { code.textContent += line + '\n'; continue; }
      if (!trimmed) { list = null; paragraph = null; continue; }
      const heading = /^#{1,6}\s+(.+)$/.exec(trimmed);
      if (heading) {
        const h = document.createElement(trimmed.startsWith('####') ? 'h4' : 'h3');
        oracleInline(h, heading[1]); result.appendChild(h);
        list = null; paragraph = null; continue;
      }
      const item = /^[-*+]\s+(.+)$/.exec(trimmed) || /^(\d+)\.\s+(.+)$/.exec(trimmed);
      if (item) {
        const numbered = /^\d+\.\s/.test(trimmed);
        const tag = numbered ? 'ol' : 'ul';
        if (!list || list.tagName.toLowerCase() !== tag) {
          list = document.createElement(tag); result.appendChild(list);
        }
        const li = document.createElement('li');
        oracleInline(li, numbered ? item[2] : item[1]); list.appendChild(li);
        paragraph = null; continue;
      }
      const quote = /^>\s?(.+)$/.exec(trimmed);
      if (quote) {
        const b = document.createElement('blockquote'); oracleInline(b, quote[1]); result.appendChild(b);
        list = null; paragraph = null; continue;
      }
      list = null;
      if (!paragraph) {
        paragraph = document.createElement('p'); result.appendChild(paragraph);
      } else {
        paragraph.appendChild(document.createTextNode(' '));
      }
      oracleInline(paragraph, trimmed);
    }
    target.style.whiteSpace = 'normal';
    target.classList.add('palma-oracle-rich-text');
    target.replaceChildren(result);
  }

  function revealReply(bubbleElement, fullReply) {
    const text = String(fullReply ?? '');
    bubbleElement.classList.remove('palma-ai-typing');
    bubbleElement.classList.add('palma-ai-revealing');
    const prefersReducedMotion = !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (prefersReducedMotion || document.hidden || text.length < 2) {
      oracleRenderReply(bubbleElement, text);
      bubbleElement.classList.remove('palma-ai-revealing');
      return Promise.resolve();
    }
    // Keep even long answers readable without making the viva demo too slow.
    const duration = Math.min(4800, Math.max(850, text.length * 8));
    const started = performance.now();
    bubbleElement.replaceChildren();
    return new Promise(resolve => {
      let previous = -1;
      let lastPaint = 0;
      const frame = now => {
        // If the user clears chat mid-animation, do not recreate old text.
        if (!bubbleElement.isConnected) {
          bubbleElement.classList.remove('palma-ai-revealing');
          resolve();
          return;
        }
        const ratio = Math.min(1, Math.max(0, (now - started) / duration));
        const count = Math.min(text.length, Math.floor(text.length * ratio));
        if (count !== previous && (now - lastPaint >= 75 || ratio >= 1)) {
          lastPaint = now;
          oracleRenderReply(bubbleElement, text.slice(0, count));
          previous = count;
          messages.scrollTop = messages.scrollHeight;
        }
        if (ratio < 1 && !document.hidden) {
          requestAnimationFrame(frame);
        } else {
          oracleRenderReply(bubbleElement, text);
          bubbleElement.classList.remove('palma-ai-revealing');
          messages.scrollTop = messages.scrollHeight;
          resolve();
        }
      };
      requestAnimationFrame(frame);
    });
  }
  window.PalmaTyping = { revealReply };

  function notice(text, isError = false) {
    feedback.textContent = text;
    feedback.style.color = isError ? '#f3a09b' : '#8ce0b8';
  }
  function revoke(side) {
    if (previews[side]) URL.revokeObjectURL(previews[side]);
    previews[side] = null;
  }
  function clearServerSession() {
    const old = sessionId;
    sessionId = null;
    if (old) fetch('/api/oracle/photo-chat/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PALMA-Photo-Chat': '1' },
      body: JSON.stringify({ session_id: old }),
    }).catch(() => {});
  }
  function removePhotos() {
    for (const side of ['left', 'right']) {
      revoke(side);
      photos[side] = null;
      const el = $('palma-oracle-' + side);
      el.value = '';
      $('palma-oracle-' + side + '-preview').hidden = true;
      $('palma-oracle-' + side + '-filename').textContent = side.toUpperCase() + ' · No photo';
    }
    consent.checked = false;
  }
  function reset() {
    clearServerSession();
    removePhotos();
    notice('Attach both palms here, add your question and send.');
    input.placeholder = defaultInputPlaceholder;
    mode.textContent = 'GEMINI VISUAL CHAT · ADD TWO PHOTOS';
  }
  function choose(side, file) {
    if (busy || !file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 8 * 1024 * 1024 || file.size === 0) {
      notice('Choose a JPG/PNG photo smaller than 8 MB.', true);
      return;
    }
    if (sessionId) clearServerSession();
    revoke(side);
    photos[side] = file;
    previews[side] = URL.createObjectURL(file);
    const image = $('palma-oracle-' + side + '-preview');
    image.src = previews[side];
    image.hidden = false;
    $('palma-oracle-' + side + '-filename').textContent = side.toUpperCase() + ' · ' + file.name;
    consent.checked = false;
    notice('Select both left and right photos, then consent and ask your question.');
  }
  for (const side of ['left', 'right']) {
    const upload = $('palma-oracle-' + side);
    upload.addEventListener('change', () => choose(side, upload.files[0]));
    $('palma-oracle-remove-' + side).addEventListener('click', () => {
      if (busy) return;
      if (sessionId) clearServerSession();
      revoke(side);
      photos[side] = null;
      upload.value = '';
      $('palma-oracle-' + side + '-preview').hidden = true;
      $('palma-oracle-' + side + '-filename').textContent = side.toUpperCase() + ' · No photo';
      consent.checked = false;
      notice('Photo removed. Both left and right photos are required.');
    });
  }
  $('palma-oracle-photo-reset').addEventListener('click', () => {
    if (busy) return;
    reset();
    bubble('assistant', 'Palm photo attachments and their AI chat context were cleared.');
  });

  // Capture before studio.js's original handler. Only take over when an image
  // is attached or a previous photo-chat session is active.
  form.addEventListener('submit', async event => {
    if (!sessionId && !photos.left && !photos.right) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (busy) return;
    const question = input.value.trim();
    if (!question) { notice('Type your palmistry question first.', true); return; }
    if (question.length > 1200) { notice('Keep questions under 1200 characters.', true); return; }
    if (!sessionId && (!photos.left || !photos.right)) {
      notice('Please attach BOTH left and right palm photos.', true);
      return;
    }
    if (!sessionId && !consent.checked) {
      notice('Please tick consent before the photos are sent to Google Gemini.', true);
      return;
    }
    busy = true;
    send.disabled = true;
    panel.querySelectorAll('input,button').forEach(el => { el.disabled = true; });
    bubble('user', question + (!sessionId ? '\n[LEFT + RIGHT palm photos attached]' : ''));
    input.value = '';
    const pending = bubble('assistant', sessionId ? 'Oracle is typing' : 'Oracle is examining both palms');
    pending.classList.add('palma-ai-typing');
    const wasSession = Boolean(sessionId);
    try {
      let response;
      if (!wasSession) {
        const body = new FormData();
        body.append('left', photos.left, photos.left.name);
        body.append('right', photos.right, photos.right.name);
        body.append('message', question);
        body.append('consent', 'yes');
        response = await fetch('/api/oracle/photo-chat', {
          method: 'POST', headers: { 'X-PALMA-Photo-Chat': '1' }, body,
          signal: AbortSignal.timeout(115000),
        });
      } else {
        response = await fetch('/api/oracle/photo-chat/followup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PALMA-Photo-Chat': '1' },
          body: JSON.stringify({ session_id: sessionId, message: question }),
          signal: AbortSignal.timeout(115000),
        });
      }
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 404 && wasSession) sessionId = null;
        throw new Error(result.error || 'The server could not complete the Gemini photo chat.');
      }
      if (!result.answer) throw new Error('Gemini did not return a response.');
      await revealReply(pending, result.answer);
      if (result.session_id) sessionId = result.session_id;
      mode.textContent = 'GEMINI AI · REAL TWO-PALM PHOTO CHAT';
      notice('Both palm photos analyzed. Ask a follow-up in the same chat, or Clear photos to start over.');
      input.placeholder = 'Ask Gemini a follow-up about your palms...';
    } catch (error) {
      const message = error?.name === 'TimeoutError' ? 'Gemini timed out. Check internet and try again.' : String(error?.message || error);
      pending.classList.remove('palma-ai-typing', 'palma-ai-revealing');
      pending.textContent = 'Photo chat could not complete: ' + message + '\nNo AI palm reading was generated.';
      notice(message, true);
      if (!wasSession) input.value = question;
    } finally {
      busy = false;
      send.disabled = false;
      panel.querySelectorAll('input,button').forEach(el => { el.disabled = false; });
      messages.scrollTop = messages.scrollHeight;
    }
  }, true);

  // Existing suggested-question buttons are wired by studio.js. When photos
  // are attached, send suggestions through the SAME Gemini photo chat instead.
  document.addEventListener('click', event => {
    if (!sessionId && !photos.left && !photos.right) return;
    const suggestion = event.target.closest?.('[data-question]');
    if (!suggestion) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    input.value = suggestion.dataset.question || '';
    if (input.value) form.requestSubmit();
  }, true);

  // Reset only the companion photo-chat context; the original studio.js also
  // clears its standard text-chat history in the same click.
  $('clear-chat')?.addEventListener('click', () => reset());
  $('clear-session')?.addEventListener('click', () => reset());
  window.addEventListener('pagehide', () => {
    for (const side of ['left', 'right']) revoke(side);
  });
  mode.textContent = 'GEMINI PHOTO CHAT · UPLOAD LEFT + RIGHT HERE';
  notice('Attach your LEFT and RIGHT palm here; no Palm Studio step is required.');
})();
