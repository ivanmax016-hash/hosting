import { aiConfig } from './config.js';

const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

// Thin wrapper around Groq's chat completions API. Called directly from
// the browser — see the trade-off note in config.js.
export const groqClient = {
  async chat(messages, { model = 'llama-3.1-8b-instant', temperature = 0.7, maxTokens = 300 } = {}) {
    const apiKey = aiConfig.getGroqKey();
    if (!apiKey) {
      throw new Error('No Groq API key set. Add one in Settings to use AI features.');
    }

    const res = await fetch(GROQ_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Groq request failed (${res.status}): ${body.slice(0, 200)}`);
    }

    const data = await res.json();
    return data.choices?.[0]?.message?.content ?? '';
  },

  // Convenience: label a detected scene given only lightweight metadata.
  // Extending this with a real transcript (via Groq's Whisper endpoint)
  // is the natural next step — right now it's working off duration/name
  // only, which is honest but limited.
  async labelScene({ clipName, sceneIndex, startSec, durationSec }) {
    const prompt = `A video editor detected a new scene in a clip called "${clipName}".
Scene #${sceneIndex}, starts at ${startSec.toFixed(1)}s, lasts ${durationSec.toFixed(1)}s.
Suggest a short 2-4 word label for this scene (no quotes, no punctuation at the end).`;

    const label = await this.chat(
      [{ role: 'user', content: prompt }],
      { maxTokens: 20 }
    );
    return label.trim().replace(/^["']|["']$/g, '');
  },
};
