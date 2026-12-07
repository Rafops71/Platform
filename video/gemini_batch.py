#!/usr/bin/env python3
"""Speak a whole film's lines with Gemini "Algieba" in ONE request, then cut it back into one WAV per line.

Owner, 7 Dec 2026: the Qwen3-TTS voice was "horrific"; the member film uses the same voice as the English trailer
(Gemini Algieba). Same method as video/trailer2/voice.py: all lines in as few requests as possible (the free tier is
small), slowed with atempo 0.93, LISTENED TO by faster-whisper, asked again (at most 3 tries) when the transcript is
off by more than 0.15 WER. The one recording is then cut at the silence between the heard words of neighbouring
lines, so each line gets its own file and its own length (video/make-narration.js writes those lengths to timings.json).

    python3 video/gemini_batch.py JOBS.json TABLE.md       (GEMINI_API_KEY in the environment)

JOBS.json: [{"id": "...", "text": "...", "lang": "en", "out": "path.wav"}, ...] in film order. Lines whose id carries
the same "wN-" scene prefix are one paragraph (a clearly longer pause is asked for between paragraphs).
"""
import difflib, json, os, re, subprocess, sys
import numpy as np
import soundfile as sf
from faster_whisper import WhisperModel

HERE = os.path.dirname(os.path.abspath(__file__))
WER_LIMIT = 0.15
TRIES = 3
TEMPO = 0.93
STYLE = ('Confident, warm, polished narrator for a premium private trading platform. Calm, measured delivery at about '
         '130 words per minute, with natural pauses between sentences and a clearly longer pause between paragraphs. Do not rush.')


def words(text):
    t = re.sub(r"[^\w\s']", ' ', text.lower().replace('my platform', 'myplatform').replace("'", ''))
    return t.split()


def wer(ref, hyp):
    r, h = words(ref), words(hyp)
    d = list(range(len(h) + 1))
    for i, rw in enumerate(r, 1):
        prev, d[0] = d[0], i
        for j, hw in enumerate(h, 1):
            cur = min(d[j] + 1, d[j - 1] + 1, prev + (rw != hw))
            prev, d[j] = d[j], cur
    return d[len(h)] / max(1, len(r))


def onset_start(mono, sr, lo, hi):
    """The sample where this line's voice really begins, less 0.04 s. The heard word's start time from the listening
    step can be 0.2 to 0.3 s before any sound (7 Dec run: four lines began 0.41 to 0.58 s late), so the file is cut
    at the first sound above -40 dB (the same level video/check-sync.js listens for) after the cut point."""
    a, b = int(lo * sr), int(hi * sr)
    loud = np.nonzero(np.abs(mono[a:b]) > 0.01)[0]
    first = a + (int(loud[0]) if len(loud) else 0)
    return max(a, first - int(0.04 * sr))


def paragraph_key(job):
    m = re.search(r'-(w\d+)-', job['id'])
    return m.group(1) if m else job['id']


def main():
    jobs = json.load(open(sys.argv[1], encoding='utf8'))
    table = sys.argv[2]
    g = json.load(open(os.path.join(HERE, 'script.json'), encoding='utf8'))['voice']['gemini']
    out_dir = os.path.dirname(os.path.abspath(jobs[0]['out']))

    # One text: a paragraph per scene.
    paras, order = [], []
    for j in jobs:
        k = paragraph_key(j)
        if not order or order[-1] != k:
            order.append(k)
            paras.append([])
        paras[-1].append(j['text'])
    text = '\n\n'.join(' '.join(p) for p in paras)

    whisper = WhisperModel('small', device='cpu', compute_type='int8')
    best = None
    for attempt in range(1, TRIES + 1):
        raw = os.path.join(out_dir, 'gemini-raw.wav')
        slow = os.path.join(out_dir, 'gemini-slow.wav')
        subprocess.run(['python3', os.path.join(HERE, 'gemini_say.py'), g['model'], g['voice'], STYLE, raw],
                       input=text.encode('utf8'), check=True)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', raw, '-af', f'atempo={TEMPO}', '-c:a', 'pcm_s16le', slow], check=True)
        audio, sr = sf.read(slow, dtype='float32')
        mono = audio.mean(axis=1) if audio.ndim > 1 else audio
        m16 = mono if sr == 16000 else np.interp(np.linspace(0, len(mono), int(len(mono) * 16000 / sr), endpoint=False),
                                                 np.arange(len(mono)), mono).astype(np.float32)
        segs, _ = whisper.transcribe(m16, language='en', beam_size=5, word_timestamps=True,
                                     initial_prompt='Incoterm, Operator, MyPlatform, commodities, Mailbox.')
        heard = [(w.word.strip(), w.start, w.end) for s in segs for w in s.words]
        score = wer(text, ' '.join(w for w, _, _ in heard))
        print(f'attempt {attempt}: WER {score:.3f}', flush=True)
        if best is None or score < best[0]:
            best = (score, heard, attempt, audio, sr)
        if score <= WER_LIMIT:
            break
    score, heard, attempt, audio, sr = best

    # Line the heard words up with the script's words, then give each line the stretch between its first and last word.
    script_words, owner = [], []
    for i, j in enumerate(jobs):
        for w in words(j['text']):
            script_words.append(w)
            owner.append(i)
    heard_words = []
    for w, s, e in heard:
        for piece in words(w) or ['']:
            heard_words.append((piece, s, e))
    sm = difflib.SequenceMatcher(None, script_words, [h[0] for h in heard_words], autojunk=False)
    match = {}
    for a, b, n in sm.get_matching_blocks():
        for k in range(n):
            match[a + k] = b + k
    first, last = {}, {}
    for idx, i in enumerate(owner):
        if idx in match:
            first.setdefault(i, match[idx])
            last[i] = match[idx]
    missing = [jobs[i]['id'] for i in range(len(jobs)) if i not in first]
    if missing:
        print('FAILED: no spoken words could be matched to line(s): ' + ', '.join(missing), file=sys.stderr)
        sys.exit(1)

    total = len(audio) / sr
    mono = audio.mean(axis=1) if audio.ndim > 1 else audio   # of the BEST try, not the last one
    starts, ends = [], []
    for i in range(len(jobs)):
        starts.append(heard_words[first[i]][1])
        ends.append(heard_words[last[i]][2])
    cuts = [0.0]
    for i in range(1, len(jobs)):
        cuts.append((ends[i - 1] + starts[i]) / 2 if starts[i] > ends[i - 1] else starts[i])
    cuts.append(total)
    # Cut at the middle of the silence between neighbouring lines, so no word is clipped.
    rows = []
    for i, j in enumerate(jobs):
        # At most a quarter second of lead-in before the first word and 0.4 s after the last, so the file starts when
        # the voice does (the film places each file at the moment its ring is on its target).
        a = onset_start(mono, sr, cuts[i], min(cuts[i + 1], ends[i] + 0.4))
        b = int(min(cuts[i + 1], ends[i] + 0.4) * sr)
        sf.write(j['out'], audio[a:b], sr, subtype='PCM_16')
        rows.append((j['id'], (b - a) / sr, len(words(j['text']))))
    for f in ('gemini-raw.wav', 'gemini-slow.wav'):
        p = os.path.join(out_dir, f)
        if os.path.exists(p):
            os.remove(p)

    speech = heard_words[-1][2] - heard_words[0][1]
    nwords = len(words(text))
    with open(table, 'w') as f:
        f.write('| line | seconds | words |\n|---|---|---|\n')
        for id_, sec, nw in rows:
            f.write(f'| {id_} | {sec:.2f} | {nw} |\n')
        f.write(f'\nOne Gemini request per try; tries used: {attempt}. WER {score:.3f} (limit {WER_LIMIT}). '
                f'{nwords} words, {nwords / speech * 60:.0f} wpm from first to last word, {total:.1f} s in all.\n')
        f.write('FAILED: WER above the limit.\n' if score > WER_LIMIT else 'The voice check passes.\n')
    print(open(table).read())
    sys.exit(1 if score > WER_LIMIT else 0)


if __name__ == '__main__':
    main()
