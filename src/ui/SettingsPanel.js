import { aiConfig } from '../ai/config.js';

export class SettingsPanel {
  constructor() {
    this.overlay = document.getElementById('settings-overlay');
    this.groqInput = document.getElementById('input-groq-key');
    this.pollinationsKeyInput = document.getElementById('input-pollinations-key');
    this.referrerInput = document.getElementById('input-pollinations-referrer');
    this.btnOpen = document.getElementById('btn-settings');
    this.btnSave = document.getElementById('btn-settings-save');
    this.btnCancel = document.getElementById('btn-settings-cancel');

    this._bindEvents();
  }

  _bindEvents() {
    this.btnOpen.addEventListener('click', () => this.open());
    this.btnCancel.addEventListener('click', () => this.close());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.close();
    });
    this.btnSave.addEventListener('click', () => {
      aiConfig.setGroqKey(this.groqInput.value);
      aiConfig.setPollinationsKey(this.pollinationsKeyInput.value);
      aiConfig.setPollinationsReferrer(this.referrerInput.value);
      this.close();
    });
  }

  open() {
    this.groqInput.value = aiConfig.getGroqKey();
    this.pollinationsKeyInput.value = aiConfig.getPollinationsKey();
    this.referrerInput.value = aiConfig.getPollinationsReferrer();
    this.overlay.hidden = false;
  }

  close() {
    this.overlay.hidden = true;
  }
}
