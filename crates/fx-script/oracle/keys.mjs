// A check of the `audio` argument against the fork's own test.
//
// The fork test `tests/test_audio_scripts.js` has the function `engineAudio`: the authors of
// the fork wrote it as the copy of `audioViewToVariant` of the engine. This file reads that
// function from the fork at run time, and compares the name and the type of each field with
// the `audio` argument that the Rust host gave to the probe script.
//
// Use: node keys.mjs <tests/test_audio_scripts.js of the fork> <inputs.json of a run, in the folder of temporary files>

import fs from 'node:fs';

const [forkTest, inputsPath] = process.argv.slice(2);
const text = fs.readFileSync(forkTest, 'utf8');
const start = text.indexOf('function engineAudio(');
const engineAudio = new Function(text.slice(start, text.indexOf('\n}\n', start) + 2) + '\nreturn engineAudio;')();
const fork = engineAudio({ tempoValid: true, bpm: 120, pitchHz: 220 });
const seen = JSON.parse(fs.readFileSync(inputsPath, 'utf8')).probe.host_seen.map(frame => JSON.parse(frame).audio);

const kind = value => (Array.isArray(value) ? 'array' : typeof value);
const fields = (value, place = 'audio') => (value !== null && kind(value) === 'object'
    ? Object.keys(value).flatMap(key => fields(value[key], place + '.' + key))
    : [place + ': ' + kind(value)]);
const ofFork = new Set(fields(fork));
let wrong = 0;
seen.forEach((audio, frame) => {
    const ofHost = new Set(fields(audio));
    for (const field of ofFork) if (!ofHost.has(field)) { wrong++; console.log(`frame ${frame}: the host does not give ${field}`); }
    for (const field of ofHost) if (!ofFork.has(field)) { wrong++; console.log(`frame ${frame}: the fork does not give ${field}`); }
});
console.log(`fields of the fork: ${ofFork.size}; frames of the host: ${seen.length}; fields that are not equal: ${wrong}`);
console.log(`version ${fork.version} in the fork, ${seen[0].version} in the host; status "${fork.status}" in the fork, "${seen[0].status}" in the host`);
process.exit(wrong === 0 ? 0 : 1);
