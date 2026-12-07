#!/usr/bin/env node
'use strict';
// The member walkthrough film says the owner's words and nobody else's (owner, 7 Dec 2026; docs/AGREED-2026-12-07-member-film.md).
//
// The owner approved eight scenes of words. video/script.json cuts each scene into shots, so that every control used is shown
// close; this check reads the shots of one scene back to back and demands that they spell EXACTLY the words in the AGREED file.
// A word added, dropped or changed in either file fails the build. It also fails when a scene of the AGREED file has no shots,
// and when the film has a shot that belongs to no agreed scene.
//
//   node scripts/check-film-words.js              check
//   node scripts/check-film-words.js --self-test  prove it can fail

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const AGREED = path.join(ROOT, 'docs', 'AGREED-2026-12-07-member-film.md');
const SCRIPT = path.join(ROOT, 'video', 'script.json');
const FILM = 'member-walkthrough';

const squash = (text) => text.replace(/\s+/g, ' ').trim();

function agreedScenes(markdown) {
  const scenes = {};
  for (const line of markdown.split('\n')) {
    const m = line.match(/^(\d+)\.\s+\*\*[^*]+\*\*\s+"(.+)"\s*$/);
    if (m) scenes[m[1]] = squash(m[2]);
  }
  return scenes;
}

function filmScenes(script) {
  const film = script.films[FILM];
  if (!film) return { error: `video/script.json has no film "${FILM}"` };
  const scenes = {};
  for (const shot of film.scenes) {
    const m = shot.id.match(/^w(\d+)-/);
    if (!m) return { error: `shot "${shot.id}" does not belong to a numbered scene (wN-...)` };
    scenes[m[1]] = (scenes[m[1]] ? scenes[m[1]] + ' ' : '') + squash(shot.say.en);
  }
  if (film.languages && (film.languages.length !== 1 || film.languages[0] !== 'en')) {
    return { error: 'the film is English only for now (owner, 7 Dec 2026)' };
  }
  if (film.scenes.some((s) => Object.keys(s.say).some((k) => k !== 'en'))) {
    return { error: 'a shot carries a line in another language; the owner is never shown Spanish yet' };
  }
  return { scenes };
}

function check(markdown, script) {
  const problems = [];
  const agreed = agreedScenes(markdown);
  const film = filmScenes(script);
  if (film.error) return [film.error];
  if (Object.keys(agreed).length !== 8) problems.push(`the AGREED file lists ${Object.keys(agreed).length} scenes, not 8`);
  for (const [n, words] of Object.entries(agreed)) {
    if (!(n in film.scenes)) problems.push(`scene ${n} has no shots in the film`);
    else if (film.scenes[n] !== words) {
      problems.push(`scene ${n} differs.\n    agreed: ${words}\n    film:   ${film.scenes[n]}`);
    }
  }
  for (const n of Object.keys(film.scenes)) if (!(n in agreed)) problems.push(`the film has shots for scene ${n}, which the AGREED file does not list`);
  return problems;
}

function main() {
  const markdown = fs.readFileSync(AGREED, 'utf8');
  const script = JSON.parse(fs.readFileSync(SCRIPT, 'utf8'));

  if (process.argv.includes('--self-test')) {
    const bad = JSON.parse(JSON.stringify(script));
    bad.films[FILM].scenes[1].say.en = bad.films[FILM].scenes[1].say.en.replace('Sign in', 'Log in');
    const dropped = JSON.parse(JSON.stringify(script));
    dropped.films[FILM].scenes = dropped.films[FILM].scenes.filter((s) => !s.id.startsWith('w7-'));
    const spanish = JSON.parse(JSON.stringify(script));
    spanish.films[FILM].scenes[0].say.es = 'x';
    const cases = [['a changed word', bad], ['a missing scene', dropped], ['a Spanish line', spanish]];
    let failed = false;
    if (check(markdown, script).length) { console.error('self-test: the real film should pass and does not'); failed = true; }
    for (const [name, broken] of cases) {
      if (!check(markdown, broken).length) { console.error(`self-test: ${name} was not caught`); failed = true; }
    }
    if (failed) process.exit(1);
    console.log('film words: self-test passed (the real film passes; three broken copies are each caught)');
    return;
  }

  const problems = check(markdown, script);
  if (problems.length) {
    console.error('film words: the film does not say what the owner approved:\n  ' + problems.join('\n  '));
    process.exit(1);
  }
  console.log('film words: the shots of all 8 scenes spell exactly the words in docs/AGREED-2026-12-07-member-film.md');
}

main();
