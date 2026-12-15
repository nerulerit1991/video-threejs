"""English narration with Chatterbox (Resemble AI, MIT licence), on this PC's GPU.

Runs as a long-lived worker (the model loads once, about a minute): reads one
JSON request per line on stdin, {"text", "voice", "speed", "mood", "pause",
"pitch", "out"}, writes a mono WAV with the silence before and after trimmed,
and answers one JSON line on stdout: {"ok": true} or {"ok": false, "error": "..."}.

The mood sets how much feeling goes into the line (Chatterbox's "exaggeration")
and how steady its pace is ("cfg_weight": lower is quicker and freer). Chatterbox
has no speed or pitch control: a requested speed-up is a time-stretch that keeps
the pitch, and a character's pitch is a pitch shift. Every line carries
Resemble's inaudible watermark, which marks the audio as AI-made.
"""
import json
import math
import sys
import warnings

warnings.filterwarnings("ignore")

import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402

# mood -> (exaggeration, cfg_weight)
MOODS = {
    "story": (0.25, 0.75),
    "warm": (0.25, 0.75),
    "calm": (0.2, 0.8),
    "happy": (0.45, 0.55),
    "excited": (0.6, 0.45),
    "sad": (0.35, 0.65),
    "scary": (0.5, 0.5),
    "mysterious": (0.4, 0.55),
    "tense": (0.5, 0.5),
    "urgent": (0.65, 0.4),
    "whisper": (0.2, 0.7),
    "angry": (0.7, 0.4),
}

model = None


def load():
    global model
    if model is None:
        import torch
        from chatterbox.tts import ChatterboxTTS

        model = ChatterboxTTS.from_pretrained(device="cuda" if torch.cuda.is_available() else "cpu")
    return model


def speak(text, speed, mood, pitch, out):
    m = load()
    exaggeration, cfg = MOODS.get(mood, MOODS["story"])
    wav = m.generate(text, exaggeration=exaggeration, cfg_weight=cfg)
    audio = wav.squeeze(0).detach().cpu().numpy().astype(np.float32)
    rate = m.sr
    if audio.size == 0:
        raise RuntimeError("the voice produced no audio")
    import librosa

    speed = min(speed, 1.05)  # a faster Chatterbox sounds rushed
    if abs(speed - 1) > 0.01:
        audio = librosa.effects.time_stretch(audio, rate=speed)
    if pitch:
        # a character's pitch is given in Hz on a ~200 Hz voice: as semitones
        steps = 12 * math.log2(max(40, 200 + pitch) / 200)
        audio = librosa.effects.pitch_shift(audio, sr=rate, n_steps=steps)
    loud = np.flatnonzero(np.abs(audio) > 0.01)
    if loud.size:
        audio = audio[max(0, loud[0] - int(0.02 * rate)): loud[-1] + int(0.1 * rate)]
    sf.write(out, audio, rate, subtype="PCM_16")


def main():
    # the app sends UTF-8 ("…", "—", "ñ"); never read it as the Windows code page
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    # stdout carries the replies only: anything the libraries print (the
    # watermarker says "loaded PerthNet...") goes to the log instead
    replies = sys.stdout
    sys.stdout = sys.stderr
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            job = json.loads(line)
            speak(
                str(job["text"]),
                float(job.get("speed") or 1),
                str(job.get("mood") or "story"),
                float(job.get("pitch") or 0),
                str(job["out"]),
            )
            reply = {"ok": True}
        except Exception as error:  # report it; the worker keeps going
            reply = {"ok": False, "error": f"{type(error).__name__}: {error}"}
        replies.write(json.dumps(reply) + "\n")
        replies.flush()


if __name__ == "__main__":
    main()
