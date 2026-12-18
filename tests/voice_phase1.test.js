import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceStateMachine, VOICE_STATES } from '../public/js/voice/stateMachine.js';
import { classifyMicError, detectVoiceCapabilities, MIC_PERMISSION_REASON } from '../public/js/voice/permissions.js';

test('Voice state machine enforces single source of truth transitions (idle -> listening -> thinking -> speaking -> idle + error)', () => {
  const vm = createVoiceStateMachine();
  const seen = [];
  const unsub = vm.subscribe((snap) => seen.push(snap.state));

  assert.equal(vm.getState(), VOICE_STATES.IDLE);

  assert.equal(vm.transition(VOICE_STATES.LISTENING, 'Speak now').ok, true);
  assert.equal(vm.getSnapshot().icon, '🔴');
  assert.equal(vm.transition(VOICE_STATES.THINKING, 'Sending').ok, true);
  assert.equal(vm.getSnapshot().label, 'Thinking...');
  assert.equal(vm.transition(VOICE_STATES.SPEAKING, 'Reading').ok, true);
  assert.equal(vm.getSnapshot().icon, '🔊');
  assert.equal(vm.transition(VOICE_STATES.IDLE).ok, true);

  assert.equal(vm.transition(VOICE_STATES.ERROR, 'Mic denied').ok, true);
  assert.equal(vm.getSnapshot().state, VOICE_STATES.ERROR);
  vm.reset();
  assert.equal(vm.getState(), VOICE_STATES.IDLE);

  unsub();
  assert.deepEqual(seen, ['idle', 'listening', 'thinking', 'speaking', 'idle', 'error', 'idle']);
});

test('Voice capability detection handles Chrome/Edge full support and Firefox/insecure fallbacks without crashing', () => {
  const fullEnv = {
    isSecureContext: true,
    SpeechRecognition: function MockRec() {},
    speechSynthesis: { getVoices: () => [] },
    SpeechSynthesisUtterance: function MockUtter() {},
    navigator: { mediaDevices: { getUserMedia: async () => {} } },
  };
  const full = detectVoiceCapabilities(fullEnv);
  assert.equal(full.canListen, true);
  assert.equal(full.canSpeak, true);
  assert.equal(full.warnings.length, 0);

  const unsupported = detectVoiceCapabilities({ isSecureContext: false, navigator: {} });
  assert.equal(unsupported.canListen, false);
  assert.equal(unsupported.canSpeak, false);
  assert.ok(unsupported.warnings.some((w) => /localhost|HTTPS/i.test(w)));
  assert.ok(unsupported.warnings.some((w) => /Chrome or Edge/i.test(w)));
});

test('Microphone permission & device errors classify cleanly with Chrome/Edge fix steps', () => {
  assert.match(MIC_PERMISSION_REASON, /no audio is recorded/i);

  const denied = classifyMicError({ name: 'NotAllowedError' });
  assert.equal(denied.code, 'denied');
  assert.match(denied.chromeEdgeFix, /Chrome or Edge/i);

  const notFound = classifyMicError({ name: 'NotFoundError' });
  assert.equal(notFound.code, 'not_found');
  assert.match(notFound.chromeEdgeFix, /Sound Settings/i);

  const inUse = classifyMicError({ name: 'NotReadableError' });
  assert.equal(inUse.code, 'in_use');
  assert.match(inUse.chromeEdgeFix, /Zoom|Teams|tab/i);

  const insecure = classifyMicError('insecure-context');
  assert.equal(insecure.code, 'insecure_context');
  assert.match(insecure.chromeEdgeFix, /localhost:3000/i);

  const noSpeech = classifyMicError({ error: 'no-speech' });
  assert.equal(noSpeech.code, 'no_speech');

  const netErr = classifyMicError({ error: 'network' });
  assert.equal(netErr.code, 'network');
  assert.match(netErr.message, /speech service/i);
});

test('Voice capability detection enables Gemini MediaRecorder fallback when SpeechRecognition is unavailable', () => {
  const recFallbackEnv = {
    isSecureContext: true,
    MediaRecorder: function MockRecorder() {},
    navigator: { mediaDevices: { getUserMedia: async () => {} } },
  };
  const caps = detectVoiceCapabilities(recFallbackEnv);
  assert.equal(caps.speechRecognition, false);
  assert.equal(caps.canRecordFallback, true);
  assert.equal(caps.canListen, true);
});
