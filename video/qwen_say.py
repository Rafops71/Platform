#!/usr/bin/env python3
"""Speak many lines with Qwen3-TTS 0.6B CustomVoice and CHECK EVERY ONE BY EAR.

Owner's decision, 7 Dec 2026 (docs/AGREED-2026-12-07-member-film.md): the member walkthrough film is
spoken by Qwen3-TTS 0.6B CustomVoice, speaker "Ryan", on a CPU in float32 - the setup of
video/voice-test/qwen_clips.py, which produced its clips on a runner. English only for now.

    python3 video/qwen_say.py JOBS.json [TABLE.md]

JOBS.json: a list of {"text": "...", "lang": "en", "out": "path.wav", "id": "name"} (the same shape
video/chatterbox_say.py reads). The speech model loads once. Every line is then listened to again with
faster-whisper (MIT, CPU, the "small" model) and compared with its script text; a line whose word error
rate is above 0.15 is spoken again (up to 4 tries, best one kept) and a line still above it FAILS the
job and is named. Nothing is shipped with a line nobody could understand. The table (line, WER, tries,
seconds, what the machine heard) is written next to the clips and to the run summary.

API as in video/voice-test/qwen_clips.py: Qwen3TTSModel.from_pretrained(id, device_map="cpu",
dtype=torch.float32); model.generate_custom_voice(text=, language=, speaker="Ryan", instruct="")
returns (wavs, sample_rate).
"""
import json, re, sys, time

MODEL_ID = "Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice"
SPEAKER = "Ryan"
LANGUAGE_NAMES = {"en": "English"}   # Spanish is deliberately not offered: the owner is never shown it yet
WER_LIMIT = 0.15
TRIES = 4
VOCAB = "MyPlatform, Incoterm, Operator, Mailbox, Trade Board, New Listing, My Listings, Sell Offer, Buy Request."

_EN_U = ("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen "
         "sixteen seventeen eighteen nineteen").split()


def words(text):
    # "16" and "sixteen" are the same speech: both sides are compared as words.
    text = re.sub(r"\b(\d{1,2})\b", lambda m: " " + _EN_U[int(m.group())] + " " if int(m.group()) < 20 else m.group(), text)
    text = text.lower().replace("my platform", "myplatform")
    text = re.sub(r"[^\w\s]", " ", text)
    return text.split()


def wer(ref, hyp):
    r, h = words(ref), words(hyp)
    if not r:
        return 0.0 if not h else 1.0
    d = list(range(len(h) + 1))
    for i, rw in enumerate(r, 1):
        prev, d[0] = d[0], i
        for j, hw in enumerate(h, 1):
            cur = min(d[j] + 1, d[j - 1] + 1, prev + (rw != hw))
            prev, d[j] = d[j], cur
    return d[len(h)] / len(r)


def main() -> int:
    import numpy as np
    import soundfile as sf
    import torch
    from faster_whisper import WhisperModel
    from qwen_tts import Qwen3TTSModel

    jobs = json.load(open(sys.argv[1], encoding="utf8"))
    table_path = sys.argv[2] if len(sys.argv) > 2 else None
    for j in jobs:
        if j["lang"] not in LANGUAGE_NAMES:
            raise SystemExit(f"{j['id']}: language {j['lang']!r} is not offered by this engine (English only)")

    t0 = time.time()
    model = Qwen3TTSModel.from_pretrained(MODEL_ID, device_map="cpu", dtype=torch.float32)
    whisper = WhisperModel("small", device="cpu", compute_type="int8")
    print(f"models loaded in {time.time() - t0:.0f}s, {len(jobs)} lines", flush=True)

    rows, failed = [], []
    for job in jobs:
        best = None
        for attempt in range(1, TRIES + 1):
            torch.manual_seed(1000 * attempt + len(job["id"]))
            wavs, sr = model.generate_custom_voice(
                text=job["text"], language=LANGUAGE_NAMES[job["lang"]], speaker=SPEAKER, instruct="")
            wav = np.asarray(wavs[0], dtype=np.float32).reshape(-1)
            mono16 = wav
            if sr != 16000:
                import torchaudio as ta
                mono16 = ta.functional.resample(torch.from_numpy(wav), sr, 16000).numpy().astype(np.float32)
            segs, _ = whisper.transcribe(mono16, language=job["lang"], beam_size=5, initial_prompt=VOCAB)
            heard = " ".join(s.text.strip() for s in segs)
            score = wer(job["text"], heard)
            seconds = len(wav) / sr
            print(f"  {job['id']} try {attempt}: WER {score:.2f}, {seconds:.1f}s", flush=True)
            if best is None or score < best[0]:
                best = (score, attempt, wav, sr, heard, seconds)
            if score <= WER_LIMIT:
                break
        score, attempt, wav, sr, heard, seconds = best
        sf.write(job["out"], wav, sr, subtype="PCM_16")
        rows.append((job["id"], score, attempt, seconds, heard))
        if score > WER_LIMIT:
            failed.append(job["id"])

    table = ["| line | WER | tries | seconds | what the machine heard |", "|---|---|---|---|---|"]
    for id_, score, attempt, seconds, heard in rows:
        table.append(f"| {id_} | {score:.2f}{' FAIL' if score > WER_LIMIT else ''} | {attempt} | {seconds:.1f} | {heard} |")
    text = "\n".join(table) + "\n"
    print(text)
    if table_path:
        open(table_path, "w", encoding="utf8").write(text)
    if failed:
        print("FAILED lines (WER above %.2f after %d tries): %s" % (WER_LIMIT, TRIES, ", ".join(failed)), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
