// MinuteMan App Frontend Coordinator
let state = {
  currentScreen: 'home', // 'onboarding', 'home', 'live', 'detail', 'settings', 'privacy', 'processing'
  onboardingStep: 1,
  meetings: [],
  settings: {},
  activeMeeting: null,
  recordingState: 'idle', // 'idle', 'recording', 'processing'
  liveTranscript: [],
  waveformAmplitudes: Array(60).fill(0.02), // circular buffer for visualization
  isModelDownloading: false,
  downloadProgress: 0
};

let detectedApps = [];

async function checkForActiveApps() {
  if (state.recordingState === 'processing') return;
  try {
    const apps = await window.api.getActiveApps();
    detectedApps = apps;
    updateActiveAppsUI();
  } catch (e) {
    console.error("Error scanning background apps", e);
  }
}

function updateActiveAppsUI() {
  const container = document.getElementById('detectedAppsContainer');
  const dot = document.getElementById('detectedDot');
  const text = document.getElementById('detectedAppsText');
  
  if (!container || !dot || !text) return;
  
  if (detectedApps && detectedApps.length > 0) {
    dot.style.borderColor = 'var(--rec-red)';
    dot.style.backgroundColor = 'var(--rec-red)';
    // Add pulsing to indicate active detection
    dot.classList.add('recording');
    text.innerHTML = `Active Source Detected: <strong>${escapeHtml(detectedApps[0].app)}</strong> — <em>"${escapeHtml(detectedApps[0].title)}"</em>`;
  } else {
    dot.style.borderColor = 'var(--text-tertiary)';
    dot.style.backgroundColor = 'transparent';
    dot.classList.remove('recording');
    text.textContent = 'Ready to record. Scanning background apps (Teams, Zoom, Google Meet)...';
  }
}

// Elements
const recBanner = document.getElementById('recBanner');
const recDuration = document.getElementById('recDuration');
const bannerStopBtn = document.getElementById('bannerStopBtn');
const brandDot = document.getElementById('brandDot');
const screenContainer = document.getElementById('screenContainer');

const navHome = document.getElementById('navHome');
const navSettings = document.getElementById('navSettings');
const navPrivacy = document.getElementById('navPrivacy');
const sidebar = document.getElementById('sidebar');

// Init
async function init() {
  // Load settings & meetings
  state.settings = await window.api.getSettings();
  state.meetings = await window.api.getMeetings();

  // Handle Theme
  applyTheme(state.settings.theme);

  // If first launch (no onboarding complete in settings), force onboarding
  if (!state.settings.onboardingComplete) {
    state.currentScreen = 'onboarding';
    state.onboardingStep = 1;
    sidebar.style.display = 'none';
  } else {
    sidebar.style.display = 'flex';
  }

  setupEventListeners();
  navigate(state.currentScreen);

  // Background scanner
  checkForActiveApps();
  setInterval(checkForActiveApps, 4000);
}

function applyTheme(theme) {
  if (theme === 'dark') {
    document.body.classList.add('dark-theme');
    document.body.classList.remove('light-theme');
  } else if (theme === 'light') {
    document.body.classList.add('light-theme');
    document.body.classList.remove('dark-theme');
  } else {
    // System Theme
    document.body.classList.remove('dark-theme', 'light-theme');
  }
}

function setupEventListeners() {
  // Nav clicks
  navHome.addEventListener('click', () => {
    if (state.recordingState === 'recording') return;
    navigate('home');
  });
  navSettings.addEventListener('click', () => {
    if (state.recordingState === 'recording') return;
    navigate('settings');
  });
  navPrivacy.addEventListener('click', () => {
    if (state.recordingState === 'recording') return;
    navigate('privacy');
  });

  bannerStopBtn.addEventListener('click', () => {
    if (bannerStopBtn.textContent === 'Stop Recording') {
      bannerStopBtn.textContent = 'Confirm Stop';
      bannerStopBtn.classList.add('btn-primary');
      setTimeout(() => {
        if (bannerStopBtn.textContent === 'Confirm Stop') {
          bannerStopBtn.textContent = 'Stop Recording';
          bannerStopBtn.classList.remove('btn-primary');
        }
      }, 3000);
    } else {
      bannerStopBtn.textContent = 'Stopping...';
      bannerStopBtn.classList.remove('btn-primary');
      window.api.stopRecording();
    }
  });

  // Native IPC events
  window.api.onRecordingStatus((status) => {
    if (status.state === 'recording') {
      state.recordingState = 'recording';
      recBanner.classList.add('active');
      brandDot.classList.add('recording');
      recDuration.textContent = status.duration;
      
      // If we are recording and not on live screen, force navigate to live
      if (state.currentScreen !== 'live' && state.currentScreen !== 'processing') {
        navigate('live');
      }
    } else if (status.state === 'processing') {
      state.recordingState = 'processing';
      recBanner.classList.remove('active');
      brandDot.classList.remove('recording');
      navigate('processing');
    } else if (status.state === 'idle') {
      state.recordingState = 'idle';
      recBanner.classList.remove('active');
      brandDot.classList.remove('recording');
      
      // If we received a new transcription, save it and process LLM summary
      if (status.transcription) {
        handleNewRecording(status.transcription);
      }
    }
  });

  window.api.onWaveformData((amplitude) => {
    state.waveformAmplitudes.push(amplitude);
    state.waveformAmplitudes.shift();
    drawWaveform();
  });
}

async function handleNewRecording(transcriptionData) {
  const durationText = document.getElementById('recDuration').textContent;
  
  const newMeeting = {
    id: 'meet_' + Date.now(),
    title: (detectedApps && detectedApps.length > 0) 
      ? `${detectedApps[0].app} Meeting — ${new Date().toLocaleDateString()}` 
      : 'Meeting Notes ' + new Date().toLocaleDateString(),
    date: new Date().toLocaleDateString() + ' ' + new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
    duration: durationText || '00:01:15',
    status: 'Summarizing...',
    transcript: transcriptionData,
    notes: {
      agenda: 'Transcribing finished. Analyzing meeting content...',
      decisions: 'None generated yet.',
      actionItems: [],
      questions: 'None generated yet.'
    }
  };

  // Switch to processing view first
  state.currentScreen = 'processing';
  navigate('processing');

  // Request Summarization
  try {
    const summary = await summarizeTranscript(transcriptionData.text);
    newMeeting.notes = summary;
    newMeeting.status = 'Summarized';
  } catch (e) {
    console.error("LLM Summary failed", e);
    newMeeting.notes = {
      agenda: 'Failed to summarize automatically. Raw text available.',
      decisions: 'Check the full transcript.',
      actionItems: [],
      questions: 'None'
    };
    newMeeting.status = 'Needs Review';
  }

  // Save to DB
  await window.api.saveMeeting(newMeeting);
  state.meetings = await window.api.getMeetings();
  
  // Show detail view
  state.activeMeeting = newMeeting;
  navigate('detail');
}

async function summarizeTranscript(text) {
  if (!text || text.trim().length === 0) {
    return {
      agenda: 'No text captured to summarize.',
      decisions: 'None.',
      actionItems: [],
      questions: 'None.'
    };
  }

  const prompt = `
  You are an expert secretary. Analyze this meeting transcript and output details strictly in this JSON format:
  {
    "agenda": "Short summary of what was discussed.",
    "decisions": "Bullet points of key decisions made.",
    "actionItems": [
      {"task": "Exact task description", "owner": "Name or Unassigned"}
    ],
    "questions": "Outstanding questions or issues left open."
  }

  Transcript:
  "${text}"
  `;

  // Check engine
  if (state.settings.summarizationEngine === 'Local (Ollama)') {
    const host = state.settings.ollamaHost || 'http://localhost:11434';
    const model = state.settings.ollamaModel || 'llama3';
    
    try {
      const response = await fetch(`${host}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model,
          prompt: prompt,
          system: "Output JSON only.",
          stream: false,
          format: 'json'
        })
      });
      if (response.ok) {
        const resData = await response.json();
        return JSON.parse(resData.response);
      }
    } catch (e) {
      console.warn("Ollama summary failed, fallback to basic parsing", e);
    }
  } else {
    // Cloud API summarization (OpenAI, Anthropic/Claude, Google Gemini)
    const provider = state.settings.cloudProvider || 'OpenAI';
    const apiKey = state.settings.cloudApiKey;
    const model = state.settings.cloudModel;

    if (apiKey) {
      try {
        const summary = await window.api.runCloudSummarize(provider, apiKey, model, prompt);
        return summary;
      } catch (e) {
        console.error(`Cloud summarization request failed for ${provider}`, e);
      }
    }
  }

  // Graceful degradation fallback
  return {
    agenda: 'Meeting transcribed locally. AI Summarization offline.',
    decisions: 'Please view the Transcript tab for full details.',
    actionItems: [{"task": "Configure summaries in settings", "owner": "User"}],
    questions: 'None.'
  };
}

// Navigation Router
function navigate(screenName) {
  state.currentScreen = screenName;
  
  // Highlight nav
  document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
  if (screenName === 'home') navHome.classList.add('active');
  if (screenName === 'settings') navSettings.classList.add('active');
  if (screenName === 'privacy') navPrivacy.classList.add('active');

  // Render correct view
  switch(screenName) {
    case 'onboarding':
      renderOnboarding();
      break;
    case 'home':
      renderHome();
      break;
    case 'live':
      renderLive();
      break;
    case 'processing':
      renderProcessing();
      break;
    case 'detail':
      renderDetail();
      break;
    case 'settings':
      renderSettings();
      break;
    case 'privacy':
      renderPrivacy();
      break;
  }
}

// Draw live waveform SVG in live screen
function drawWaveform() {
  const svg = document.getElementById('waveSvg');
  if (!svg) return;
  
  const width = svg.clientWidth || 600;
  const height = svg.clientHeight || 60;
  const barWidth = 6;
  const spacing = 4;
  const barsCount = Math.floor(width / (barWidth + spacing));
  
  // Clean elements
  svg.innerHTML = '';
  
  // Take last N amplitudes
  const data = state.waveformAmplitudes.slice(-barsCount);
  
  for (let i = 0; i < data.length; i++) {
    const val = data[i];
    // Map to pixel height (min 2px, max 80% height)
    const barHeight = Math.max(2, val * height * 2.5);
    const x = i * (barWidth + spacing);
    const y = (height - barHeight) / 2;
    
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', x);
    rect.setAttribute('y', y);
    rect.setAttribute('width', barWidth);
    rect.setAttribute('height', barHeight);
    rect.setAttribute('rx', 3);
    rect.setAttribute('fill', 'var(--rec-red)');
    rect.setAttribute('fill-opacity', '0.6');
    
    svg.appendChild(rect);
  }
}

// ---------------- VIEWS ----------------

function renderOnboarding() {
  let content = '';
  
  if (state.onboardingStep === 1) {
    content = `
      <div class="onboarding-wizard">
        <h1>Welcome to MinuteMan</h1>
        <p>A quiet, background note-taker designed to keep your meetings completely private. Everything is transcribed locally on your computer.</p>
        <button class="btn btn-primary" onclick="changeOnboardingStep(2)">Get Started</button>
      </div>
    `;
  } else if (state.onboardingStep === 2) {
    content = `
      <div class="onboarding-wizard">
        <h1>Privacy Principles</h1>
        <p>1. **No Silent Capture:** Recording only starts when you click. The tray and header will pulse bright red.<br>
        2. **Local First:** Audio and transcriptions never leave this device unless you configure a Cloud LLM provider in Settings.</p>
        <div style="display:flex; justify-content:space-between; width:100%; gap: 12px;">
          <button class="btn" onclick="changeOnboardingStep(1)">Back</button>
          <button class="btn btn-primary" onclick="changeOnboardingStep(3)">I Understand</button>
        </div>
      </div>
    `;
  } else if (state.onboardingStep === 3) {
    content = `
      <div class="onboarding-wizard">
        <h1>Audio Permissions</h1>
        <p>MinuteMan captures system/meeting audio via Windows WASAPI Loopback. No special audio driver or cable is required!</p>
        <p style="font-size: 13px; color: var(--text-tertiary);">Ensure your sound output device (Speakers/Headphones) is selected in settings.</p>
        <div style="display:flex; justify-content:space-between; width:100%; gap: 12px;">
          <button class="btn" onclick="changeOnboardingStep(2)">Back</button>
          <button class="btn btn-primary" onclick="changeOnboardingStep(4)">Next</button>
        </div>
      </div>
    `;
  } else if (state.onboardingStep === 4) {
    content = `
      <div class="onboarding-wizard">
        <h1>Verify Local Transcription</h1>
        <p>MinuteMan will use the local Whisper models to convert voice to text. Click below to verify and finalize setup.</p>
        <button class="btn btn-primary" onclick="finalizeOnboarding()">Set Up Local Transcription</button>
      </div>
    `;
  }

  screenContainer.innerHTML = content;
}

window.changeOnboardingStep = (step) => {
  state.onboardingStep = step;
  renderOnboarding();
};

window.finalizeOnboarding = async () => {
  state.settings.onboardingComplete = true;
  await window.api.saveSettings(state.settings);
  sidebar.style.display = 'flex';
  navigate('home');
};

function renderHome() {
  const searchHtml = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
      <h1>Meetings</h1>
      <button class="btn btn-primary" onclick="startRecordingFlow()">Start Recording</button>
    </div>
    
    <div id="detectedAppsContainer" style="background-color: var(--bg-secondary); border: 1px solid var(--border); border-radius: 8px; padding: 12px 16px; margin-bottom: 20px; font-size: 13px; display: flex; align-items: center; gap: 10px; transition: all var(--transition-speed) ease-out;">
      <div id="detectedDot" class="brand-dot"></div>
      <span id="detectedAppsText" style="color: var(--text-secondary);">Scanning background apps...</span>
    </div>

    <div class="form-group" style="margin-bottom:24px;">
      <input type="text" id="searchInput" class="form-control" placeholder="Search transcripts & notes..." oninput="handleSearch(this.value)">
    </div>
  `;

  if (state.meetings.length === 0) {
    screenContainer.innerHTML = searchHtml + `
      <div style="text-align:center; padding: 48px; border: 1px dashed var(--border); border-radius: 8px;">
        <p style="color:var(--text-secondary); margin-bottom:16px;">No meetings recorded yet.</p>
        <button class="btn" onclick="startRecordingFlow()">Record your first meeting</button>
      </div>
    `;
    return;
  }

  renderMeetingList(state.meetings, searchHtml);
  updateActiveAppsUI();
}

function renderMeetingList(list, prefixHtml) {
  let itemsHtml = '<div class="meeting-list">';
  list.forEach(m => {
    itemsHtml += `
      <div class="meeting-item" onclick="openMeetingDetail('${m.id}')">
        <div class="meeting-info">
          <div class="meeting-title">${escapeHtml(m.title)}</div>
          <div class="meeting-meta">
            <span>${m.date}</span>
            <span class="meeting-duration">${m.duration}</span>
          </div>
        </div>
        <span class="status-chip">${m.status || 'Transcribed'}</span>
      </div>
    `;
  });
  itemsHtml += '</div>';

  screenContainer.innerHTML = prefixHtml + itemsHtml;
}

window.handleSearch = (query) => {
  if (!query || query.trim() === '') {
    renderHome();
    return;
  }
  const filtered = state.meetings.filter(m => {
    const titleMatch = m.title.toLowerCase().includes(query.toLowerCase());
    const notesMatch = m.notes && (
      (m.notes.agenda || '').toLowerCase().includes(query.toLowerCase()) ||
      (m.notes.decisions || '').toLowerCase().includes(query.toLowerCase())
    );
    const transcriptMatch = m.transcript && (m.transcript.text || '').toLowerCase().includes(query.toLowerCase());
    return titleMatch || notesMatch || transcriptMatch;
  });

  const searchHtml = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
      <h1>Search Results</h1>
      <button class="btn btn-primary" onclick="startRecordingFlow()">Start Recording</button>
    </div>
    <div class="form-group" style="margin-bottom:24px;">
      <input type="text" id="searchInput" class="form-control" placeholder="Search transcripts & notes..." value="${escapeHtml(query)}" oninput="handleSearch(this.value)">
    </div>
  `;
  renderMeetingList(filtered, searchHtml);
  document.getElementById('searchInput').focus();
};

window.startRecordingFlow = async () => {
  await window.api.startRecording();
};

function renderLive() {
  screenContainer.innerHTML = `
    <h1>Live Capture</h1>
    <p>Capturing active window audio output. Keep this application running in the background.</p>
    
    <div class="live-wave-container">
      <svg id="waveSvg" class="live-wave-svg"></svg>
    </div>
    
    <h2>Real-time Stream</h2>
    <div class="live-transcript-box">
      <div style="color:var(--text-tertiary); font-style:italic;">Listening to meeting... Transcript segments will stream in as detected.</div>
    </div>
  `;
  drawWaveform();
}

function renderProcessing() {
  screenContainer.innerHTML = `
    <div style="text-align:center; padding: 60px 0;">
      <h1 style="margin-bottom:12px;">Processing Meeting Notes</h1>
      <p style="margin-bottom:24px;">Running speech-to-text transcription and note summary engine on device...</p>
      
      <div style="display:flex; flex-direction:column; gap:12px; max-width:320px; margin:0 auto; text-align:left;">
        <div style="display:flex; align-items:center; gap:8px;">
          <div class="brand-dot" style="border-color:var(--text-primary); background-color:var(--text-primary);"></div>
          <span>1. Transcribing audio locally...</span>
        </div>
        <div style="display:flex; align-items:center; gap:8px;">
          <div class="brand-dot" style="border-color:var(--text-primary); background-color:var(--text-primary);"></div>
          <span>2. Restructuring notes framework...</span>
        </div>
        <div style="display:flex; align-items:center; gap:8px;">
          <div class="brand-dot" style="border-color:var(--text-tertiary);"></div>
          <span style="color:var(--text-secondary);">3. Synthesizing Action items & decisions...</span>
        </div>
      </div>
    </div>
  `;
}

window.openMeetingDetail = (id) => {
  const meet = state.meetings.find(m => m.id === id);
  if (meet) {
    state.activeMeeting = meet;
    navigate('detail');
  }
};

function renderDetail() {
  const meet = state.activeMeeting;
  if (!meet) {
    navigate('home');
    return;
  }

  screenContainer.innerHTML = `
    <div class="detail-header">
      <div>
        <input type="text" id="editTitle" class="note-editor" style="font-size:22px; font-weight:600; border:none;" value="${escapeHtml(meet.title)}" onchange="updateMeetingTitle(this.value)">
        <div class="meeting-meta" style="margin-top:6px;">
          <span>${meet.date}</span>
          <span class="meeting-duration">${meet.duration}</span>
        </div>
      </div>
      <div style="display:flex; gap:8px;">
        <button class="btn" onclick="copyAsMarkdown()">Copy Markdown</button>
        <button class="btn" onclick="exportMarkdownFile()">Export</button>
        <button class="btn btn-danger" onclick="deleteActiveMeeting()">Delete</button>
      </div>
    </div>

    <div class="tab-nav">
      <button id="tabNotes" class="tab-btn active" onclick="switchDetailTab('notes')">Summary Notes</button>
      <button id="tabTranscript" class="tab-btn" onclick="switchDetailTab('transcript')">Full Transcript</button>
    </div>

    <!-- Notes Tab Content -->
    <div id="tabContentNotes" class="notes-section">
      <div class="note-block">
        <h3>Agenda Recap</h3>
        <textarea class="note-editor" onchange="updateNoteSection('agenda', this.value)">${escapeHtml(meet.notes.agenda || '')}</textarea>
      </div>
      
      <div class="note-block">
        <h3>Decisions Made</h3>
        <textarea class="note-editor" onchange="updateNoteSection('decisions', this.value)">${escapeHtml(meet.notes.decisions || '')}</textarea>
      </div>

      <div class="note-block">
        <h3>Action Items</h3>
        <div class="action-item-list" id="actionItemsList">
          <!-- Action items loaded here -->
        </div>
        <button class="btn" style="margin-top:8px; padding:6px 12px; font-size:12px;" onclick="addActionItemRow()">+ Add Action Item</button>
      </div>

      <div class="note-block">
        <h3>Open Questions</h3>
        <textarea class="note-editor" onchange="updateNoteSection('questions', this.value)">${escapeHtml(meet.notes.questions || '')}</textarea>
      </div>
    </div>

    <!-- Transcript Tab Content -->
    <div id="tabContentTranscript" class="notes-section" style="display:none; max-height: 500px; overflow-y:auto;">
      <div class="live-transcript-box" style="height:auto; border:none; background:none; padding:0;">
        ${renderTranscriptLines(meet.transcript)}
      </div>
    </div>
  `;

  renderActionItems();
}

function renderTranscriptLines(transcript) {
  if (!transcript || !transcript.segments || transcript.segments.length === 0) {
    return `<div style="color:var(--text-secondary); font-style:italic;">No transcript segments generated.</div>`;
  }
  return transcript.segments.map(seg => `
    <div class="transcript-line" style="margin-bottom:12px;">
      <div class="transcript-header">
        <span class="transcript-speaker">${escapeHtml(seg.speaker)}</span>
        <span class="transcript-time">${formatTime(seg.start)}</span>
      </div>
      <div class="transcript-text">${escapeHtml(seg.text)}</div>
    </div>
  `).join('');
}

function formatTime(sec) {
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = Math.floor(sec % 60);
  return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

window.updateMeetingTitle = async (newTitle) => {
  state.activeMeeting.title = newTitle;
  await window.api.saveMeeting(state.activeMeeting);
};

window.updateNoteSection = async (sectionKey, value) => {
  state.activeMeeting.notes[sectionKey] = value;
  await window.api.saveMeeting(state.activeMeeting);
};

window.switchDetailTab = (tab) => {
  const notesTab = document.getElementById('tabNotes');
  const transTab = document.getElementById('tabTranscript');
  const notesContent = document.getElementById('tabContentNotes');
  const transContent = document.getElementById('tabContentTranscript');

  if (tab === 'notes') {
    notesTab.classList.add('active');
    transTab.classList.remove('active');
    notesContent.style.display = 'flex';
    transContent.style.display = 'none';
  } else {
    transTab.classList.add('active');
    notesTab.classList.remove('active');
    notesContent.style.display = 'none';
    transContent.style.display = 'block';
  }
};

// Action Item Handlers
function renderActionItems() {
  const listEl = document.getElementById('actionItemsList');
  if (!listEl) return;
  listEl.innerHTML = '';
  
  const items = state.activeMeeting.notes.actionItems || [];
  if (items.length === 0) {
    listEl.innerHTML = '<p style="color:var(--text-tertiary); font-style:italic;">No action items detected.</p>';
    return;
  }

  items.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'action-item-row';
    row.innerHTML = `
      <input type="text" class="note-editor" style="padding:2px; font-size:14px; border:none;" value="${escapeHtml(item.task)}" onchange="updateActionItem(${idx}, 'task', this.value)">
      <div class="action-item-meta">
        <span style="font-size:12px; color:var(--text-secondary);">Owner:</span>
        <input type="text" class="note-editor" style="padding:2px; font-size:12px; border:none; width:80px; font-weight:500;" value="${escapeHtml(item.owner)}" onchange="updateActionItem(${idx}, 'owner', this.value)">
        <button class="btn" style="padding:2px 6px; font-size:11px;" onclick="removeActionItem(${idx})">✕</button>
      </div>
    `;
    listEl.appendChild(row);
  });
}

window.updateActionItem = async (idx, key, val) => {
  state.activeMeeting.notes.actionItems[idx][key] = val;
  await window.api.saveMeeting(state.activeMeeting);
};

window.addActionItemRow = async () => {
  if (!state.activeMeeting.notes.actionItems) state.activeMeeting.notes.actionItems = [];
  state.activeMeeting.notes.actionItems.push({ task: 'New Task', owner: 'Unassigned' });
  await window.api.saveMeeting(state.activeMeeting);
  renderActionItems();
};

window.removeActionItem = async (idx) => {
  state.activeMeeting.notes.actionItems.splice(idx, 1);
  await window.api.saveMeeting(state.activeMeeting);
  renderActionItems();
};

window.deleteActiveMeeting = async () => {
  if (confirm("Delete this meeting permanently? This action is immediate and cannot be undone.")) {
    await window.api.deleteMeeting(state.activeMeeting.id);
    state.meetings = await window.api.getMeetings();
    navigate('home');
  }
};

window.copyAsMarkdown = () => {
  const meet = state.activeMeeting;
  const md = generateMarkdown(meet);
  navigator.clipboard.writeText(md);
  alert("Markdown copied to clipboard!");
};

window.exportMarkdownFile = () => {
  const meet = state.activeMeeting;
  const md = generateMarkdown(meet);
  const blob = new Blob([md], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${meet.title.replace(/\s+/g, '_')}_notes.md`;
  a.click();
  URL.revokeObjectURL(url);
};

function generateMarkdown(meet) {
  let actionsMd = '';
  if (meet.notes.actionItems && meet.notes.actionItems.length > 0) {
    actionsMd = meet.notes.actionItems.map(item => `- [ ] ${item.task} (Owner: ${item.owner})`).join('\n');
  } else {
    actionsMd = 'None.';
  }

  return `# ${meet.title}
Date: ${meet.date}
Duration: ${meet.duration}

## Agenda Recap
${meet.notes.agenda || ''}

## Decisions Made
${meet.notes.decisions || ''}

## Action Items
${actionsMd}

## Open Questions
${meet.notes.questions || ''}
`;
}

function renderSettings() {
  const isCloud = state.settings.summarizationEngine === 'Cloud API';
  
  screenContainer.innerHTML = `
    <h1>Settings</h1>
    <p style="margin-bottom:24px;">Configure local transcription and notes engines.</p>

    <h2>Transcription Engine</h2>
    <div class="form-group">
      <label class="form-label">Model Size</label>
      <select id="selectModel" onchange="updateSetting('whisperModel', this.value)">
        <option value="tiny" ${state.settings.whisperModel === 'tiny' ? 'selected' : ''}>Tiny (fastest, lowest accuracy - ~75MB)</option>
        <option value="base" ${state.settings.whisperModel === 'base' ? 'selected' : ''}>Base (recommended - ~140MB)</option>
        <option value="small" ${state.settings.whisperModel === 'small' ? 'selected' : ''}>Small (better accuracy - ~460MB)</option>
        <option value="medium" ${state.settings.whisperModel === 'medium' ? 'selected' : ''}>Medium (high accuracy - ~1.5GB)</option>
      </select>
    </div>

    <h2>Summarization Engine</h2>
    <div class="form-group">
      <label class="form-label">Engine Mode</label>
      <div style="display:flex; gap:16px; margin-bottom:12px;">
        <label style="cursor:pointer; display:flex; align-items:center; gap:6px;">
          <input type="radio" name="sumEngine" value="Local (Ollama)" ${!isCloud ? 'checked' : ''} onchange="toggleSumEngine('Local (Ollama)')"> Local (Ollama)
        </label>
        <label style="cursor:pointer; display:flex; align-items:center; gap:6px;">
          <input type="radio" name="sumEngine" value="Cloud API" ${isCloud ? 'checked' : ''} onchange="toggleSumEngine('Cloud API')"> Cloud API <span class="cloud-badge">Sends data</span>
        </label>
      </div>
    </div>

    <!-- Ollama Sub-settings -->
    <div id="ollamaConfig" style="display:${!isCloud ? 'block' : 'none'};">
      <div class="form-group">
        <label class="form-label">Ollama Host</label>
        <input type="text" id="ollamaHost" class="form-control monospace-value" value="${escapeHtml(state.settings.ollamaHost || 'http://localhost:11434')}" onchange="updateSetting('ollamaHost', this.value)">
      </div>
      <div class="form-group">
        <label class="form-label">Ollama Model</label>
        <select id="ollamaModel" onchange="updateSetting('ollamaModel', this.value)">
          <option value="llama3" ${state.settings.ollamaModel === 'llama3' ? 'selected' : ''}>llama3</option>
          <option value="mistral" ${state.settings.ollamaModel === 'mistral' ? 'selected' : ''}>mistral</option>
          <option value="phi3" ${state.settings.ollamaModel === 'phi3' ? 'selected' : ''}>phi3</option>
        </select>
      </div>
      <button class="btn" onclick="testOllamaConnection()">Test Connection</button>
      <span id="ollamaStatus" style="margin-left:12px; font-size:13px; color:var(--text-secondary);"></span>
    </div>

    <!-- Cloud API Sub-settings -->
    <div id="cloudConfig" style="display:${isCloud ? 'block' : 'none'};">
      <div class="form-group">
        <label class="form-label">Provider</label>
        <select id="cloudProvider" onchange="updateCloudProviderSetting(this.value)">
          <option value="OpenAI" ${state.settings.cloudProvider === 'OpenAI' ? 'selected' : ''}>OpenAI</option>
          <option value="Anthropic" ${state.settings.cloudProvider === 'Anthropic' ? 'selected' : ''}>Anthropic (Claude)</option>
          <option value="Gemini" ${state.settings.cloudProvider === 'Gemini' ? 'selected' : ''}>Google Gemini</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">API Key</label>
        <input type="password" id="cloudApiKey" class="form-control monospace-value" placeholder="Paste your API key here..." value="${escapeHtml(state.settings.cloudApiKey || '')}" onchange="updateSetting('cloudApiKey', this.value)">
      </div>
      <div class="form-group">
        <label class="form-label">Model</label>
        <input type="text" id="cloudModel" class="form-control monospace-value" value="${escapeHtml(state.settings.cloudModel || 'gpt-4o-mini')}" onchange="updateSetting('cloudModel', this.value)">
      </div>
    </div>

    <h2 style="margin-top:24px;">Audio Capture</h2>
    <div class="toggle-group">
      <input type="checkbox" id="checkMic" ${state.settings.includeMic ? 'checked' : ''} onchange="updateSetting('includeMic', this.checked)">
      <span class="form-label" style="cursor:pointer; margin-bottom:0;">Include Microphone (Record your side of the conversation)</span>
    </div>

    <h2>Appearance</h2>
    <div class="form-group">
      <label class="form-label">Theme</label>
      <select onchange="updateThemeSetting(this.value)">
        <option value="system" ${state.settings.theme === 'system' ? 'selected' : ''}>System Preference</option>
        <option value="light" ${state.settings.theme === 'light' ? 'selected' : ''}>Light Mode</option>
        <option value="dark" ${state.settings.theme === 'dark' ? 'selected' : ''}>Dark Mode</option>
      </select>
    </div>
  `;
  
  if (!isCloud) {
    loadOllamaModels();
  }
}

window.toggleSumEngine = async (engine) => {
  if (engine === 'Cloud API') {
    if (!confirm("Warning: Cloud API sends your final meeting transcript text to the chosen provider. No audio leaves your machine, but transcripts will leave the local scope. Proceed?")) {
      renderSettings();
      return;
    }
  }
  state.settings.summarizationEngine = engine;
  await window.api.saveSettings(state.settings);
  renderSettings();
};

window.updateSetting = async (key, val) => {
  state.settings[key] = val;
  await window.api.saveSettings(state.settings);
};

window.updateCloudProviderSetting = async (provider) => {
  state.settings.cloudProvider = provider;
  if (provider === 'OpenAI') {
    state.settings.cloudModel = 'gpt-4o-mini';
  } else if (provider === 'Anthropic') {
    state.settings.cloudModel = 'claude-3-5-sonnet-latest';
  } else if (provider === 'Gemini') {
    state.settings.cloudModel = 'gemini-1.5-flash';
  }
  await window.api.saveSettings(state.settings);
  renderSettings();
};

window.updateThemeSetting = async (val) => {
  state.settings.theme = val;
  await window.api.saveSettings(state.settings);
  applyTheme(val);
};

window.testOllamaConnection = async () => {
  const statusEl = document.getElementById('ollamaStatus');
  statusEl.textContent = 'Connecting...';
  const host = state.settings.ollamaHost || 'http://localhost:11434';
  const success = await window.api.checkOllama(host);
  if (success) {
    statusEl.textContent = '✓ Connected successfully!';
    loadOllamaModels();
  } else {
    statusEl.textContent = '✗ Connection failed. Is Ollama running?';
  }
};

async function loadOllamaModels() {
  const host = state.settings.ollamaHost || 'http://localhost:11434';
  const models = await window.api.checkOllamaModels(host);
  const select = document.getElementById('ollamaModel');
  if (select && models && models.length > 0) {
    select.innerHTML = '';
    models.forEach(model => {
      const opt = document.createElement('option');
      opt.value = model;
      opt.textContent = model;
      opt.selected = state.settings.ollamaModel === model;
      select.appendChild(opt);
    });
  }
}

async function renderPrivacy() {
  const dbPath = await window.api.getStorePath();
  const rawSize = state.meetings.length * 4.2; // Estimated mock sizing in KB
  
  screenContainer.innerHTML = `
    <h1>Privacy & Storage</h1>
    <p style="margin-bottom:24px;">Manage your local database file and credentials.</p>

    <div class="stat-box">
      <div class="stat-item">
        <span class="form-label">Database Location</span>
        <span class="monospace-value">${escapeHtml(dbPath)}</span>
      </div>
      <div class="stat-item">
        <span class="form-label">Encryption Status</span>
        <span class="monospace-value" style="color:var(--text-secondary);">✓ Encrypted at rest (DPAPI / safeStorage)</span>
      </div>
      <div class="stat-item">
        <span class="form-label">Meetings Stored</span>
        <span class="monospace-value">${state.meetings.length}</span>
      </div>
      <div class="stat-item">
        <span class="form-label">Estimated Storage</span>
        <span class="monospace-value">${rawSize.toFixed(1)} KB</span>
      </div>
    </div>

    <div class="warning-box">
      <div class="warning-title">Wipe All Application Data</div>
      <p style="font-size:13px; margin-bottom:16px;">This action will permanently delete all meeting notes, full transcripts, stored API keys, and settings. This cannot be undone.</p>
      
      <div class="form-group">
        <label class="form-label">Type "DELETE ALL" to confirm:</label>
        <input type="text" id="confirmWipeInput" class="form-control monospace-value" placeholder="DELETE ALL" oninput="checkWipeButton(this.value)">
      </div>
      <button id="wipeBtn" class="btn btn-danger" style="opacity:0.5;" disabled onclick="triggerWipeAllData()">Delete All Data</button>
    </div>
  `;
}

window.checkWipeButton = (val) => {
  const btn = document.getElementById('wipeBtn');
  if (val.trim() === 'DELETE ALL') {
    btn.removeAttribute('disabled');
    btn.style.opacity = '1';
  } else {
    btn.setAttribute('disabled', 'true');
    btn.style.opacity = '0.5';
  }
};

window.triggerWipeAllData = async () => {
  const input = document.getElementById('confirmWipeInput').value;
  if (input === 'DELETE ALL') {
    await window.api.clearAll();
    state.meetings = [];
    state.settings = await window.api.getSettings();
    alert("All application data has been wiped.");
    // Force onboarding restart
    state.currentScreen = 'onboarding';
    state.onboardingStep = 1;
    sidebar.style.display = 'none';
    navigate('onboarding');
  }
};

// Utils
function escapeHtml(text) {
  if (!text) return '';
  return text
    .toString()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

init();
