<div align="center">
  <h1>MinuteMan</h1>

  **A quiet, local-first desktop meeting note-taker — capturing system audio, transcribing on-device with Whisper, and summarizing locally via Ollama.**

  ![Electron](https://img.shields.io/badge/Electron-31-1F2937?style=for-the-badge&logo=electron&logoColor=white)
  ![Python](https://img.shields.io/badge/Python-Sidecar-374151?style=for-the-badge&logo=python&logoColor=white)
  ![Whisper](https://img.shields.io/badge/Whisper-Local_STT-B91C1C?style=for-the-badge)
  ![License](https://img.shields.io/badge/License-MIT-4B5563?style=for-the-badge)

  <p>
    <a href="#privacy-guarantees">Privacy</a> &bull;
    <a href="#zero-port-sidecar">Architecture</a> &bull;
    <a href="#audio-capture-by-platform">Audio Setup</a> &bull;
    <a href="#local-models-whisper--ollama">Local Models</a> &bull;
    <a href="#setup">Setup</a>
  </p>
</div>

---

## Privacy Guarantees

1. **No Silent Capture:** Recording only starts on explicit user action (in-app button or system tray menu).
2. **Local by Default:** Transcription runs on-device via `openai-whisper`; summarization runs locally via **Ollama** unless you explicitly opt in to a cloud provider.
3. **Encrypted at Rest:** Notes, transcripts, and API keys are encrypted locally using Electron's `safeStorage` API (DPAPI on Windows, Keychain on macOS).
4. **User-Owned Deletion:** Immediate per-meeting delete plus a confirmation-gated "Delete All Data" wipe.
5. **Zero Content Telemetry:** Meeting titles, transcripts, and notes never leave your machine.

---

## Zero-Port Sidecar

Electron manages the window, OS tray, and encrypted local store, spawning `engine/engine.py` over **stdin/stdout JSON lines**—avoiding open local network ports and firewall prompts.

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

- **Desktop & Storage:** Electron 31, `safeStorage`, OS Tray & IPC (`electron/main.js`, `preload.js`, `store.js`)
- **Audio & STT:** Python 3.8+, `sounddevice`, `soundfile`, `numpy`, `openai-whisper` (`engine/engine.py`)
- **UI:** Vanilla HTML, CSS, JavaScript (`app/`)

---

## Audio Capture by Platform

- **Windows (Primary):** Uses **Windows WASAPI Loopback** via `sounddevice` to capture system output directly from your default speakers or headset—no virtual audio cables needed. Optional mic inclusion can be toggled in Settings.
- **macOS:** Grant **Screen Recording** permission in *System Settings > Privacy & Security > Screen Recording*, or route audio through [BlackHole](https://github.com/ExistentialAudio/BlackHole) via a Multi-Output Device.
- **Linux:** Queries monitor outputs automatically on PulseAudio or PipeWire (`pipewire-pulse`).

---

## Local Models (Whisper & Ollama)

- **Whisper:** `engine/engine.py` loads local `openai-whisper` (if absent, it falls back to a mock transcription mode so you can still test the UI):
  ```powershell
  pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cpu
  pip install openai-whisper
  ```
- **Ollama:** Install [Ollama](https://ollama.com), pull a model (`ollama pull llama3`), and select **Local (Ollama)** in MinuteMan Settings (`http://localhost:11434`).

---

## Setup

**Prerequisites:** [Node.js](https://nodejs.org/) (v18+) and [Python](https://www.python.org/) (3.8+) with `pip`.

```powershell
git clone https://github.com/UmerCodes19/MinuteMan.git
cd MinuteMan
npm install
pip install -r engine/requirements.txt
npm start
```

Distributed under the **MIT License** ([package.json](package.json)).
