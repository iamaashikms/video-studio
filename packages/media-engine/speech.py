"""Writes down speech with word timing, offline. Reads 16 kHz mono float samples on stdin, prints JSON."""
import json, sys, warnings
warnings.filterwarnings("ignore")
import numpy as np
from faster_whisper import WhisperModel

RATE = 16000
if sys.argv[1] == "check":
    from faster_whisper.utils import download_model
    download_model(sys.argv[2], local_files_only=True)
    print(json.dumps({"ready": True}))
    sys.exit()

audio = np.frombuffer(sys.stdin.buffer.read(), np.float32)
model = WhisperModel(sys.argv[2], device="cpu", compute_type="int8", local_files_only=True)
segments, info = model.transcribe(audio, language=None if sys.argv[3] == "auto" else sys.argv[3], word_timestamps=True, vad_filter=True, condition_on_previous_text=False)


def level(a, b):
    part = audio[int(a * RATE):max(int(a * RATE) + 1, int(b * RATE))]
    return float(np.sqrt(np.mean(part ** 2))) if len(part) else 0.0


words, last = [], -1.0
for s in segments:
    # Noise and music are sometimes "heard" as words; these are the model's own doubts.
    if s.no_speech_prob > 0.6 and s.avg_logprob < -0.8:
        continue
    for w in s.words:
        text, start, end = w.word.strip(), float(w.start), float(w.end)
        if not text:
            continue
        if start - last > 0.15:
            # The first word after a pause tends to start too early: wait for the sound itself.
            steps = [(t, level(t, t + 0.03)) for t in np.arange(start, max(start + 0.03, end), 0.02)]
            loud = max(v for _, v in steps)
            start = min(end - 0.05, next(float(t) for t, v in steps if v >= loud * 0.25))
        words.append({"text": text, "from": round(max(0.0, start), 3), "to": round(max(start + 0.02, end), 3)})
        last = end
print(json.dumps({"language": info.language, "words": words}))
