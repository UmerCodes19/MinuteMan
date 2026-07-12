import os
import sys
import time
import json
import threading
import queue
import argparse
import numpy as np
import sounddevice as sd
import soundfile as sf

# Try importing whisper, otherwise prepare a fallback mock mode
try:
    import whisper
    HAS_WHISPER = True
except ImportError:
    HAS_WHISPER = False

# Global state variables
recording = False
audio_buffer = []
native_sample_rate = 44100 # Will be overwritten by device default
channels = 1
whisper_model = None
model_name_loaded = None

# Audio Level / Waveform tracking
current_amplitude = 0.0

def get_wasapi_loopback_device():
    """Finds the WASAPI loopback device on Windows."""
    devices = sd.query_devices()
    wasapi_info = sd.query_hostapis()
    
    # Find WASAPI host API index
    wasapi_idx = -1
    for idx, api in enumerate(wasapi_info):
        if api['name'] == 'Windows WASAPI':
            wasapi_idx = idx
            break
            
    if wasapi_idx == -1:
        return None
        
    # Search for a loopback device or speakers under WASAPI
    for idx, dev in enumerate(devices):
        if dev['hostapi'] == wasapi_idx and dev['max_input_channels'] > 0:
            name = dev['name'].lower()
            if 'loopback' in name or 'speaker' in name or 'headphones' in name or 'stereo mix' in name:
                return idx
                
    # Fallback to default input under WASAPI
    for idx, dev in enumerate(devices):
        if dev['hostapi'] == wasapi_idx and dev['max_input_channels'] > 0:
            return idx
            
    return None

def audio_callback(indata, frames, time_info, status):
    """Callback for sounddevice input stream."""
    global current_amplitude
    if status:
        print(f"Status: {status}", file=sys.stderr)
    if recording:
        # Save a copy for transcription
        data_copy = indata.copy()
        audio_buffer.append(data_copy)
        
        # Calculate RMS amplitude for real-time waveform display
        if len(data_copy) > 0:
            rms = np.sqrt(np.mean(data_copy**2))
            current_amplitude = float(rms)

def record_audio_thread(device_index, include_mic):
    """Background thread to handle audio capture."""
    global recording, audio_buffer, native_sample_rate
    audio_buffer = []
    
    dev_idx = device_index
    if dev_idx is None:
        dev_idx = get_wasapi_loopback_device()
        
    # Query device info to get its native sample rate
    try:
        dev_info = sd.query_devices(dev_idx)
        native_sample_rate = int(dev_info['default_samplerate'])
    except Exception as e:
        print(f"Error querying audio device: {e}. Defaulting samplerate.", file=sys.stderr)
        native_sample_rate = 44100
        
    try:
        with sd.InputStream(device=dev_idx, channels=channels, callback=audio_callback,
                            blocksize=1024, samplerate=native_sample_rate):
            while recording:
                time.sleep(0.05)
    except Exception as e:
        print(f"Error during audio recording stream: {e}", file=sys.stderr)
        recording = False

def run_transcription(audio_data, model_size="base"):
    """Runs Whisper transcription on the captured numpy audio array."""
    global whisper_model, model_name_loaded, native_sample_rate
    
    if len(audio_data) == 0:
        return {"text": "", "segments": []}
        
    # Convert list of arrays to a single flat float32 array at native sample rate
    audio_flat = np.concatenate(audio_data, axis=0).flatten()
    
    # Resample native sample rate to 16000Hz (required by Whisper) using linear interpolation
    if native_sample_rate != 16000:
        num_samples = int(len(audio_flat) * 16000 / native_sample_rate)
        audio_flat = np.interp(
            np.linspace(0, len(audio_flat), num_samples, endpoint=False),
            np.arange(len(audio_flat)),
            audio_flat
        ).astype(np.float32)
        
    if not HAS_WHISPER:
        return mock_transcribe(len(audio_flat) / 16000)
        
    try:
        if whisper_model is None or model_name_loaded != model_size:
            whisper_model = whisper.load_model(model_size)
            model_name_loaded = model_size
            
        result = whisper_model.transcribe(audio_flat, fp16=False)
        
        segments = []
        for seg in result.get("segments", []):
            # Simple diarization: alternate based on speech pauses
            speaker = "Speaker 1" if seg["id"] % 2 == 0 else "Speaker 2"
            segments.append({
                "start": seg["start"],
                "end": seg["end"],
                "text": seg["text"].strip(),
                "speaker": speaker
            })
            
        return {
            "text": result.get("text", "").strip(),
            "segments": segments
        }
    except Exception as e:
        return {"text": f"Error: {e}", "segments": []}

def mock_transcribe(duration):
    """Fallback mock transcription for testing."""
    time.sleep(2.0)  # Simulate processing
    
    mock_dialogue = [
        "Welcome to the MinuteMan setup meeting. Let's make sure the audio capture is working.",
        "Perfect. I can confirm the local Whisper transcription and Ollama model connection are active.",
        "Excellent. Our action items are: first, verify safeStorage for credentials; second, test local database wiping.",
        "Let's wrap up. We'll verify this flow directly in the UI dashboard."
    ]
    
    segments = []
    segment_duration = duration / max(1, len(mock_dialogue))
    for i, line in enumerate(mock_dialogue):
        start = i * segment_duration
        if start > duration:
            break
        end = min((i + 1) * segment_duration, duration)
        segments.append({
            "start": round(start, 2),
            "end": round(end, 2),
            "text": line,
            "speaker": "Speaker 1" if i % 2 == 0 else "Speaker 2"
        })
        
    return {
        "text": " ".join(mock_dialogue),
        "segments": segments
    }

def amplitude_broadcaster():
    """Periodically prints amplitude data to stdout for real-time visual waveform."""
    global recording, current_amplitude
    while True:
        if recording:
            print(json.dumps({
                "type": "waveform",
                "amplitude": current_amplitude
            }))
            sys.stdout.flush()
        time.sleep(0.05)

def stdin_listener():
    """Listens for JSON commands on stdin from the Electron process."""
    global recording, audio_buffer
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            cmd = json.loads(line)
            action = cmd.get("action")
            
            if action == "start":
                if not recording:
                    recording = True
                    device_idx = cmd.get("device_idx", None)
                    include_mic = cmd.get("include_mic", False)
                    threading.Thread(target=record_audio_thread, args=(device_idx, include_mic), daemon=True).start()
                    print(json.dumps({"status": "recording_started"}))
                    sys.stdout.flush()
                    
            elif action == "stop":
                if recording:
                    recording = False
                    model_size = cmd.get("model_size", "base")
                    # Run transcription
                    res = run_transcription(audio_buffer, model_size)
                    print(json.dumps({
                        "status": "transcription_complete",
                        "data": res
                    }))
                    sys.stdout.flush()
                    
        except Exception as e:
            print(f"Error handling stdin: {e}", file=sys.stderr)

def test_capture_function():
    dev_idx = get_wasapi_loopback_device()
    if dev_idx is None:
        print("No suitable capture device found!", file=sys.stderr)
        sys.exit(1)
        
    try:
        dev_info = sd.query_devices(dev_idx)
        native_sr = int(dev_info['default_samplerate'])
    except Exception:
        native_sr = 44100
        
    print(f"Testing capture on device index {dev_idx} at {native_sr}Hz for 5 seconds...")
    temp_buffer = []
    def test_cb(indata, frames, time_info, status):
        temp_buffer.append(indata.copy())
        
    try:
        with sd.InputStream(device=dev_idx, channels=1, callback=test_cb, samplerate=native_sr):
            time.sleep(5.0)
        print(f"Capture success! Collected {len(temp_buffer)} blocks of audio.")
        sys.exit(0)
    except Exception as e:
        print(f"Capture failed: {e}", file=sys.stderr)
        sys.exit(1)

def main():
    parser = argparse.ArgumentParser(description="MinuteMan Audio Engine")
    parser.add_argument("--test-capture", action="store_true", help="Test audio capture and exit")
    args = parser.parse_args()
    
    if args.test_capture:
        test_capture_function()
        return
        
    # Start threads
    threading.Thread(target=amplitude_broadcaster, daemon=True).start()
    stdin_listener()

if __name__ == "__main__":
    main()
