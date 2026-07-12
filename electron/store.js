const { app, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

class SecureStore {
  constructor() {
    this.path = path.join(app.getPath('userData'), 'minuteman_store.json');
    this.data = this.load();
  }

  load() {
    if (!fs.existsSync(this.path)) {
      return {
        meetings: [],
        settings: {
          transcriptionEngine: 'Local (Whisper)',
          whisperModel: 'base',
          summarizationEngine: 'Local (Ollama)',
          ollamaHost: 'http://localhost:11434',
          ollamaModel: 'llama3',
          cloudProvider: 'OpenAI',
          cloudModel: 'gpt-4o-mini',
          audioDevice: 'default',
          includeMic: false,
          theme: 'system'
        }
      };
    }

    try {
      const raw = fs.readFileSync(this.path, 'utf8');
      const parsed = JSON.parse(raw);
      
      // Decrypt sensitive parts of meetings
      if (parsed.meetings && Array.isArray(parsed.meetings)) {
        parsed.meetings = parsed.meetings.map(m => this.decryptMeeting(m));
      }
      
      // Decrypt API keys in settings if present
      if (parsed.settings && parsed.settings.cloudApiKeyEncrypted) {
        try {
          const buffer = Buffer.from(parsed.settings.cloudApiKeyEncrypted, 'hex');
          if (safeStorage.isEncryptionAvailable()) {
            parsed.settings.cloudApiKey = safeStorage.decryptString(buffer);
          } else {
            parsed.settings.cloudApiKey = buffer.toString('utf8');
          }
        } catch (e) {
          console.error("Failed to decrypt cloud API key", e);
        }
      }
      
      return parsed;
    } catch (e) {
      console.error('Error loading store', e);
      return { meetings: [], settings: {} };
    }
  }

  save() {
    try {
      const dataCopy = JSON.parse(JSON.stringify(this.data));
      
      // Encrypt sensitive parts of meetings
      if (dataCopy.meetings && Array.isArray(dataCopy.meetings)) {
        dataCopy.meetings = dataCopy.meetings.map(m => this.encryptMeeting(m));
      }
      
      // Encrypt API keys in settings
      if (this.data.settings && this.data.settings.cloudApiKey) {
        if (safeStorage.isEncryptionAvailable()) {
          const encrypted = safeStorage.encryptString(this.data.settings.cloudApiKey);
          dataCopy.settings.cloudApiKeyEncrypted = encrypted.toString('hex');
        } else {
          dataCopy.settings.cloudApiKeyEncrypted = Buffer.from(this.data.settings.cloudApiKey).toString('hex');
        }
        delete dataCopy.settings.cloudApiKey; // don't write plaintext
      }
      
      fs.writeFileSync(this.path, JSON.stringify(dataCopy, null, 2), 'utf8');
    } catch (e) {
      console.error('Error saving store', e);
    }
  }

  encryptMeeting(meeting) {
    const encrypted = { ...meeting };
    if (!safeStorage.isEncryptionAvailable()) {
      return encrypted;
    }

    try {
      if (meeting.transcript) {
        encrypted.transcript = safeStorage.encryptString(JSON.stringify(meeting.transcript)).toString('hex');
        encrypted.isTranscriptEncrypted = true;
      }
      if (meeting.notes) {
        encrypted.notes = safeStorage.encryptString(JSON.stringify(meeting.notes)).toString('hex');
        encrypted.isNotesEncrypted = true;
      }
    } catch (e) {
      console.error("Error encrypting meeting data", e);
    }
    return encrypted;
  }

  decryptMeeting(meeting) {
    const decrypted = { ...meeting };
    if (!safeStorage.isEncryptionAvailable()) {
      return decrypted;
    }

    try {
      if (meeting.isTranscriptEncrypted && meeting.transcript) {
        const buffer = Buffer.from(meeting.transcript, 'hex');
        decrypted.transcript = JSON.parse(safeStorage.decryptString(buffer));
        delete decrypted.isTranscriptEncrypted;
      }
      if (meeting.isNotesEncrypted && meeting.notes) {
        const buffer = Buffer.from(meeting.notes, 'hex');
        decrypted.notes = JSON.parse(safeStorage.decryptString(buffer));
        delete decrypted.isNotesEncrypted;
      }
    } catch (e) {
      console.error("Error decrypting meeting data", e);
    }
    return decrypted;
  }

  getMeetings() {
    return this.data.meetings || [];
  }

  saveMeeting(meeting) {
    if (!this.data.meetings) this.data.meetings = [];
    const index = this.data.meetings.findIndex(m => m.id === meeting.id);
    if (index > -1) {
      this.data.meetings[index] = meeting;
    } else {
      this.data.meetings.push(meeting);
    }
    this.save();
  }

  deleteMeeting(id) {
    if (!this.data.meetings) return;
    this.data.meetings = this.data.meetings.filter(m => m.id !== id);
    this.save();
  }

  clearAll() {
    this.data.meetings = [];
    this.data.settings.cloudApiKey = '';
    delete this.data.settings.cloudApiKeyEncrypted;
    this.save();
  }

  getSettings() {
    return this.data.settings || {};
  }

  saveSettings(settings) {
    this.data.settings = { ...this.data.settings, ...settings };
    this.save();
  }
  
  getStorePath() {
    return this.path;
  }
}

module.exports = new SecureStore();
