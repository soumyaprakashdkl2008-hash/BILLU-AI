// Browser capability detection and microphone permission/error classifier (DOM-free for easy testing).

export const MIC_PERMISSION_REASON =
  'BILLU AI uses your microphone only while listening to type your spoken question into chat (no audio is recorded or saved by default).';

/** Safely feature-detect Web Speech API, SpeechSynthesis, getUserMedia, and secure context. */
export function detectVoiceCapabilities(env = globalThis) {
  const win = env || {};
  const nav = win.navigator || {};
  const isSecureContext = win.isSecureContext !== undefined ? Boolean(win.isSecureContext) : true;
  const speechRecognition = Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
  const speechSynthesis = Boolean(win.speechSynthesis && typeof win.SpeechSynthesisUtterance === 'function');
  const getUserMedia = Boolean(nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === 'function');
  const mediaRecorder = Boolean(typeof win.MediaRecorder === 'function');
  const canRecordFallback = Boolean(isSecureContext && getUserMedia && mediaRecorder);

  const warnings = [];
  if (!isSecureContext) {
    warnings.push('Microphone requires localhost (http://localhost:3000) or HTTPS.');
  }
  if (!speechRecognition) {
    warnings.push(
      canRecordFallback
        ? 'Live browser speech service unavailable; clicking Mic uses Gemini server transcription instead (or use Chrome/Edge).'
        : 'Speech-to-text is unavailable in this browser (try Chrome or Edge). You can keep typing normally.'
    );
  }
  if (!speechSynthesis) {
    warnings.push('Read-aloud (speechSynthesis) is not supported in this browser.');
  }

  return {
    isSecureContext,
    speechRecognition,
    speechSynthesis,
    getUserMedia,
    mediaRecorder,
    canRecordFallback,
    canListen: Boolean(isSecureContext && (speechRecognition || canRecordFallback)),
    canSpeak: speechSynthesis,
    warnings,
  };
}

/** Map browser MediaDevices / SpeechRecognition errors into plain English + Chrome/Edge fix steps. */
export function classifyMicError(errOrCode) {
  const rawName = String(errOrCode?.name || errOrCode?.error || errOrCode || '').trim();
  const rawMsg = String(errOrCode?.message || rawName || '').trim();
  const key = rawName.toLowerCase();

  if (key === 'notallowederror' || key === 'permissiondeniederror' || key === 'not-allowed' || key === 'service-not-allowed') {
    return {
      code: 'denied',
      title: 'Microphone permission blocked',
      message: 'Microphone access was denied.',
      chromeEdgeFix:
        'In Chrome or Edge: click the lock/settings icon in the address bar -> set Microphone to Allow -> reload the page.',
    };
  }

  if (key === 'notfounderror' || key === 'devicesnotfounderror' || key === 'audio-capture') {
    return {
      code: 'not_found',
      title: 'No microphone found',
      message: 'No working microphone was detected on this device.',
      chromeEdgeFix:
        'Plug in or enable your headset/mic in Windows Sound Settings, then select it in Chrome/Edge Settings -> Privacy & security -> Site settings -> Microphone.',
    };
  }

  if (key === 'notreadableerror' || key === 'trackstarterror') {
    return {
      code: 'in_use',
      title: 'Microphone is already in use',
      message: 'Another app or browser tab is currently locking your microphone.',
      chromeEdgeFix:
        'Close other calls or recorders (Zoom, Teams, Discord, OBS, or another browser tab) and click the mic button again.',
    };
  }

  if (key === 'securityerror' || key === 'insecure-context') {
    return {
      code: 'insecure_context',
      title: 'HTTPS or localhost required',
      message: 'Browsers block microphone access on insecure HTTP pages.',
      chromeEdgeFix: 'Open BILLU AI at http://localhost:3000 (not an insecure remote HTTP IP) or deploy with HTTPS.',
    };
  }

  if (key === 'no-speech') {
    return {
      code: 'no_speech',
      title: 'No speech detected',
      message: 'BILLU AI did not hear speech before timing out. Try speaking closer to your mic.',
      chromeEdgeFix: 'Check your input device volume in Windows Sound Settings or Chrome Site Settings.',
    };
  }

  if (key === 'network') {
    return {
      code: 'network',
      title: 'Speech service network error',
      message: 'Browser speech recognition could not reach its speech service.',
      chromeEdgeFix: 'Check your internet connection, then try again or type your message normally.',
    };
  }

  if (key === 'aborted') {
    return {
      code: 'aborted',
      title: 'Listening stopped',
      message: 'Voice input was stopped.',
      chromeEdgeFix: '',
    };
  }

  return {
    code: 'unknown',
    title: 'Voice input error',
    message: rawMsg || 'Could not start microphone.',
    chromeEdgeFix: 'You can always type your message normally in the chat box.',
  };
}
