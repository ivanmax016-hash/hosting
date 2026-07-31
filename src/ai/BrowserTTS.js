// Zero-cost, zero-key, fully offline fallback for voiceover using the
// browser's own built-in speech engine (Web Speech API). Unlike the
// Pollinations path, there is no standard way for a web page to capture
// SpeechSynthesis output as a savable audio file — browsers only expose
// it as live playback through the speakers. So this is a genuine
// PREVIEW feature, not a "generate a clip" feature — it can't be added
// to the timeline the way Pollinations audio can. Voice quality/
// selection also varies by OS (Windows/Mac/Linux all ship different
// built-in voices).

export const browserTTS = {
  isSupported() {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  },

  getVoices() {
    if (!this.isSupported()) return [];
    return window.speechSynthesis.getVoices();
  },

  // Voice list loads asynchronously in most browsers — call this once
  // to get notified when it's ready, since getVoices() often returns
  // an empty array on the very first call.
  onVoicesReady(callback) {
    if (!this.isSupported()) return;
    const existing = this.getVoices();
    if (existing.length > 0) {
      callback(existing);
      return;
    }
    window.speechSynthesis.onvoiceschanged = () => {
      callback(this.getVoices());
    };
  },

  speak(text, voiceURI, { rate = 1, pitch = 1 } = {}) {
    if (!this.isSupported()) throw new Error('This browser doesn\u2019t support speech synthesis.');
    window.speechSynthesis.cancel(); // stop anything already playing first
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = this.getVoices().find((v) => v.voiceURI === voiceURI);
    if (voice) utterance.voice = voice;
    utterance.rate = rate;
    utterance.pitch = pitch;
    window.speechSynthesis.speak(utterance);
    return utterance;
  },

  stop() {
    if (this.isSupported()) window.speechSynthesis.cancel();
  },

  isSpeaking() {
    return this.isSupported() && window.speechSynthesis.speaking;
  },
};
