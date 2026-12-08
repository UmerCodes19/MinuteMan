# MinuteMan — Private Meeting Note-Taker

**A local-first desktop agent that captures meeting audio, transcribes it on-device with Whisper, and generates structured notes via Ollama—without data leaving your machine unless you opt in.**

Electron 31 &middot; Python &middot; Whisper &middot; Ollama &middot; MIT

---

## Privacy Model

1. **No Silent Capture**: Recording starts only on explicit user action (in-app button or system tray menu).
2. **Local by Default**: Speech-to-text runs on-device via local `openai-whisper` models; note summarization runs locally via **Ollama** unless you explicitly choose a cloud provider.
3. **Encrypted at Rest**: Notes, transcripts, and API keys are encrypted locally using Electron's `safeStorage` API (DPAPI on Windows, Keychain on macOS).
4. **User-Owned Deletion**: Supports immediate per-meeting deletion and a confirmation-gated "Delete All Data" wipe.
5. **Zero Content Telemetry**: Meeting titles, transcripts, and notes never leave your device.
6. **Explicit Cloud Opt-In**: Cloud providers require explicit confirmation detailing what text will be sent.

---

## Architecture

Electron manages the desktop window, OS tray, and encrypted local storage, spawning `engine/engine.py` as a Python sidecar. Communication runs over **stdin/stdout JSON lines**—avoiding open local network ports and firewall prompts.

```mermaid
flowchart LR
    subgraph Renderer["Frontend (app/)"]
        UI["HTML / CSS / JS UI"]
    end

    subgraph Electron["Electron Main (electron/)"]
        Main["main.js & Tray"]
        Preload["preload.js (Context Bridge)"]
        Store["store.js (safeStorage)"]
    end

    subgraph Sidecar["Python Sidecar (engine/engine.py)"]
        Audio["sounddevice (WASAPI / Loopback)"]
        Whisper["openai-whisper (Local STT)"]
    end

    Ollama["Ollama / Opt-in Cloud LLM"]

    UI <--> Preload
    Preload <--> Main
    Main --> Store
    Main <-->|"stdin / stdout JSON"| Audio
    Audio --> Whisper
    Main -->|"Transcript"| Ollama
```

### Project Structure

```text
MinuteMan/
├── app/
│   ├── index.html          # Application UI
│   ├── app.js              # Renderer logic
│   └── style.css           # Application styles
├── electron/
│   ├── main.js             # BrowserWindow, OS Tray, Python sidecar lifecycle
│   ├── preload.js          # Context-isolated IPC bridge
│   ├── store.js            # Encrypted persistence via Electron safeStorage
│   └── icon-idle.png       # Tray / app icons
├── engine/
│   ├── engine.py           # Loopback audio capture & Whisper transcription
│   └── requirements.txt    # Python sidecar dependencies
└── package.json
```

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Desktop Shell** | Electron 31, `safeStorage`, OS Tray & IPC |
| **Frontend** | Vanilla HTML, CSS, JavaScript |
| **Audio & Transcription** | Python 3.8+, `sounddevice`, `soundfile`, `numpy`, `openai-whisper` |
| **Summarization** | Ollama (local default) or explicit opt-in cloud API |

---

## OS-Specific Audio Capture Setup

### Windows (Primary Platform)
Uses **Windows WASAPI Loopback** via `sounddevice` to record system output directly from your default speakers or headset—no virtual audio cable required. An optional mic-inclusion toggle is available in Settings.

### macOS
- Grant **Screen Recording** permission in *System Settings > Privacy & Security > Screen Recording*.
- Install [BlackHole](https://github.com/ExistentialAudio/BlackHole) if not using ScreenCaptureKit, create a Multi-Output Device in Audio MIDI Setup, and select it in MinuteMan.

### Linux
- **PulseAudio**: The Python engine queries monitor devices automatically (e.g., `alsa_output.pci-...monitor`).
- **PipeWire**: Ensure `pipewire-pulse` is running so monitor capture is exposed to ALSA/PulseAudio.

---

## Local Model Setup

### Local Whisper Transcription
By default, `engine/engine.py` loads local `openai-whisper` (if missing, it falls back to a simulated/mock transcription mode so the UI can still be tested):

```powershell
pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cpu
pip install openai-whisper
```

### Local Summarizer (Ollama)
1. Install [Ollama](https://ollama.com) and pull a model (e.g., Llama 3):
   ```powershell
   ollama pull llama3
   ```
2. Ensure Ollama is running at `http://localhost:11434`.
3. In MinuteMan **Settings**, select **Local (Ollama)**, click **Test Connection**, and choose your model.

---

## Getting Started

### Prerequisites

- **Node.js** (v18+)
- **Python** (3.8+) with `pip`

### Installation & Run

```powershell
git clone https://github.com/UmerCodes19/MinuteMan.git
cd MinuteMan

# Install Electron dependencies
npm install

# Install Python sidecar dependencies
pip install -r engine/requirements.txt

# Launch MinuteMan (starts Electron + Python sidecar)
npm start
```

---

## License

MIT (as declared in [package.json](package.json)).
