#!/usr/bin/env node
'use strict';

// Speak every line of the script, and measure exactly how long each one takes.
//
// WHY THE MEASUREMENT IS THE POINT
//
// The film is cut to the voice, not the other way round. If the recorder holds
// a shot for a guessed three seconds and the line takes four and a half, the
// pointer presses the next button while the sentence is still finishing - and
// it does that fourteen times, drifting further each scene. So each line is
// spoken first, its duration read from the file itself, and the recorder then
// holds that shot for precisely that long.
//
// VOICES
//
// en_US-joe-medium and es_ES-davefx-medium, chosen by the owner on 2026-10-13.
// Both are CC0: nothing is owed to anybody for either. That was not the first
// pair tried - en_US-lessac sounded perfectly good and is licensed for
// RESEARCH ONLY, which is the kind of thing that ends up in a finished film
// because no tool warns you. See docs/VIDEO-BRIEF.md for the licence table.
//
// USAGE
//
//   pip install piper-tts
//   python3 -m piper.download_voices en_US-joe-medium es_ES-davefx-medium
//   node video/make-narration.js [--lang en|es] [--film member]

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SCRIPT = JSON.parse(fs.readFileSync(path.join(__dirname, 'script.json'), 'utf8'));
const OUT = path.join(__dirname, 'audio');

const VOICE = SCRIPT.voice;
const ENGINE = process.env.NARRATION_ENGINE || VOICE.engine;

const VOICES = {
  en: process.env.PIPER_VOICE_EN || VOICE.piper.en,
  es: process.env.PIPER_VOICE_ES || VOICE.piper.es,
};

const KOKORO_VOICES = {
  en: process.env.KOKORO_VOICE_EN || VOICE.kokoro.en,
  es: process.env.KOKORO_VOICE_ES || VOICE.kokoro.es,
};

/** Kokoro's two model files. Three hundred megabytes, so they are downloaded
 *  rather than committed, and looked for in the same places as a Piper voice
 *  rather than one location being assumed. */
function kokoroFiles() {
  const names = ['kokoro-v1.0.onnx', 'voices-v1.0.bin'];
  const dirs = [process.env.KOKORO_DIR, OUT, ROOT, '/tmp'].filter(Boolean);
  for (const dir of dirs) {
    if (names.every(name => fs.existsSync(path.join(dir, name)))) {
      return names.map(name => path.join(dir, name));
    }
  }
  throw new Error(
    'Kokoro\'s model files were not found. Download them with:\n' +
    '  curl -L -o kokoro-v1.0.onnx https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.onnx\n' +
    '  curl -L -o voices-v1.0.bin  https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin\n' +
    `and set KOKORO_DIR. Looked in: ${dirs.join(', ')}`
  );
}

/** Where the voice model lives. Piper downloads into the working directory by
 *  default, so both the local and the CI layout are checked rather than one
 *  assumed. */
function modelFor(lang) {
  const name = `${VOICES[lang]}.onnx`;
  for (const dir of [process.env.PIPER_VOICE_DIR, OUT, ROOT, '/tmp']) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(
    `voice ${name} not found. Run:\n` +
    `  python3 -m piper.download_voices ${VOICES[lang]}\n` +
    `and set PIPER_VOICE_DIR if it landed somewhere unexpected.`
  );
}

/** Seconds of audio in a RIFF/WAVE file, read from its own header.
 *
 *  Deliberately not asking ffmpeg: the ffmpeg in a session container is
 *  Playwright's stripped build and cannot read a WAV at all. A PCM header is
 *  forty-four bytes and says everything needed. */
function wavSeconds(file) {
  const buf = fs.readFileSync(file);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`${file} is not a WAV file`);
  }
  let pos = 12;
  let rate = null;
  let bytesPerSecond = null;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === 'fmt ') {
      rate = buf.readUInt32LE(pos + 12);
      bytesPerSecond = buf.readUInt32LE(pos + 16);
    } else if (id === 'data') {
      if (!bytesPerSecond) throw new Error(`${file}: data before fmt`);
      return size / bytesPerSecond;
    }
    pos += 8 + size + (size % 2);
  }
  throw new Error(`${file}: no data chunk, and ${rate ? 'a' : 'no'} format chunk`);
}

const PACING = SCRIPT.pacing;

/** Speak one line with Kokoro. */
function speakKokoro(text, lang, outFile) {
  const [model, voices] = kokoroFiles();
  const res = spawnSync('python3', [
    path.join(__dirname, 'kokoro_say.py'),
    model, voices, KOKORO_VOICES[lang], String(VOICE.kokoro.speed),
    lang === 'es' ? 'es' : 'en-us', outFile,
  ], { input: text, encoding: 'utf8' });
  if (res.status !== 0 || !fs.existsSync(outFile)) {
    throw new Error(
      `Kokoro failed on "${text.slice(0, 40)}…"\n` +
      (res.error ? `could not be run at all: ${res.error.message}\n` : '') +
      ((res.stderr || '').trim() || '(no error output)'));
  }
}

/** Speak one line with Gemini (voice, model and style from script.json). The
 *  key comes from GEMINI_API_KEY in the environment; see video/gemini_say.py. */
function speakGemini(text, lang, outFile) {
  const g = VOICE.gemini;
  const res = spawnSync('python3', [
    path.join(__dirname, 'gemini_say.py'), g.model, g.voice, g.style[lang], outFile,
  ], { input: text, encoding: 'utf8' });
  if (res.status !== 0 || !fs.existsSync(outFile)) {
    throw new Error(`Gemini failed on "${text.slice(0, 40)}…"\n` +
      ((res.stderr || '').trim() || '(no error output)'));
  }
}

/** Chatterbox speaks a whole batch with one model load: every line that is
 *  still missing is written to a job list and spoken in one go (see
 *  video/chatterbox_say.py). The per-line loop below then only reads the files. */
function speakChatterboxBatch(jobs, tableName = 'wer-table.md') {
  if (!jobs.length) return;
  const list = path.join(OUT, tableName.replace('wer-table', 'chatterbox-jobs').replace(/\.md$/, '.json'));
  fs.writeFileSync(list, JSON.stringify(jobs, null, 2));
  const table = path.join(OUT, tableName);
  const res = spawnSync('python3', [path.join(__dirname, 'chatterbox_say.py'), list, table],
    { encoding: 'utf8', stdio: ['ignore', 'inherit', 'pipe'], maxBuffer: 1 << 26 });
  if (res.status !== 0 || jobs.some((j) => !fs.existsSync(j.out))) {
    throw new Error('Chatterbox failed\n' +
      (res.error ? `could not be run at all: ${res.error.message}\n` : '') +
      ((res.stderr || '').trim().slice(-2000) || '(no error output)'));
  }
}

/** Qwen3-TTS (owner, 7 Dec 2026): one batch, one model load, every line listened to again (video/qwen_say.py). */
function speakQwenBatch(jobs, tableName = 'wer-table.md') {
  if (!jobs.length) return;
  const list = path.join(OUT, 'qwen-jobs.json');
  fs.writeFileSync(list, JSON.stringify(jobs, null, 2));
  const res = spawnSync('python3', [path.join(__dirname, 'qwen_say.py'), list, path.join(OUT, tableName)],
    { encoding: 'utf8', stdio: ['ignore', 'inherit', 'pipe'], maxBuffer: 1 << 26 });
  if (res.status !== 0 || jobs.some((j) => !fs.existsSync(j.out))) {
    throw new Error('Qwen3-TTS failed\n' +
      (res.error ? `could not be run at all: ${res.error.message}\n` : '') +
      ((res.stderr || '').trim().slice(-2000) || '(no error output)'));
  }
}

/** Gemini "Algieba", the whole film in ONE request, listened to and cut back into one file per line (video/gemini_batch.py).
 *  Owner, 7 Dec 2026: replaces the Qwen3-TTS voice, which he called "horrific". */
function speakGeminiBatch(jobs, tableName = 'wer-table.md') {
  if (!jobs.length) return;
  const list = path.join(OUT, 'gemini-jobs.json');
  fs.writeFileSync(list, JSON.stringify(jobs, null, 2));
  const res = spawnSync('python3', [path.join(__dirname, 'gemini_batch.py'), list, path.join(OUT, tableName)],
    { encoding: 'utf8', stdio: ['ignore', 'inherit', 'pipe'], maxBuffer: 1 << 26 });
  if (res.status !== 0 || jobs.some((j) => !fs.existsSync(j.out))) {
    throw new Error('Gemini batch voice failed\n' +
      (res.error ? `could not be run at all: ${res.error.message}\n` : '') +
      ((res.stderr || '').trim().slice(-2000) || '(no error output)'));
  }
}

function speak(text, model, outFile) {
  // --length-scale above 1.0 slows the delivery; --sentence-silence puts
  // breath between sentences. Both read from script.json's pacing block, so
  // the voice and the camera cannot be set to different speeds. Flag names
  // read off `python3 -m piper --help` on 2026-10-13, not from memory.
  const res = spawnSync('python3', ['-m', 'piper', '-m', model, '-f', outFile,
    '--length-scale', String(PACING.lengthScale),
    '--sentence-silence', String(PACING.sentenceSilence)], {
    input: text,
    encoding: 'utf8',
  });
  if (res.status !== 0 || !fs.existsSync(outFile)) {
    throw new Error(`piper failed for "${text.slice(0, 40)}…": ${res.stderr || 'no output'}`);
  }
}

function main() {
  const args = process.argv.slice(2);
  const langArg = args.includes('--lang') ? args[args.indexOf('--lang') + 1] : null;
  const filmArg = args.includes('--film') ? args[args.indexOf('--film') + 1] : null;
  // --stills: nobody is going to hear this run, so no voice is asked for (a
  // paid or rate-limited one least of all). Each line's length is ESTIMATED
  // from its text - about fifteen characters a second, never under three
  // seconds - which is all the recorder needs to walk the scenes.
  const stills = args.includes('--stills');
  // --shard I/N: speak only every N-th line (starting at I) and stop; the workflow runs the N shards in parallel
  // jobs and joins their files before recording (same voice, same gate, same table format).
  const shardArg = args.includes('--shard') ? args[args.indexOf('--shard') + 1] : null;
  const shard = shardArg ? shardArg.split('/').map(Number) : null;

  const allLanguages = langArg ? [langArg] : ['en', 'es'];
  const films = filmArg ? [filmArg] : Object.keys(SCRIPT.films);

  fs.mkdirSync(OUT, { recursive: true });
  const timings = {};

  console.log(`Speaking with ${ENGINE}: ` +
    (ENGINE === 'gemini'
      ? `Gemini "${VOICE.gemini.voice}"`
      : ENGINE === 'chatterbox'
      ? 'Chatterbox-Multilingual (default voice, both languages)'
      : ENGINE === 'geminibatch'
      ? `Gemini "${VOICE.gemini.voice}", the whole film in one request`
      : ENGINE === 'qwen'
      ? 'Qwen3-TTS 0.6B CustomVoice, speaker Ryan (English only)'
      : ENGINE === 'kokoro'
      ? `${KOKORO_VOICES.en} / ${KOKORO_VOICES.es} at speed ${VOICE.kokoro.speed}`
      : `${VOICES.en} / ${VOICES.es} at length-scale ${PACING.lengthScale}`));

  if (ENGINE === 'chatterbox' && !stills) {
    const jobs = [];
    for (const film of films) {
      const made = SCRIPT.films[film].languages || ['en', 'es'];
      for (const lang of allLanguages.filter((l) => made.includes(l))) {
        for (const scene of SCRIPT.films[film].scenes) {
          if (!scene.say[lang]) throw new Error(`${film}/${scene.id} has no ${lang} line`);
          jobs.push({ id: `${film}-${lang}-${scene.id}`, text: scene.say[lang], lang, out: path.join(OUT, `${film}-${lang}-${scene.id}.wav`) });
        }
      }
    }
    if (shard) {
      speakChatterboxBatch(jobs.filter((_, i) => i % shard[1] === shard[0]), `wer-table-${shard[0]}.md`);
      console.log(`Shard ${shard[0]}/${shard[1]} done.`);
      return;
    }
    // Lines already there (spoken by the parallel shards) are kept, not spoken again.
    speakChatterboxBatch(jobs.filter((j) => !fs.existsSync(j.out)));
  }

  if (ENGINE === 'geminibatch' && !stills) {
    const jobs = [];
    for (const film of films) {
      const made = SCRIPT.films[film].languages || ['en', 'es'];
      for (const lang of allLanguages.filter((l) => made.includes(l))) {
        if (lang !== 'en') throw new Error('The one-request Gemini voice is English only for now');
        for (const scene of SCRIPT.films[film].scenes) {
          if (!scene.say[lang]) throw new Error(`${film}/${scene.id} has no ${lang} line`);
          jobs.push({ id: `${film}-${lang}-${scene.id}`, text: scene.say[lang], lang, out: path.join(OUT, `${film}-${lang}-${scene.id}.wav`) });
        }
      }
    }
    speakGeminiBatch(jobs);
  }

  if (ENGINE === 'qwen' && !stills) {
    const jobs = [];
    for (const film of films) {
      const made = SCRIPT.films[film].languages || ['en', 'es'];
      for (const lang of allLanguages.filter((l) => made.includes(l))) {
        for (const scene of SCRIPT.films[film].scenes) {
          if (!scene.say[lang]) throw new Error(`${film}/${scene.id} has no ${lang} line`);
          jobs.push({ id: `${film}-${lang}-${scene.id}`, text: scene.say[lang], lang, out: path.join(OUT, `${film}-${lang}-${scene.id}.wav`) });
        }
      }
    }
    speakQwenBatch(jobs);
  }

  for (const film of films) {
    const scenes = SCRIPT.films[film].scenes;
    // The Operator film is English only (owner, 2026-10-29): a film lists the
    // languages it is made in; the default is both.
    const made = SCRIPT.films[film].languages || ['en', 'es'];
    for (const lang of allLanguages.filter((l) => made.includes(l))) {
      const model = ENGINE === 'kokoro' || ENGINE === 'gemini' || ENGINE === 'chatterbox' || ENGINE === 'qwen' || ENGINE === 'geminibatch' ? null : modelFor(lang);
      let total = 0;

      for (const scene of scenes) {
        const text = scene.say[lang];
        if (!text) throw new Error(`${film}/${scene.id} has no ${lang} line`);
        const file = path.join(OUT, `${film}-${lang}-${scene.id}.wav`);
        if (stills) {
          const seconds = Math.max(3, text.length / 15);
          timings[`${film}-${lang}-${scene.id}`] = Number(seconds.toFixed(3));
          total += seconds;
          console.log(`  ${lang}  ${scene.id.padEnd(14)} ~${seconds.toFixed(2)}s (estimated, no voice)`);
          continue;
        }
        if (ENGINE === 'chatterbox' || ENGINE === 'qwen' || ENGINE === 'geminibatch') { /* already spoken by the batch above */ }
        else if (ENGINE === 'gemini') speakGemini(text, lang, file);
        else if (ENGINE === 'kokoro') speakKokoro(text, lang, file);
        else speak(text, model, file);
        const seconds = wavSeconds(file);
        timings[`${film}-${lang}-${scene.id}`] = Number(seconds.toFixed(3));
        total += seconds;
        console.log(`  ${lang}  ${scene.id.padEnd(14)} ${seconds.toFixed(2)}s`);
      }

      // A line's worth of breath between scenes, which is also what stops the
      // film feeling like a machine reading a list.
      const withPauses = total + scenes.length * PACING.pauseSeconds;
      console.log(
        `\n${film} (${lang}): ${scenes.length} lines, ${total.toFixed(1)}s spoken, ` +
        `${withPauses.toFixed(1)}s with pauses\n`
      );
    }
  }

  fs.writeFileSync(path.join(OUT, 'timings.json'), JSON.stringify(timings, null, 2));
  console.log(`Wrote ${Object.keys(timings).length} lines and their durations to video/audio/.`);
}

main();
