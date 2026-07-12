# MinuteMan — Private Meeting Note-Taker

MinuteMan is a quiet, local-first background agent that listens to meetings on your machine, transcribes them locally, and hands you clean, structured notes afterward — nothing leaves your computer unless you explicitly choose to.

---

## 1. Privacy Model (Headline Principles)

1. **No Silent Capture:** Recording ONLY starts on explicit user action (button click in-app or selecting "Start Recording" in the system tray menu). MinuteMan is structurally incapable of recording in the background without active visual cues.
2. **Local by Default:** Speech-to-text transcription runs entirely on-device (via local OpenAI Whisper models). Note summarization runs locally using Ollama unless you explicitly opt-in to a cloud API provider.
3. **Encrypted at Rest:** Meeting notes, transcripts, and credentials (like API keys) are stored encrypted on disk using Electron's native `safeStorage` API (which uses DPAPI on Windows and Keychain on macOS).
4. **User-Owned Deletion:** Immediate, irreversible data wiping. Per-meeting delete is standard, and a "Delete All Data" control requires typing a confirmation phrase to prevent accidental wipes.
5. **No Telemetry on Content:** We collect zero content telemetry. Meeting titles, notes, and transcript data never leave your device.
6. **No Silent Defaults:** Cloud engines require explicit confirmation detailing what text data will leave your device.

---

## 2. Architecture

```
                    ┌────────────────────────┐
                    │  Electron Application  │
                    │   (Window & OS Tray)   │
                    └───────────┬────────────┘
                                │ (stdpiped JSON)
                                ▼
                    ┌────────────────────────┐
                    │ Python Sidecar Engine  │
                    │  (engine/engine.py)    │
                    └───────────┬────────────┘
                                │
          ┌─────────────────────┴─────────────────────┐
          ▼                                           ▼
┌──────────────────┐                        ┌──────────────────┐
│  WASAPI Loopback │                        │  Local Whisper   │
│  (System Audio)  │                        │  Transcription   │
└──────────────────┘                        └──────────────────┘
```

- **Shell:** Electron manages native window frames, OS tray interactions, and DPAPI encrypted local storage.
- **Engine Sidecar:** A Python process launched by Electron. It captures loopback audio (system sound) via Windows WASAPI, streams real-time amplitude/waveform stats back to Electron, and invokes local Whisper transcription when recording completes.
- **Communication:** Main process and Python sidecar communicate over standard input/output using a JSON line protocol. This avoids opening network ports, preventing firewall prompts and local port sniffing.

---

## 3. OS-Specific Audio Capture Setup

### Windows (Primary Platform)
MinuteMan uses Windows WASAPI Loopback capture. This records system sound directly from your default output device (e.g., Speakers or Headsets) without needing virtual cable drivers.
- **Permissions:** None required. WASAPI loopback works out of the box.
- **Mic Inclusion:** Optional toggle in Settings. If enabled, it captures both system output and default mic inputs.

### macOS
Modern macOS requires explicit permissions for capturing audio.
1. **Permissions:** You must grant **Screen Recording** permissions in *System Settings > Privacy & Security > Screen Recording* even for audio-only loopback.
2. **Audio Capture Driver:** If not using macOS ScreenCaptureKit, install [BlackHole](https://github.com/ExistentialAudio/BlackHole) (a virtual audio loopback driver). Create a Multi-Output Device in Audio MIDI Setup containing both your default output speaker and BlackHole, then select BlackHole as the audio device in MinuteMan.

### Linux
Linux systems capture monitor outputs using PulseAudio or PipeWire.
1. **PulseAudio:** The Python engine automatically queries monitor devices (e.g., `alsa_output.pci-...monitor`).
2. **PipeWire:** Ensure `pipewire-pulse` is running to redirect monitor capture to the ALSA input bridge.

---

## 4. Local Model Setup

### Local Whisper Transcription
By default, the Python sidecar tries to load local `openai-whisper`.
- If missing, it degrades gracefully to a simulated capture/mock transcription so you can test the UI and workflows immediately.
- To use local Whisper, install PyTorch and Whisper in your Python environment:
  ```powershell
  pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cpu
  pip install openai-whisper
  ```

### Local Summarizer (Ollama)
To synthesize Agenda Recap, Decisions, and Action Items without sending data to the cloud, run Ollama locally.
1. Download and install [Ollama](https://ollama.com).
2. Pull your preferred model in the terminal (e.g., Llama 3):
   ```powershell
   ollama pull llama3
   ```
3. Ensure Ollama is running (`http://localhost:11434`).
4. Go to MinuteMan Settings, select **Local (Ollama)**, click **Test Connection** to automatically detect pulled models, and select Llama 3.

---

## 5. Development & Run Instructions

### Prerequisites
- Node.js (v18+)
- Python (3.8+) with `pip`

### Step 1: Install dependencies
```powershell
# Install Electron dependencies
npm install

# Install Python sidecar requirements
pip install -r engine/requirements.txt
```

### Step 2: Run in Development Mode
```powershell
npm start
```
This launches the Electron app and automatically starts the background Python sidecar process.

---

## 6. Build and Packaging
To package MinuteMan as a production executable:
```powershell
npm run package
```
*(Make sure to compile or bundle the Python sidecar executable using PyInstaller if distributing as a single standalone executable package).*
