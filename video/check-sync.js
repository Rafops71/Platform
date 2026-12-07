#!/usr/bin/env node
'use strict';

// THE SYNC CHECK (owner, 7 Dec 2026: "the voice doesn't match the animation, be more precise").
//
// The recorder (video/record.js, film flag syncVoice) writes, for every line, the second at which the line is due:
// the moment its zoom has settled and its ring has been PROVED to be on its target (ringCheck: target on screen, ring
// round it, nothing covering it). It also proves the ring is still on a visible target at the end of the scene, which
// is after both the action and the line have finished. It fails the recording itself if either proof fails.
//
// This script then LISTENS to the finished film's soundtrack: ffmpeg's silencedetect finds where each line's voice
// really begins, and that is compared with the second the ring was on its target. A line whose voice begins more than
// 0.4 s from that second fails the run, and so does a film whose picture is shorter than the recorder's schedule.
// The table goes to the run summary and to video/out/sync-table.md.
//
//   node video/check-sync.js --film member-walkthrough --lang en

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const OUT = path.join(__dirname, 'out');
const LIMIT = 0.4;
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i === -1 ? d : process.argv[i + 1]; };
const film = arg('film', 'member-walkthrough');
const lang = arg('lang', 'en');

const marksFile = path.join(OUT, `${film}-${lang}.marks.json`);
const mp4 = path.join(OUT, `${film}-${lang}.mp4`);
if (!fs.existsSync(marksFile) || !fs.existsSync(mp4)) {
  console.error(`No marks (${marksFile}) or no film (${mp4}): nothing to check, which is a failure, not a pass.`);
  process.exit(1);
}
const sched = JSON.parse(fs.readFileSync(marksFile, 'utf8'));

// The voice as it is in the FINISHED film (the mp4's own audio), not the file that was meant to go in.
const det = spawnSync('ffmpeg', ['-v', 'info', '-i', mp4, '-vn', '-af', 'silencedetect=noise=-40dB:d=0.25', '-f', 'null', '-'],
  { encoding: 'utf8', maxBuffer: 1 << 26 });
if (det.status !== 0) { console.error('ffmpeg could not listen to the film:\n' + (det.stderr || '').slice(-1500)); process.exit(1); }
const onsets = [];
for (const m of (det.stderr || '').matchAll(/silence_end: ([\d.]+)/g)) onsets.push(Number(m[1]));
const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', mp4], { encoding: 'utf8' });
const filmSeconds = Number(probe.stdout);

const rows = [];
const problems = [];
for (const m of sched.marks) {
  // The first sound that begins from 0.3 s before the line was due to 1.5 s after it.
  const heard = onsets.find((t) => t >= m.lineOn - 0.3 && t <= m.lineOn + 1.5);
  const offset = heard === undefined ? null : heard - m.lineOn;
  let verdict = 'ok';
  if (offset === null) { verdict = 'NO VOICE where the line is due'; problems.push(`${m.id}: no voice begins within 1.5 s of ${m.lineOn.toFixed(2)}s`); }
  else if (Math.abs(offset) > LIMIT) { verdict = `OFF by ${offset.toFixed(2)}s`; problems.push(`${m.id}: the voice begins ${offset.toFixed(2)}s from the moment its ring is on its target (limit ${LIMIT}s)`); }
  if (m.ring && !m.ringChecked) { verdict = 'ring not proved'; problems.push(`${m.id}: its target was not proved visible with the ring on it`); }
  rows.push({ m, heard, offset, verdict });
}
if (Number.isFinite(filmSeconds) && filmSeconds < sched.endSeconds - 1) {
  problems.push(`the film is ${filmSeconds.toFixed(1)}s but the recorder's schedule ends at ${sched.endSeconds.toFixed(1)}s`);
}

let md = `| line | ring on target (s) | voice begins (s) | offset (s) | action done (s) | line ends (s) | target proved visible, ring on it | result |\n|---|---|---|---|---|---|---|---|\n`;
for (const { m, heard, offset, verdict } of rows) {
  md += `| ${m.id} | ${m.lineOn.toFixed(2)} | ${heard === undefined ? '-' : heard.toFixed(2)} | ${offset === null ? '-' : offset.toFixed(2)} | ` +
        `${m.actionEnd.toFixed(2)} | ${(m.lineOn + m.seconds).toFixed(2)} | ${m.ring ? 'yes (at the start and at the end of the scene)' : 'no ring in this scene'} | ${verdict} |\n`;
}
md += `\nLimit ${LIMIT}s. Film ${Number.isFinite(filmSeconds) ? filmSeconds.toFixed(1) : '?'}s, schedule ${sched.endSeconds.toFixed(1)}s. ` +
      `A line is spoken only once its ring is on its target, and the next scene starts only when both the action and the line have finished.\n`;
md += problems.length ? `\nFAILED:\n${problems.map((p) => `- ${p}`).join('\n')}\n` : '\nEvery line starts within the limit of its ring being on its target.\n';
fs.writeFileSync(path.join(OUT, 'sync-table.md'), md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Sync check (voice against picture)\n${md}\n`);
console.log(md);
process.exit(problems.length ? 1 : 0);
