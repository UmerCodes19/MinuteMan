<div align="center">
  <h1>🎙️ MinuteMan — Private Meeting Note-Taker</h1>

  **A quiet, local-first desktop agent that captures meeting audio, transcribes it on-device with Whisper, and generates structured notes via Ollama — nothing leaves your computer unless you opt in.**

  ![Electron](https://img.shields.io/badge/Electron-31-1F2937?style=for-the-badge&logo=electron&logoColor=white)
  ![Python](https://img.shields.io/badge/Python-Sidecar-374151?style=for-the-badge&logo=python&logoColor=white)
  ![Whisper](https://img.shields.io/badge/Whisper-Local_STT-B91C1C?style=for-the-badge)
  ![License](https://img.shields.io/badge/License-MIT-4B5563?style=for-the-badge)

  <p>
    <a href="#-what-is-minuteman">Overview</a> &bull;
    <a href="#-core-pillars--features">Privacy &amp; Features</a> &bull;
    <a href="#%EF%B8%8F-architecture--tech-stack">Architecture</a> &bull;
    <a href="#-getting-started">Getting Started</a> &bull;
    <a href="#-license">License</a>
  </p>
</div>

---

## 📖 What is MinuteMan?

**MinuteMan** is a privacy-first desktop meeting assistant built with Electron and a Python audio/transcription sidecar. It records system audio directly from your machine, transcribes speech locally with `openai-whisper`, and summarizes Agenda Recaps, Decisions, and Action Items using **Ollama**.

---

## ✨ Core Pillars & Features

### 1. Strict Privacy Model
- **No Silent Capture:** Recording only starts on explicit user action (in-app button or system tray menu).
- **Local by Default:** Transcription runs on-device via Whisper; summarization runs locally via Ollama unless you explicitly opt in to a cloud provider.
- **Encrypted at Rest:** Notes, transcripts, and API keys are encrypted locally using Electron's `safeStorage` API (DPAPI on Windows, Keychain on macOS).
- **User-Owned Deletion:** Immediate per-meeting deletion plus a confirmation-gated "Delete All Data" wipe.
- **Zero Content Telemetry:** Meeting titles, transcripts, and notes never leave your device.

### 2. Zero-Port Sidecar Architecture
- **stdin/stdout JSON Lines:** Electron spawns `engine/engine.py` and communicates over standard I/O—avoiding open local network ports and firewall prompts.
- **Live Waveform Feedback:** Streams real-time amplitude stats from the Python audio capture loop to the desktop UI.

### 3. Cross-Platform Audio Capture
- **Windows (Primary):** Uses **Windows WASAPI Loopback** via `sounddevice` to record system audio directly from your default output device—no virtual cables required. Optional mic inclusion is available in Settings.
- **macOS:** Supports ScreenCaptureKit / Screen Recording permissions or [BlackHole](https://github.com/ExistentialAudio/BlackHole) Multi-Output routing.
- **Linux:** Captures monitor outputs via PulseAudio or PipeWire (`pipewire-pulse`).

### 4. Graceful Local AI Setup
- **Whisper Fallback:** Loads local `openai-whisper`; if not installed, degrades gracefully to a simulated mock transcription mode so you can test the UI immediately.
- **Ollama Summarizer:** Connects to `http://localhost:11434` (e.g. `llama3`) for offline meeting summaries.

---

## 🏗️ Architecture & Tech Stack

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

### Tech Stack
- **Desktop Shell:** Electron 31, `safeStorage`, OS Tray & IPC
- **Frontend:** Vanilla HTML, CSS, JavaScript
- **Audio & Transcription:** Python 3.8+, `sounddevice`, `soundfile`, `numpy`, `openai-whisper`
- **Summarization:** Ollama (local default) or explicit opt-in cloud API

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

## 🚀 Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) (v18+)
- [Python](https://www.python.org/) (3.8+) with `pip`

### Installation & Run
1. **Clone the repository:**
   ```powershell
   git clone https://github.com/UmerCodes19/MinuteMan.git
   cd MinuteMan
   ```
2. **Install dependencies:**
   ```powershell
   npm install
   pip install -r engine/requirements.txt
   ```
3. **Optional — Install local Whisper:**
   ```powershell
   pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cpu
   pip install openai-whisper
   ```
4. **Optional — Set up Ollama:**
   ```powershell
   ollama pull llama3
   ```
5. **Launch MinuteMan:**
   ```powershell
   npm start
   ```

---

## 📜 License

Distributed under the **MIT License** as declared in [package.json](package.json).
