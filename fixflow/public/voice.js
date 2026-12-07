const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MAX_CAPTIONS = 30_000;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(label, style = 'btn') {
  const node = element('button', style, label);
  node.type = 'button';
  return node;
}

async function post(action, body, signal = AbortSignal.timeout(75_000)) {
  const response = await fetch(`/api/voice/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'FixFlow could not finish the call.');
  return result;
}

function gatherIce(peer, signal) {
  if (peer.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      peer.removeEventListener('icegatheringstatechange', onChange);
      signal.removeEventListener('abort', onAbort);
      clearTimeout(timer);
    };
    const onChange = () => {
      if (peer.iceGatheringState !== 'complete') return;
      cleanup();
      resolve();
    };
    const onAbort = () => { cleanup(); reject(signal.reason); };
    const timer = setTimeout(() => { cleanup(); reject(new Error('WebRTC could not gather network candidates.')); }, 8_000);
    peer.addEventListener('icegatheringstatechange', onChange);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    else onChange();
  });
}

function transcriptText(fragments) {
  const sorted = [...fragments].sort((a, b) => a.start_ms - b.start_ms);
  let text = '';
  let end = 0;
  for (const fragment of sorted) {
    if (text && fragment.start_ms - end > 900) text += '\n';
    text += fragment.delta;
    end = fragment.end_ms;
  }
  return text.trim();
}

function speakLocally(text, lang) {
  const synth = window.speechSynthesis;
  const voices = synth?.getVoices().filter((item) => item.localService) || [];
  const voice = voices.find((item) => item.lang.startsWith(lang)) || voices.find((item) => item.default) || voices[0];
  if (!text || !voice) return Promise.resolve(false);
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = 0.95;
    const timer = setTimeout(() => { synth.cancel(); done(false); }, Math.max(5_000, text.split(/\s+/).length * 650));
    const done = (ok) => { clearTimeout(timer); resolve(ok); };
    utterance.onend = () => done(true);
    utterance.onerror = () => done(false);
    try { synth.speak(utterance); } catch { done(false); }
  });
}

function failureNotice(saved, spanish, hasRequest) {
  if (spanish) {
    const next = hasRequest ? 'No pude registrar los últimos detalles. Añádalos en la aplicación o llame a la oficina.'
      : 'No pude registrar la solicitud. Use la aplicación de residentes o llame a la oficina.';
    return `Si alguien está en peligro, llame al 911. ${next}${saved ? ' Guardé la transcripción para que la revise el administrador.' : ''}`;
  }
  const next = hasRequest ? "I couldn't log the latest details. Add them in the tenant app or call the office."
    : "I couldn't log this. Please use the tenant app or call the office.";
  return `If anyone is in danger, call 911. ${next}${saved ? ' I saved the transcript for the manager to review.' : ''}`;
}

function openVoice(launch, onRequest) {
  const dialog = element('dialog', 'voice-dialog');
  const title = element('h2', 'book-h', 'Talk to maintenance');
  title.id = 'voice-title';
  dialog.setAttribute('aria-labelledby', title.id);
  const note = element('p', 'voice-emergency', 'Smell gas, see fire or smoke, or hear a carbon monoxide alarm? Leave now and call 911 from outside.');
  const status = element('p', 'voice-status', 'Checking voice setup…');
  status.setAttribute('role', 'status');
  const safety = element('p', 'voice-emergency');
  safety.hidden = true;
  const transcript = element('div', 'voice-transcript');
  transcript.tabIndex = 0;
  transcript.setAttribute('role', 'region');
  transcript.setAttribute('aria-label', 'Live transcript');
  const you = element('p', 'voice-caption');
  const assistant = element('p', 'voice-caption');
  transcript.append(element('h3', 'small', 'You'), you, element('h3', 'small', 'Assistant'), assistant);
  const audio = element('audio', 'voice-audio');
  audio.autoplay = true;
  audio.hidden = true;
  const mute = button('Mute microphone');
  const end = button('End call', 'btn btn-dark');
  mute.disabled = true;
  mute.setAttribute('aria-pressed', 'false');
  const requestLink = element('a', 'btn btn-dark');
  requestLink.hidden = true;
  const controls = element('div', 'voice-controls');
  controls.append(mute, end, requestLink);
  dialog.append(title, note, status, safety, transcript, audio, controls);
  document.body.append(dialog);
  dialog.showModal();
  end.focus();
  window.speechSynthesis?.getVoices();

  const input = [];
  const output = [];
  const submitted = new Set();
  const seenEvents = new Set();
  const processedCalls = new Set();
  const responses = new Map();
  const startup = new AbortController();
  let stream, peer, channel, sessionId, requestId, closeAck, startTimer, disconnectTimer;
  let ready = false;
  let closing = false;
  let closed = false;
  let muted = false;
  let localPlayback = false;
  let terminalFailure = false;
  let toolConnectionFailed = false;
  let transcriptSaved = false;
  let language = 'en';
  let work = Promise.resolve();

  function applyMic() {
    for (const track of stream?.getAudioTracks() || []) track.enabled = !muted && !localPlayback && !closing;
  }

  function send(event) {
    if (channel?.readyState === 'open') channel.send(JSON.stringify(event));
  }

  function reportSnapshot(fragments = input.filter((part) => !submitted.has(part))) {
    return {
      caller: transcriptText(input).slice(0, MAX_CAPTIONS),
      assistant: transcriptText(output).slice(0, MAX_CAPTIONS),
      unsubmitted: transcriptText(fragments),
    };
  }

  function showRequest(id, unit) {
    if (!/^R-\d+$/.test(id)) return;
    requestId = id;
    requestLink.href = `#/tenant/r/${encodeURIComponent(id)}`;
    requestLink.textContent = `Open request ${id}`;
    requestLink.hidden = false;
    if (unit) onRequest(unit);
  }

  async function readSafety(text) {
    safety.textContent = text;
    safety.hidden = false;
    localPlayback = true;
    audio.muted = true;
    applyMic();
    try { return await speakLocally(text, 'en'); }
    finally {
      localPlayback = false;
      audio.muted = closing;
      applyMic();
    }
  }

  async function runTool(item) {
    if (closing) return { error: 'call_ending' };
    let args;
    try { args = JSON.parse(item.arguments); } catch { return { error: 'invalid_arguments' }; }
    const writesReport = item.name === 'submit_complaint' || item.name === 'send_followup_answers';
    if (writesReport) {
      language = args?.language === 'es' ? 'es' : 'en';
      status.textContent = 'Logging with FixFlow…';
      // Live captions and delegated events are independent. Let the last words reach the data channel.
      await wait(450);
    }
    const fragments = input.filter((part) => !submitted.has(part));
    let result;
    try {
      result = await post('tool', {
        session_id: sessionId, call_id: item.call_id, name: item.name,
        arguments: args, transcript: reportSnapshot(fragments),
      });
    } catch {
      toolConnectionFailed = true;
      result = { error: 'fixflow_unavailable', terminal: true };
    }
    if (result.terminal) {
      terminalFailure = true;
      transcriptSaved = Boolean(result.transcript_saved);
      return result;
    }
    if (!result.request_id) {
      if (writesReport && !closing) status.textContent = 'Connected';
      return result;
    }
    showRequest(result.request_id, result.unit);
    if (!result.already_saved) for (const part of fragments) submitted.add(part);
    const { unit, safety_text: fixed, language: callerLanguage, ...forModel } = result;
    language = callerLanguage;
    if (fixed && !result.already_saved && !closing) {
      status.textContent = 'Reading safety instructions…';
      const spoken = await readSafety(fixed);
      forModel.safety_spoken = spoken;
      if (!spoken && !closing) send({
        type: 'session.instructions.append', delegation_id: null,
        content: `Read the following FixFlow safety directions verbatim now, then resume the caller's language: ${fixed}`,
      });
    }
    if (!closing) status.textContent = result.status === 'needs_info' ? 'FixFlow has a follow-up question' : 'Request logged';
    return forModel;
  }

  function acceptResponse(envelope) {
    const { delegation_id: delegation, event } = envelope;
    if (!event) return;
    if (event.type === 'response.created') {
      responses.set(delegation, { id: event.response?.id, items: [] });
      return;
    }
    if (event.type === 'response.output_item.done' && event.item?.type === 'function_call') {
      if (processedCalls.has(event.item.call_id)) return;
      processedCalls.add(event.item.call_id);
      if (!responses.has(delegation)) responses.set(delegation, { items: [] });
      responses.get(delegation).items.push(event.item);
      return;
    }
    if (event.type === 'response.completed') {
      const batch = responses.get(delegation);
      if (batch?.id && batch.id !== event.response?.id) return;
      responses.delete(delegation);
      if (!batch?.items.length || closing) return;
      work = work.then(async () => {
        for (const item of batch.items) {
          const result = await runTool(item);
          send({ type: 'response.item.create', item: {
            type: 'function_call_output', call_id: item.call_id, output: JSON.stringify(result),
          } });
        }
        send({ type: 'response.create' });
        if (terminalFailure) void finish();
      }).catch(() => { toolConnectionFailed = true; void finish('The voice connection was interrupted.'); });
    }
    if (event.type === 'response.failed' || event.type === 'response.incomplete') {
      responses.delete(delegation);
      toolConnectionFailed = true;
      void finish('The voice assistant could not finish logging.');
    }
  }

  function onEvent({ data }) {
    let event;
    try { event = JSON.parse(data); } catch { return; }
    if (event.event_id && seenEvents.has(event.event_id)) return;
    if (event.event_id) seenEvents.add(event.event_id);
    switch (event.type) {
      case 'session.started':
        if (closing) return;
        clearTimeout(startTimer);
        ready = true;
        mute.disabled = false;
        status.textContent = 'Connected';
        break;
      case 'session.input_transcript.delta':
      case 'session.output_transcript.delta': {
        if (typeof event.delta !== 'string') return;
        const isCaller = event.type === 'session.input_transcript.delta';
        const parts = isCaller ? input : output;
        parts.push(event);
        (isCaller ? you : assistant).textContent = transcriptText(parts).slice(-MAX_CAPTIONS);
        transcript.scrollTop = transcript.scrollHeight;
        break;
      }
      case 'response.event': acceptResponse(event); break;
      case 'session.closed':
        ready = false;
        closeAck?.();
        if (!closing) void finish('The voice session ended.');
        break;
      case 'error':
        if (['responses_validation_failed', 'function_call_outputs_required', 'tool_outputs_required', 'server_error'].includes(event.error?.code)) {
          toolConnectionFailed = true;
          void finish('GPT-Live could not complete the voice request.');
        }
        break;
    }
  }

  function dispose() {
    clearTimeout(startTimer);
    clearTimeout(disconnectTimer);
    startup.abort();
    for (const track of stream?.getTracks() || []) track.stop();
    channel?.close();
    peer?.close();
    audio.srcObject = null;
  }

  async function finish(message) {
    if (closing) return;
    closing = true;
    status.textContent = 'Ending the call…';
    mute.disabled = true;
    end.disabled = true;
    applyMic();
    audio.muted = true;
    startup.abort();
    await work;

    if (ready && channel?.readyState === 'open') {
      const acknowledgement = new Promise((resolve) => { closeAck = resolve; });
      send({ type: 'session.close' });
      await Promise.race([acknowledgement, wait(5_000)]);
    }
    dispose();
    if (sessionId) {
      try {
        const result = await post('end', closeBody(), AbortSignal.timeout(7_000));
        if (result.request_id) showRequest(result.request_id, result.unit);
        transcriptSaved ||= result.transcript_saved;
      } catch { /* Preserve the link and any earlier confirmation when the connection is gone. */ }
    }

    const spanish = language === 'es';
    const number = requestId?.replace(/^R-/, '').split('').join(' ');
    const saved = requestId ? (spanish ? `Su número de solicitud es erre ${number}.` : `Your request number is R ${number}.`) : '';
    const hadSession = Boolean(sessionId || requestId);
    const fallback = hadSession && (!requestId || terminalFailure || toolConnectionFailed);
    const announcement = [fallback ? failureNotice(transcriptSaved, spanish, Boolean(requestId)) : '', saved].filter(Boolean).join(' ');
    const latestNotice = fallback ? announcement : (spanish ? 'Llamada finalizada.' : 'Call ended.');
    status.textContent = !hadSession && message ? message : [message, latestNotice].filter(Boolean).join(' ');
    mute.hidden = true;
    end.textContent = 'Close';
    end.disabled = false;
    closed = true;
    if (dialog.open) void speakLocally(announcement, language);
  }

  function closeBody() {
    return { session_id: sessionId, transcript: reportSnapshot(), tool_connection_failed: toolConnectionFailed };
  }

  function abandon() {
    closing = true;
    dispose();
    if (sessionId && !closed) navigator.sendBeacon?.('/api/voice/end', new Blob([JSON.stringify(closeBody())], { type: 'application/json' }));
    dialog.close();
  }

  mute.addEventListener('click', () => {
    muted = !muted;
    mute.textContent = muted ? 'Unmute microphone' : 'Mute microphone';
    mute.setAttribute('aria-pressed', String(muted));
    applyMic();
  });
  end.addEventListener('click', () => closed ? dialog.close() : void finish());
  dialog.addEventListener('cancel', (event) => {
    if (closed) return;
    event.preventDefault();
    void finish();
  });
  dialog.addEventListener('close', () => {
    window.removeEventListener('hashchange', abandon);
    window.removeEventListener('pagehide', abandon);
    window.speechSynthesis?.cancel();
    dialog.remove();
    if (launch.isConnected) launch.focus();
  });
  window.addEventListener('hashchange', abandon);
  window.addEventListener('pagehide', abandon);

  void connect();
  async function connect() {
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
        throw new Error('Voice needs a microphone and WebRTC in Chrome or Edge on localhost.');
      }
      const setup = await fetch('/api/voice/status', { signal: startup.signal });
      if (!setup.ok) throw new Error('Could not check voice setup. Restart FixFlow and reload the page.');
      const { configured, error } = await setup.json();
      if (!configured) throw new Error(error || 'Voice setup is incomplete.');
      if (closing) return;
      status.textContent = 'Starting microphone…';
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true }, video: false });
      if (closing) { dispose(); return; }
      status.textContent = 'Connecting to maintenance…';
      peer = new RTCPeerConnection();
      for (const track of stream.getAudioTracks()) peer.addTrack(track, stream);
      peer.addEventListener('track', (event) => {
        if (closing) return;
        audio.srcObject = event.streams[0] || new MediaStream([event.track]);
        audio.play().catch(() => { audio.hidden = false; audio.controls = true; });
      });
      peer.addEventListener('connectionstatechange', () => {
        clearTimeout(disconnectTimer);
        if (closing) return;
        if (peer.connectionState === 'failed') void finish('The WebRTC connection failed.');
        if (peer.connectionState === 'disconnected') {
          disconnectTimer = setTimeout(() => void finish('The voice connection was interrupted.'), 6_000);
        }
      });
      channel = peer.createDataChannel('oai-events');
      channel.addEventListener('message', onEvent);
      channel.addEventListener('close', () => { closeAck?.(); if (!closing) void finish('The voice connection closed.'); });
      await peer.setLocalDescription(await peer.createOffer());
      await gatherIce(peer, startup.signal);
      startTimer = setTimeout(() => void finish('GPT-Live did not connect in time.'), 30_000);
      const result = await post('session', { sdp: peer.localDescription.sdp }, startup.signal);
      sessionId = result.session_id;
      if (closing) { void post('end', closeBody()).catch(() => {}); return; }
      await peer.setRemoteDescription({ type: 'answer', sdp: result.sdp });
    } catch (error) {
      if (closing) return;
      const message = error.name === 'NotAllowedError' ? 'Allow microphone access to start a voice call.' : error.message;
      void finish(message);
    }
  }
}

globalThis.FixFlowVoice = {
  button(onRequest) {
    const launch = button('Talk to us', 'btn voice-launch');
    launch.addEventListener('click', () => openVoice(launch, onRequest));
    return launch;
  },
};
