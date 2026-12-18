// Voice module coordinator powered by a single unified state machine (idle -> listening -> thinking -> speaking -> error).
import { getSettings, subscribeSettings, updateSettings } from './settings.js';
import { authHeaders, showToast } from './ui.js';
import { classifyMicError, detectVoiceCapabilities, MIC_PERMISSION_REASON } from './voice/permissions.js';
import { createVoiceStateMachine, VOICE_STATES } from './voice/stateMachine.js';

const VOICE_PACKS = {
  warm_purr: { pitch: 1.08, rate: 0.98 },
  crisp_tutor: { pitch: 1.0, rate: 1.05 },
  playful_kit: { pitch: 1.25, rate: 1.08 },
  deep_mentor: { pitch: 0.85, rate: 0.92 },
};

export function initVoice({ msgInput, onInputChange, onMicEnergy }) {
  const onMicEnergyCb = onMicEnergy || (() => {});
  const micBtn = document.getElementById('mic-btn');
  const ttsBtn = document.getElementById('tts-btn');
  const ttsBadge = document.getElementById('tts-badge');
  const micStatus = document.getElementById('mic-status');
  const statePill = document.getElementById('voice-state-pill');
  const stateIcon = document.getElementById('voice-state-icon');
  const stateLabel = document.getElementById('voice-state-label');

  const capabilities = detectVoiceCapabilities(window);
  const machine = createVoiceStateMachine(VOICE_STATES.IDLE);

  let micStream = null;
  let audioCtx = null;
  let analyser = null;
  let recognition = null;
  let mediaRecorder = null;
  let audioChunks = [];
  let recorderMime = 'audio/webm';
  let fallbackMode = false;
  let recGotSpeechText = false;
  let preferGeminiFallback = false;
  let maxFallbackTimer = null;
  let availableVoices = [];
  let activeInput = msgInput;
  let activeInputChange = onInputChange;

  const refreshVoices = () => {
    if (!capabilities.speechSynthesis) return;
    availableVoices = window.speechSynthesis.getVoices() || [];
  };
  if (capabilities.speechSynthesis) {
    refreshVoices();
    window.speechSynthesis.onvoiceschanged = refreshVoices;
  }

  /** Sync every voice indicator and button strictly from the single state machine + settings. */
  function renderState(snapshot = machine.getSnapshot()) {
    const s = getSettings();
    const state = snapshot.state;

    if (statePill && stateIcon && stateLabel) {
      statePill.className = `voice-state-pill voice-${state}`;
      stateIcon.textContent = snapshot.icon;
      stateLabel.textContent = snapshot.label;
      statePill.setAttribute('aria-label', `${snapshot.label} ${snapshot.detail || snapshot.ariaText}`);
    }

    const isListening = state === VOICE_STATES.LISTENING;
    micBtn.classList.toggle('recording', isListening);
    micBtn.setAttribute('aria-pressed', String(isListening));
    micBtn.disabled = !s.enableMic;

    if (!s.enableMic) {
      micBtn.title = 'Microphone disabled in Settings -> Voice';
    } else if (!capabilities.canListen) {
      micBtn.title = capabilities.warnings[0] || 'Speech input unavailable in this browser';
    } else {
      micBtn.title = isListening ? 'Listening... click to stop microphone' : 'Click to talk with microphone';
    }

    const ttsOn = Boolean(s.readAloud) && capabilities.canSpeak;
    ttsBtn.classList.toggle('active', ttsOn || state === VOICE_STATES.SPEAKING);
    ttsBtn.setAttribute('aria-pressed', String(ttsOn));
    ttsBtn.disabled = !capabilities.canSpeak;
    ttsBtn.title = !capabilities.canSpeak
      ? 'Read-aloud unsupported in this browser'
      : ttsOn ? 'Read replies aloud: ON (click to mute)' : 'Read replies aloud: OFF (click to enable)';
    if (ttsBadge) ttsBadge.textContent = state === VOICE_STATES.SPEAKING ? 'SPEAK' : ttsOn ? 'ON' : 'OFF';

    if (snapshot.detail) {
      micStatus.textContent = snapshot.detail;
    } else if (state === VOICE_STATES.IDLE) {
      micStatus.textContent = capabilities.warnings.length && !capabilities.canListen
        ? capabilities.warnings[0]
        : '';
    }
  }

  machine.subscribe(renderState);
  subscribeSettings(() => renderState());

  function pickRecorderMime() {
    if (typeof window.MediaRecorder !== 'function' || !window.MediaRecorder.isTypeSupported) return 'audio/webm';
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    return candidates.find((c) => window.MediaRecorder.isTypeSupported(c)) || '';
  }

  function releaseHardware() {
    onMicEnergyCb(0);
    if (maxFallbackTimer) {
      clearTimeout(maxFallbackTimer);
      maxFallbackTimer = null;
    }
    if (mediaRecorder) {
      const mr = mediaRecorder;
      mediaRecorder = null;
      mr.ondataavailable = null;
      mr.onstop = null;
      try {
        if (mr.state !== 'inactive') mr.stop();
      } catch {}
    }
    audioChunks = [];
    if (recognition) {
      const r = recognition;
      recognition = null;
      r.onresult = null;
      r.onerror = null;
      r.onend = null;
      try { r.stop(); } catch {}
    }
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
      analyser = null;
    }
  }

  function monitorEnergy() {
    if (machine.getState() !== VOICE_STATES.LISTENING || !analyser) {
      onMicEnergyCb(0);
      return;
    }
    const buf = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(buf);
    const avg = buf.reduce((a, b) => a + b, 0) / buf.length;
    onMicEnergyCb(Math.min(1, avg / 90));
    requestAnimationFrame(monitorEnergy);
  }

  function stopMic(nextState = VOICE_STATES.IDLE, detail = '') {
    releaseHardware();
    machine.transition(nextState, detail);
  }

  function cancelSpeech() {
    if (capabilities.speechSynthesis) window.speechSynthesis.cancel();
    if (machine.getState() === VOICE_STATES.SPEAKING) {
      machine.transition(VOICE_STATES.IDLE, '');
    }
  }

  async function transcribeWithGemini(blob, language) {
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read recorded audio.'));
      reader.readAsDataURL(blob);
    });
    const res = await fetch('/voice/transcribe', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        audioBase64: base64,
        mimeType: recorderMime || blob.type || 'audio/webm',
        language: language || 'English',
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Voice transcription failed.');
    return (data.text || '').trim();
  }

  async function finishFallbackCaptureAndTranscribe() {
    const mr = mediaRecorder;
    const targetInp = activeInput || msgInput;
    const prefix = targetInp.value.trim();
    const s = getSettings();
    if (!mr || mr.state === 'inactive') {
      stopMic(VOICE_STATES.IDLE, '');
      return;
    }
    const audioBlob = await new Promise((resolve) => {
      mr.onstop = () => resolve(new Blob(audioChunks, { type: recorderMime || 'audio/webm' }));
      try {
        mr.stop();
      } catch {
        resolve(new Blob(audioChunks, { type: recorderMime || 'audio/webm' }));
      }
    });
    // Release mic immediately and discard in-memory chunks before uploading.
    releaseHardware();
    if (!audioBlob || audioBlob.size < 400) {
      machine.transition(VOICE_STATES.IDLE, '');
      showToast('No speech heard — click Mic and speak before stopping.', 'info', 2500);
      return;
    }
    machine.transition(VOICE_STATES.THINKING, 'Transcribing voice with Gemini...');
    try {
      const transcript = await transcribeWithGemini(audioBlob, s.language);
      if (transcript) {
        targetInp.value = prefix ? `${prefix} ${transcript}` : transcript;
        activeInputChange?.();
        targetInp.focus();
        showToast('Voice transcribed!', 'success', 2000);
      } else {
        showToast('No clear speech detected in clip.', 'info', 2500);
      }
      machine.transition(VOICE_STATES.IDLE, '');
    } catch (err) {
      machine.transition(VOICE_STATES.ERROR, err.message);
      showToast(err.message, 'error', 4500);
    }
  }

  async function toggleMic() {
    const s = getSettings();
    if (!s.enableMic) {
      showToast('Microphone is disabled in Settings -> Voice.', 'info');
      return;
    }

    if (machine.getState() === VOICE_STATES.LISTENING) {
      const shouldTranscribe = (fallbackMode || !recGotSpeechText) && mediaRecorder && mediaRecorder.state !== 'inactive';
      if (recognition) {
        const r = recognition;
        recognition = null;
        r.onend = null;
        r.onerror = null;
        try { r.stop(); } catch {}
      }
      if (shouldTranscribe) {
        await finishFallbackCaptureAndTranscribe();
      } else {
        stopMic(VOICE_STATES.IDLE, '');
      }
      return;
    }

    // Stop speech output first if assistant was speaking (clean turn-taking).
    if (machine.getState() === VOICE_STATES.SPEAKING) {
      cancelSpeech();
    }

    if (!capabilities.isSecureContext) {
      const info = classifyMicError('insecure-context');
      const full = `${info.message} ${info.chromeEdgeFix}`;
      machine.transition(VOICE_STATES.ERROR, full);
      showToast(full, 'error', 5000);
      return;
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec && !capabilities.canRecordFallback) {
      const msg = 'Speech-to-text is not supported in this browser (please use Chrome or Edge, or type normally).';
      machine.transition(VOICE_STATES.ERROR, msg);
      showToast(msg, 'error', 4500);
      return;
    }

    // Explain why microphone permission is requested only when the user clicks Mic.
    machine.transition(VOICE_STATES.LISTENING, `Requesting mic permission — ${MIC_PERMISSION_REASON}`);
    fallbackMode = !SpeechRec || preferGeminiFallback;
    recGotSpeechText = false;
    audioChunks = [];

    try {
      if (capabilities.getUserMedia) {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          audioCtx = new AudioCtx();
          const src = audioCtx.createMediaStreamSource(micStream);
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
        }

        if (typeof window.MediaRecorder === 'function') {
          const mime = pickRecorderMime();
          recorderMime = mime || 'audio/webm';
          mediaRecorder = mime ? new window.MediaRecorder(micStream, { mimeType: mime }) : new window.MediaRecorder(micStream);
          mediaRecorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) audioChunks.push(e.data);
          };
          mediaRecorder.start(250);
          maxFallbackTimer = setTimeout(() => {
            if (machine.getState() === VOICE_STATES.LISTENING && (fallbackMode || !recGotSpeechText)) {
              void finishFallbackCaptureAndTranscribe();
            }
          }, 45000);
        }
      }

      if (!fallbackMode && SpeechRec) {
        recognition = new SpeechRec();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = s.language?.toLowerCase().includes('hindi') ? 'hi-IN' : 'en-US';
        const targetInp = activeInput || msgInput;
        const prefix = targetInp.value.trim();

        recognition.onresult = (event) => {
          let spoken = '';
          for (let i = 0; i < event.results.length; i++) {
            spoken += event.results[i][0].transcript;
          }
          if (spoken.trim()) recGotSpeechText = true;
          targetInp.value = prefix ? `${prefix} ${spoken.trim()}` : spoken.trim();
          activeInputChange?.();
        };

        recognition.onerror = (ev) => {
          const info = classifyMicError(ev);
          if (info.code === 'aborted') {
            if (!fallbackMode) stopMic(VOICE_STATES.IDLE, '');
            return;
          }
          // Browser speech backend unreachable (common in embedded browsers/Electron): keep recording via Gemini fallback!
          if ((info.code === 'network' || ev?.error === 'service-not-allowed') && mediaRecorder && mediaRecorder.state !== 'inactive') {
            preferGeminiFallback = true;
            fallbackMode = true;
            recognition = null;
            machine.transition(
              VOICE_STATES.LISTENING,
              'Listening via Gemini Voice (browser speech service unavailable)... speak now, then click mic to transcribe.'
            );
            showToast('Switched to Gemini Voice mic — speak now and click Mic when done.', 'info', 3500);
            return;
          }
          const combined = info.chromeEdgeFix ? `${info.title}: ${info.message} ${info.chromeEdgeFix}` : info.message;
          stopMic(VOICE_STATES.ERROR, combined);
          showToast(`${info.title}: ${info.message}`, 'error', 4500);
        };

        recognition.onend = () => {
          if (!fallbackMode && machine.getState() === VOICE_STATES.LISTENING) {
            stopMic(VOICE_STATES.IDLE, '');
          }
        };

        recognition.start();
        machine.transition(VOICE_STATES.LISTENING, 'Listening... speak now, click mic again to stop.');
      } else {
        machine.transition(VOICE_STATES.LISTENING, 'Listening (Gemini Voice)... speak now, then click mic again to transcribe.');
      }
      monitorEnergy();
    } catch (err) {
      const info = classifyMicError(err);
      const combined = info.chromeEdgeFix ? `${info.title}: ${info.message} ${info.chromeEdgeFix}` : info.message;
      stopMic(VOICE_STATES.ERROR, combined);
      showToast(`${info.title}: ${info.message}`, 'error', 5000);
    }
  }

  function speakText(text, force = false) {
    const s = getSettings();
    if ((!s.readAloud && !force) || !capabilities.canSpeak || !text) return;
    const clean = text.replace(/```[\s\S]*?```/g, ' code snippet. ').replace(/[#*`🐱🐾]/g, '').trim();
    if (!clean) return;
    const preset = VOICE_PACKS[s.voicePack] || VOICE_PACKS.warm_purr;
    window.speechSynthesis.cancel();

    const utter = new SpeechSynthesisUtterance(clean);
    utter.pitch = preset.pitch;
    utter.rate = Math.max(0.5, Math.min(2.0, preset.rate * (s.voiceSpeed || 1.0)));
    if (s.systemVoiceIndex >= 0 && availableVoices[s.systemVoiceIndex]) {
      utter.voice = availableVoices[s.systemVoiceIndex];
    }

    utter.onstart = () => {
      machine.transition(VOICE_STATES.SPEAKING, 'Reading reply aloud...');
    };
    utter.onend = () => {
      if (machine.getState() === VOICE_STATES.SPEAKING) {
        machine.transition(VOICE_STATES.IDLE, '');
      }
    };
    utter.onerror = (ev) => {
      if (machine.getState() === VOICE_STATES.SPEAKING) {
        machine.transition(VOICE_STATES.ERROR, `Speech playback error: ${ev.error || 'unknown'}`);
      }
    };

    machine.transition(VOICE_STATES.SPEAKING, 'Preparing voice output...');
    window.speechSynthesis.speak(utter);
  }

  function toggleReadAloud() {
    if (!capabilities.canSpeak) {
      const msg = 'Text-to-speech (speechSynthesis) is not supported in this browser.';
      machine.transition(VOICE_STATES.ERROR, msg);
      showToast(msg, 'error');
      return;
    }
    const next = !getSettings().readAloud;
    updateSettings({ readAloud: next });
    if (!next) cancelSpeech();
    showToast(next ? 'Read aloud enabled (Speaker ON).' : 'Read aloud muted (Speaker OFF).', 'info', 2000);
  }

  micBtn.addEventListener('click', toggleMic);
  ttsBtn.addEventListener('click', toggleReadAloud);

  return {
    getState: () => machine.getState(),
    subscribeState: (fn) => machine.subscribe(fn),
    setThinking: (isThinking, detail = '') => {
      if (isThinking) {
        if (machine.getState() === VOICE_STATES.LISTENING) stopMic(VOICE_STATES.THINKING, detail || 'Sending voice prompt...');
        else machine.transition(VOICE_STATES.THINKING, detail || 'BILLU AI is thinking...');
      } else if (machine.getState() === VOICE_STATES.THINKING) {
        machine.transition(VOICE_STATES.IDLE, '');
      }
    },
    setError: (msg) => machine.transition(VOICE_STATES.ERROR, msg),
    stopMic: () => {
      stopMic(VOICE_STATES.IDLE, '');
      activeInput = msgInput;
      activeInputChange = onInputChange;
    },
    toggleMicForTarget: async (targetEl, onChangeCb) => {
      if (targetEl) {
        activeInput = targetEl;
        activeInputChange = onChangeCb || (() => {});
      } else {
        activeInput = msgInput;
        activeInputChange = onInputChange;
      }
      return toggleMic();
    },
    speakText,
    testVoice: () =>
      speakText('Meow! I am BILLU AI, your personal study assistant. Ready to explore the solar system!', true),
    getVoices: () => availableVoices,
    getCapabilities: () => capabilities,
    cancelSpeech,
  };
}
