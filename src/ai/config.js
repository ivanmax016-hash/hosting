// All settings live in localStorage only — nothing is sent anywhere
// except directly from the browser to the respective AI provider.
//
// IMPORTANT TRADE-OFF: since Nyra Studio has no backend, the Groq key
// entered here is visible in this browser's network requests (anyone
// with devtools open on THIS machine could see it). That's an inherent
// limit of a pure client-side app calling a paid API directly — the
// same trade-off any fully client-side app makes. Keep the key's quota/
// spend limits low on Groq's dashboard as a safety net.
//
// Pollinations needs no key at all for client-side use — their own docs
// recommend "referrer" identification instead of a bearer token for
// frontend apps, so there's nothing sensitive to store for it.

const KEYS = {
  groqApiKey: 'nyra:groqApiKey',
  pollinationsReferrer: 'nyra:pollinationsReferrer',
  pollinationsApiKey: 'nyra:pollinationsApiKey',
};

export const aiConfig = {
  getGroqKey() {
    return localStorage.getItem(KEYS.groqApiKey) || '';
  },
  setGroqKey(key) {
    if (key) localStorage.setItem(KEYS.groqApiKey, key.trim());
    else localStorage.removeItem(KEYS.groqApiKey);
  },
  hasGroqKey() {
    return Boolean(this.getGroqKey());
  },
  getPollinationsReferrer() {
    return localStorage.getItem(KEYS.pollinationsReferrer) || 'nyra-studio.app';
  },
  setPollinationsReferrer(value) {
    localStorage.setItem(KEYS.pollinationsReferrer, value || 'nyra-studio.app');
  },
  // Pollinations recently moved audio generation behind their new
  // gen.pollinations.ai gateway, which requires a key (get a free one at
  // enter.pollinations.ai — includes a small free weekly credit). Image
  // generation is unaffected and still works with no key at all.
  getPollinationsKey() {
    return localStorage.getItem(KEYS.pollinationsApiKey) || '';
  },
  setPollinationsKey(key) {
    if (key) localStorage.setItem(KEYS.pollinationsApiKey, key.trim());
    else localStorage.removeItem(KEYS.pollinationsApiKey);
  },
  hasPollinationsKey() {
    return Boolean(this.getPollinationsKey());
  },
};
