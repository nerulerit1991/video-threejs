"""English narration with Chatterbox (Resemble AI, MIT licence), on this PC's GPU.

Runs as a long-lived worker (the model loads once, about a minute): reads one
JSON request per line on stdin, {"text", "segments"?, "speed", "mood", "pause",
"pitch", "out"}, writes a mono WAV with the silence before and after trimmed,
and answers one JSON line on stdout: {"ok": true} or {"ok": false, "error": "..."}.

The voice: Chatterbox copies the voice of a short reference recording. Ours is
assets/voices/narrator_ref.wav, a deep, steady male narrator made offline with
Kokoro-82M (hexgrad, Apache-2.0, from Hugging Face; voice "am_onyx"). Without it
Chatterbox uses its own built-in voice, which is lighter and more sing-song.
Set NARRATOR_REF to use another recording (one you have the rights to).

A line is said either whole (one mood) or as directed segments from the
narration director ({"text", "emotion", "speed", "pause_before_ms",
"pause_after_ms"}): each segment its own delivery, joined with exact silences.

The emotion sets how much feeling goes into a segment (Chatterbox's
"exaggeration") and its pace ("cfg_weight": LOWER is slower and more
deliberate, the way a narrator reads). Chatterbox has no speed or pitch
control: speed is a time-stretch that keeps the pitch, and a character's pitch
is a pitch shift. Every line carries Resemble's inaudible watermark, which
marks the audio as AI-made.
"""
import json
import math
import os
import sys
import warnings

warnings.filterwarnings("ignore")

import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
REF = os.environ.get("NARRATOR_REF") or os.path.join(HERE, "..", "assets", "voices", "narrator_ref.wav")

# emotion -> (exaggeration, cfg_weight). Kept low: controlled, never theatrical.
MOODS = {
    "story": (0.35, 0.3),
    "warm": (0.35, 0.3),
    "peaceful": (0.3, 0.3),
    "calm": (0.3, 0.3),
    "happy": (0.45, 0.35),
    "excited": (0.55, 0.4),
    "sad": (0.4, 0.28),
    "emotional": (0.42, 0.28),
    "scary": (0.45, 0.28),
    "mysterious": (0.4, 0.25),
    "suspense": (0.45, 0.25),
    "tense": (0.48, 0.28),
    "reveal": (0.45, 0.25),
    "cliffhanger": (0.42, 0.22),
    "urgent": (0.6, 0.45),
    "danger": (0.62, 0.45),
    "whisper": (0.3, 0.3),
    "angry": (0.65, 0.45),
}

model = None


def load():
    global model
    if model is None:
        import torch
        from chatterbox.tts import ChatterboxTTS

        model = ChatterboxTTS.from_pretrained(device="cuda" if torch.cuda.is_available() else "cpu")
        if os.path.exists(REF):
            model.prepare_conditionals(REF, exaggeration=0.35)  # the narrator's voice, once
    return model


def trim(audio, rate, lead=0.02, tail=0.08):
    loud = np.flatnonzero(np.abs(audio) > 0.01)
    if not loud.size:
        return audio
    return audio[max(0, loud[0] - int(lead * rate)): loud[-1] + int(tail * rate)]


def say(m, text, mood, speed):
    """One piece of speech: generated, slowed or sped up (pitch kept), trimmed."""
    exaggeration, cfg = MOODS.get(mood, MOODS["story"])
    wav = m.generate(text, exaggeration=exaggeration, cfg_weight=cfg)
    audio = wav.squeeze(0).detach().cpu().numpy().astype(np.float32)
    if audio.size == 0:
        raise RuntimeError("the voice produced no audio")
    speed = max(0.75, min(1.1, speed))  # faster than 1.1 sounds rushed, slower than 0.75 drags
    if abs(speed - 1) > 0.01:
        import librosa

        audio = librosa.effects.time_stretch(audio, rate=speed)
    return trim(audio, m.sr)


def speak(text, segments, speed, mood, pitch, out):
    m = load()
    rate = m.sr
    silence = lambda ms: np.zeros(int(max(0, min(3000, ms)) / 1000 * rate), dtype=np.float32)  # noqa: E731
    if segments:
        parts = []
        for k, seg in enumerate(segments):
            if k and seg.get("pause_before_ms"):
                parts.append(silence(seg["pause_before_ms"]))
            parts.append(say(m, seg["text"], seg.get("emotion", mood), float(seg.get("speed", 1)) * speed))
            if k < len(segments) - 1 and seg.get("pause_after_ms"):
                parts.append(silence(seg["pause_after_ms"]))
        audio = np.concatenate(parts)
    else:
        audio = say(m, text, mood, speed)
    if pitch:
        import librosa

        # a character's pitch is given in Hz on a ~200 Hz voice: as semitones
        steps = 12 * math.log2(max(40, 200 + pitch) / 200)
        audio = librosa.effects.pitch_shift(audio, sr=rate, n_steps=steps)
    sf.write(out, trim(audio, rate), rate, subtype="PCM_16")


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
            segments = [s for s in (job.get("segments") or []) if str(s.get("text", "")).strip()]
            speak(
                str(job["text"]),
                segments,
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
