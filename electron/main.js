const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const store = require('./store');

let mainWindow;
let tray;
let pythonProcess = null;
let recordingState = 'idle'; // 'idle', 'recording', 'processing'
let recordingStartTime = null;
let recordingTimer = null;
let latestAmplitude = 0;

// Load base64 icons
const idleIconBase64 = fs.readFileSync(path.join(__dirname, 'icon-idle.txt'), 'utf8').trim();
const recIconBase64 = fs.readFileSync(path.join(__dirname, 'icon-rec.txt'), 'utf8').trim();

const idleIcon = nativeImage.createFromBuffer(Buffer.from(idleIconBase64, 'base64'));
const recIcon = nativeImage.createFromBuffer(Buffer.from(recIconBase64, 'base64'));

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
    minWidth: 700,
    minHeight: 500,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    titleBarStyle: 'default',
  });

  mainWindow.loadFile(path.join(__dirname, '../app/index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function startRecordingTimer() {
  recordingStartTime = Date.now();
  if (recordingTimer) clearInterval(recordingTimer);
  
  recordingTimer = setInterval(() => {
    if (recordingState !== 'recording') {
      clearInterval(recordingTimer);
      return;
    }
    const elapsedMs = Date.now() - recordingStartTime;
    const sec = Math.floor((elapsedMs / 1000) % 60).toString().padStart(2, '0');
    const min = Math.floor((elapsedMs / (1000 * 60)) % 60).toString().padStart(2, '0');
    const hr = Math.floor(elapsedMs / (1000 * 60 * 60)).toString().padStart(2, '0');
    
    const timeStr = `${hr}:${min}:${sec}`;
    updateTray(timeStr);
    
    // Send time update to frontend
    if (mainWindow) {
      mainWindow.webContents.send('recording-status', {
        state: 'recording',
        duration: timeStr,
        elapsedMs: elapsedMs
      });
    }
  }, 1000);
}

function updateTray(durationStr = '') {
  if (!tray) return;

  if (recordingState === 'recording') {
    tray.setImage(recIcon);
    const contextMenu = Menu.buildFromTemplate([
      { label: `Recording: ${durationStr}`, enabled: false },
      { label: 'Stop Recording', click: () => triggerStopRecording() },
      { type: 'separator' },
      { label: 'Open MinuteMan', click: () => { if (mainWindow) mainWindow.show(); } },
      { label: 'Quit', click: () => app.quit() }
    ]);
    tray.setContextMenu(contextMenu);
    tray.setToolTip(`MinuteMan (Recording - ${durationStr})`);
  } else if (recordingState === 'processing') {
    tray.setImage(idleIcon);
    const contextMenu = Menu.buildFromTemplate([
      { label: 'Transcribing locally...', enabled: false },
      { type: 'separator' },
      { label: 'Open MinuteMan', click: () => { if (mainWindow) mainWindow.show(); } },
      { label: 'Quit', click: () => app.quit() }
    ]);
    tray.setContextMenu(contextMenu);
    tray.setToolTip('MinuteMan (Transcribing)');
  } else {
    tray.setImage(idleIcon);
    const contextMenu = Menu.buildFromTemplate([
      { label: 'MinuteMan (Idle)', enabled: false },
      { label: 'Start Recording', click: () => triggerStartRecording() },
      { type: 'separator' },
      { label: 'Open MinuteMan', click: () => { if (mainWindow) mainWindow.show(); } },
      { label: 'Quit', click: () => app.quit() }
    ]);
    tray.setContextMenu(contextMenu);
    tray.setToolTip('MinuteMan');
  }
}

function triggerStartRecording() {
  if (recordingState !== 'idle') return;
  
  const settings = store.getSettings();
  sendToPython({
    action: 'start',
    device_idx: settings.audioDevice === 'default' ? null : parseInt(settings.audioDevice, 10),
    include_mic: settings.includeMic
  });
}

function triggerStopRecording() {
  if (recordingState !== 'recording') return;
  
  const settings = store.getSettings();
  recordingState = 'processing';
  updateTray();
  
  if (mainWindow) {
    mainWindow.webContents.send('recording-status', { state: 'processing' });
  }

  sendToPython({
    action: 'stop',
    model_size: settings.whisperModel || 'base'
  });
}

function initTray() {
  tray = new Tray(idleIcon);
  updateTray();
}

function startPythonSidecar() {
  const scriptPath = path.join(__dirname, '../engine/engine.py');
  
  // Launch Python process
  pythonProcess = spawn('python', [scriptPath], {
    stdio: ['pipe', 'pipe', 'pipe']
  });

  pythonProcess.stdout.on('data', (data) => {
    const lines = data.toString().split('\n');
    for (let line of lines) {
      if (!line.trim()) continue;
      try {
        const msg = JSON.parse(line);
        handlePythonMessage(msg);
      } catch (e) {
        // Log non-JSON stdout messages (debug prints)
        console.log(`[Python Engine]: ${line}`);
      }
    }
  });

  pythonProcess.stderr.on('data', (data) => {
    console.error(`[Python Engine Error]: ${data}`);
  });

  pythonProcess.on('close', (code) => {
    console.log(`Python process exited with code ${code}`);
    pythonProcess = null;
  });
}

function sendToPython(obj) {
  if (pythonProcess && pythonProcess.stdin) {
    pythonProcess.stdin.write(JSON.stringify(obj) + '\n');
  } else {
    console.error("Python process is not running or stdin is unavailable.");
  }
}

function handlePythonMessage(msg) {
  if (msg.status === 'recording_started') {
    recordingState = 'recording';
    updateTray('00:00:00');
    startRecordingTimer();
  } else if (msg.type === 'waveform') {
    latestAmplitude = msg.amplitude;
    if (mainWindow) {
      mainWindow.webContents.send('waveform-data', msg.amplitude);
    }
  } else if (msg.status === 'transcription_complete') {
    recordingState = 'idle';
    updateTray();
    
    if (mainWindow) {
      mainWindow.webContents.send('recording-status', {
        state: 'idle',
        transcription: msg.data
      });
    }
  }
}

// App Lifecycles
app.whenReady().then(() => {
  createWindow();
  initTray();
  startPythonSidecar();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  // Keep app running in tray when window is closed (standard tray behavior)
  // On macOS it is common for applications and their menu bar to stay active until the user quits explicitly
});

app.on('will-quit', () => {
  if (pythonProcess) {
    pythonProcess.kill();
  }
  if (recordingTimer) {
    clearInterval(recordingTimer);
  }
});

// IPC Handler Registrations
ipcMain.handle('get-meetings', () => store.getMeetings());
ipcMain.handle('save-meeting', (event, meeting) => {
  store.saveMeeting(meeting);
  return true;
});
ipcMain.handle('delete-meeting', (event, id) => {
  store.deleteMeeting(id);
  return true;
});
ipcMain.handle('clear-all', () => {
  store.clearAll();
  return true;
});
ipcMain.handle('get-settings', () => store.getSettings());
ipcMain.handle('save-settings', (event, settings) => {
  store.saveSettings(settings);
  return true;
});
ipcMain.handle('get-store-path', () => store.getStorePath());

ipcMain.handle('start-recording', () => {
  triggerStartRecording();
  return true;
});

ipcMain.handle('stop-recording', () => {
  triggerStopRecording();
  return true;
});

ipcMain.handle('get-audio-devices', async () => {
  // We can query devices from python
  // For simplicity, returning a standard list or query python for them.
  // We'll return default and WASAPI indicators.
  return [
    { id: 'default', name: 'System Default Audio (WASAPI Loopback)' }
  ];
});

ipcMain.handle('check-ollama', async (event, host) => {
  try {
    const response = await fetch(`${host}/api/tags`);
    return response.ok;
  } catch (e) {
    return false;
  }
});

ipcMain.handle('check-ollama-models', async (event, host) => {
  try {
    const response = await fetch(`${host}/api/tags`);
    if (response.ok) {
      const data = await response.json();
      return data.models.map(m => m.name);
    }
    return [];
  } catch (e) {
    return [];
  }
});

ipcMain.handle('run-cloud-summarize', async (event, provider, apiKey, model, prompt) => {
  try {
    if (provider === 'OpenAI') {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: model || 'gpt-4o-mini',
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: "You summarize meeting notes into JSON structure." },
            { role: "user", content: prompt }
          ]
        })
      });
      if (!response.ok) throw new Error(`OpenAI responded with status ${response.status}`);
      const data = await response.json();
      return JSON.parse(data.choices[0].message.content);
    } 
    
    else if (provider === 'Anthropic') {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: model || 'claude-3-5-sonnet-latest',
          max_tokens: 4000,
          messages: [
            { role: "user", content: prompt + "\n\nRespond strictly with a valid JSON block containing fields agenda, decisions, actionItems (array of task/owner objects), and questions." }
          ]
        })
      });
      if (!response.ok) throw new Error(`Anthropic responded with status ${response.status}`);
      const data = await response.json();
      const rawText = data.content[0].text;
      
      // Extract JSON if model wrapped it in markdown code fences
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      return JSON.parse(jsonMatch ? jsonMatch[0] : rawText);
    } 
    
    else if (provider === 'Gemini') {
      const geminiModel = model || 'gemini-1.5-flash';
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          contents: [{
            parts: [{ text: prompt }]
          }],
          generationConfig: {
            responseMimeType: "application/json"
          }
        })
      });
      if (!response.ok) throw new Error(`Gemini responded with status ${response.status}`);
      const data = await response.json();
      const rawText = data.candidates[0].content.parts[0].text;
      return JSON.parse(rawText);
    }
    
    throw new Error(`Unsupported cloud provider: ${provider}`);
  } catch (e) {
    console.error(`Cloud summarization error (${provider}):`, e);
    throw e;
  }
});

const { exec } = require('child_process');

ipcMain.handle('get-active-apps', async () => {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      // Return dummy mock list on macOS/Linux for testing
      resolve([
        { app: 'Teams', fullName: 'Microsoft Teams', title: 'Status Update | Microsoft Teams' }
      ]);
      return;
    }

    const command = `powershell -NoProfile -Command "Get-Process | Where-Object {$_.MainWindowTitle} | Select-Object ProcessName, MainWindowTitle | ConvertTo-Json"`;
    
    exec(command, (error, stdout, stderr) => {
      if (error) {
        console.error("Error querying running windows:", error);
        resolve([]);
        return;
      }
      
      try {
        if (!stdout || !stdout.trim()) {
          resolve([]);
          return;
        }
        
        let processes = JSON.parse(stdout);
        if (!Array.isArray(processes)) {
          processes = [processes];
        }
        
        const detected = [];
        const patterns = [
          { key: 'Zoom', name: 'Zoom Meeting', regex: /zoom/i },
          { key: 'Teams', name: 'Microsoft Teams', regex: /teams/i },
          { key: 'Google Meet', name: 'Google Meet', regex: /meet\.google|google meet/i },
          { key: 'Webex', name: 'Cisco Webex', regex: /webex/i },
          { key: 'Slack', name: 'Slack Call', regex: /slack/i },
          { key: 'Discord', name: 'Discord', regex: /discord/i }
        ];

        for (const proc of processes) {
          if (!proc || !proc.MainWindowTitle) continue;
          
          const title = proc.MainWindowTitle;
          const procName = proc.ProcessName || '';
          
          for (const pattern of patterns) {
            if (pattern.regex.test(title) || pattern.regex.test(procName)) {
              detected.push({
                app: pattern.key,
                fullName: pattern.fullName,
                title: title
              });
              break;
            }
          }
        }
        
        resolve(detected);
      } catch (e) {
        resolve([]);
      }
    });
  });
});


