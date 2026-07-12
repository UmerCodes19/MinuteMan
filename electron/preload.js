const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getMeetings: () => ipcRenderer.invoke('get-meetings'),
  saveMeeting: (meeting) => ipcRenderer.invoke('save-meeting', meeting),
  deleteMeeting: (id) => ipcRenderer.invoke('delete-meeting', id),
  clearAll: () => ipcRenderer.invoke('clear-all'),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  getStorePath: () => ipcRenderer.invoke('get-store-path'),
  startRecording: (options) => ipcRenderer.invoke('start-recording', options),
  stopRecording: (modelSize) => ipcRenderer.invoke('stop-recording', modelSize),
  getAudioDevices: () => ipcRenderer.invoke('get-audio-devices'),
  checkOllama: (host) => ipcRenderer.invoke('check-ollama', host),
  checkOllamaModels: (host) => ipcRenderer.invoke('check-ollama-models', host),
  runCloudSummarize: (provider, apiKey, model, prompt) => ipcRenderer.invoke('run-cloud-summarize', provider, apiKey, model, prompt),
  getActiveApps: () => ipcRenderer.invoke('get-active-apps'),
  
  onRecordingStatus: (callback) => {
    const subscription = (event, ...args) => callback(...args);
    ipcRenderer.on('recording-status', subscription);
    return () => ipcRenderer.removeListener('recording-status', subscription);
  },
  onWaveformData: (callback) => {
    const subscription = (event, ...args) => callback(...args);
    ipcRenderer.on('waveform-data', subscription);
    return () => ipcRenderer.removeListener('waveform-data', subscription);
  }
});
