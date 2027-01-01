//! The test sounds: 30,000 samples for each second, 1 channel, whole blocks of 500 samples,
//! and the SHA-256 of their bytes.
//!
//! Each sound comes from fixed numbers, with no random source and no clock. The 6 drum
//! sounds come from `spikes/audio-compare/src/corpus.rs`, and `gate_gaps`, `silence_music`
//! and `tempo_90_128` from `spikes/aubio-link/examples/corpus.rs`. The fork analysed the
//! bytes of these sounds: a reference file names their SHA-256, and a test checks it first.

use audio::HOP;
use std::f64::consts::{SQRT_2, TAU};

const RATE: usize = 30_000;

/// The ids of the test sounds.
pub const IDS: [&str; 9] = [
    "click_120",
    "house_128",
    "break_174",
    "step_100_126",
    "breakdown_124",
    "quiet_110",
    "gate_gaps",
    "silence_music",
    "tempo_90_128",
];

/// The samples of a test sound. The sounds of `IDS` have a reference of the fork. The others
/// are for the tests of the crate alone: `click_40`, `waltz_120`, `tone_2000` and
/// `silence_10`.
pub fn samples(id: &str) -> Vec<f32> {
    match id {
        "click_40" => link(clicks(
            30,
            &(0..20).map(|beat| beat * 45_000).collect::<Vec<_>>(),
        )),
        "waltz_120" => link(waltz_120()),
        "tone_2000" => link(tone(2000.0, 10)),
        "silence_10" => link(silence(10)),
        "gate_gaps" => link(gate_gaps()),
        "silence_music" => link(silence_music()),
        "tempo_90_128" => link(tempo_90_128()),
        _ => drums(id).0,
    }
}

/// The sample of each true beat of a drum sound.
pub fn beats(id: &str) -> Vec<usize> {
    drums(id).1
}

/// The samples in blocks.
pub fn blocks(samples: &[f32]) -> Vec<[f32; HOP]> {
    samples.as_chunks::<HOP>().0.to_vec()
}

/// The bytes of the samples as the fork read them: `f32`, the low byte first.
pub fn bytes(samples: &[f32]) -> Vec<u8> {
    samples
        .iter()
        .flat_map(|sample| sample.to_le_bytes())
        .collect()
}

/// The samples of a PCM file of `f32` values, the low byte first.
pub fn read(bytes: &[u8]) -> Vec<f32> {
    let samples = bytes.as_chunks::<4>().0.iter();
    samples.map(|sample| f32::from_le_bytes(*sample)).collect()
}

/// A fixed generator of noise from -1 to 1.
struct Noise(u32);

impl Noise {
    fn next(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        f64::from(self.0) / f64::from(u32::MAX) * 2.0 - 1.0
    }
}

fn seconds(samples: usize) -> f64 {
    samples as f64 / RATE as f64
}

// The drum sounds of `audio-compare`: 30 s each.

const SECONDS: usize = 30;

/// A part of a sound with one tempo. `from` and `to` are in samples.
#[derive(Clone, Copy)]
struct Span {
    from: usize,
    to: usize,
    bpm: f64,
}

/// The sample of each beat of a span.
fn beats_of(span: Span) -> Vec<usize> {
    let step = 60.0 / span.bpm * RATE as f64;
    (0_u32..)
        .map(|beat| span.from + (f64::from(beat) * step).round() as usize)
        .take_while(|at| *at < span.to)
        .collect()
}

/// The sound while it is made.
struct Mix {
    samples: Vec<f64>,
    noise: Noise,
}

impl Mix {
    fn new() -> Self {
        Self {
            samples: vec![0.0; SECONDS * RATE],
            noise: Noise(0x2545_F491),
        }
    }

    /// Adds `voice(t)` from the sample `at` for `length_s` seconds.
    fn add(&mut self, at: usize, length_s: f64, mut voice: impl FnMut(f64, &mut Noise) -> f64) {
        let end = (at + (length_s * RATE as f64) as usize).min(self.samples.len());
        for index in at..end {
            let value = voice(seconds(index - at), &mut self.noise);
            if let Some(sample) = self.samples.get_mut(index) {
                *sample += value;
            }
        }
    }

    /// A kick: a sine that falls from 120 Hz to 50 Hz, and a short click.
    fn kick(&mut self, at: usize) {
        self.add(at, 0.4, |t, noise| {
            let phase = TAU * (50.0 * t + 70.0 * 0.03 * (1.0 - (-t / 0.03).exp()));
            0.8 * phase.sin() * (-t / 0.12).exp() + 0.3 * noise.next() * (-t / 0.002).exp()
        });
    }

    /// A snare: noise that decays, and a tone at 185 Hz.
    fn snare(&mut self, at: usize) {
        self.add(at, 0.25, |t, noise| {
            0.5 * noise.next() * (-t / 0.06).exp()
                + 0.3 * (TAU * 185.0 * t).sin() * (-t / 0.04).exp()
        });
    }

    /// A hi-hat: noise with its low part removed.
    fn hat(&mut self, at: usize, decay_s: f64, level: f64) {
        let mut last = 0.0;
        self.add(at, 5.0 * decay_s, |t, noise| {
            let next = noise.next();
            let high = next - last;
            last = next;
            level * high * (-t / decay_s).exp()
        });
    }

    /// A bass note with 3 harmonics.
    fn bass(&mut self, at: usize, hz: f64, length_s: f64) {
        self.add(at, length_s + 0.1, |t, _| {
            let rise = (t / 0.005).min(1.0);
            let fall = if t > length_s {
                (-(t - length_s) / 0.03).exp()
            } else {
                1.0
            };
            let tone = (TAU * hz * t).sin()
                + 0.5 * (TAU * 2.0 * hz * t).sin()
                + 0.25 * (TAU * 3.0 * hz * t).sin();
            0.3 * rise * fall * tone
        });
    }

    /// A chord that holds from `from` to `to`, with a slow swell.
    fn pad(&mut self, from: usize, to: usize) {
        const CHORD_HZ: [f64; 4] = [220.0, 277.18, 329.63, 415.30];
        self.add(from, seconds(to - from), |t, _| {
            let chord: f64 = CHORD_HZ.iter().map(|hz| (TAU * hz * t).sin()).sum();
            0.03 * (1.0 + 0.3 * (TAU * 0.25 * t).sin()) * chord
        });
    }

    /// The samples with the largest at `peak`.
    fn done(self, peak: f64) -> Vec<f32> {
        let largest = self
            .samples
            .iter()
            .fold(0.0_f64, |largest, sample| largest.max(sample.abs()));
        let scale = if largest > 0.0 { peak / largest } else { 0.0 };
        self.samples
            .iter()
            .map(|sample| (sample * scale) as f32)
            .collect()
    }
}

/// Which drums a bar has.
#[derive(Clone, Copy, PartialEq)]
enum Drums {
    /// A kick on each beat, a snare on beat 2 and 4, hi-hats, and a bass note off the beat.
    House,
    /// A kick on beat 1 and between beat 2 and 3, a snare on beat 2 and 4, hi-hats.
    Break,
    /// Hi-hats only: the part of a song with no kick.
    Hats,
}

const BASS_HZ: [f64; 4] = [55.0, 55.0, 65.41, 49.0];

/// Adds the drums of each beat of `beats`. `first` is the number of the first beat.
fn play(mix: &mut Mix, beats: &[usize], first: usize, bpm: f64, drums: Drums) {
    let beat = (60.0 / bpm * RATE as f64) as usize;
    for (count, at) in beats.iter().enumerate() {
        let in_bar = (first + count) % 4;
        let (half, quarter) = (at + beat / 2, beat / 4);
        match drums {
            Drums::House => {
                mix.kick(*at);
                if in_bar % 2 == 1 {
                    mix.snare(*at);
                }
                mix.bass(half, BASS_HZ[(first + count) / 4 % 4], 60.0 / bpm * 0.4);
            }
            Drums::Break => {
                if in_bar == 0 {
                    mix.kick(*at);
                }
                if in_bar == 1 {
                    mix.kick(half);
                }
                if in_bar % 2 == 1 {
                    mix.snare(*at);
                }
            }
            Drums::Hats => {}
        }
        mix.hat(half, 0.06, 0.15);
        for step in [0, 1, 3] {
            mix.hat(at + step * quarter, 0.015, 0.1);
        }
    }
}

fn sound(parts: &[(Span, Drums)], peak: f64) -> (Vec<f32>, Vec<usize>) {
    let mut mix = Mix::new();
    let (mut beats, mut spans): (Vec<usize>, Vec<Span>) = (Vec::new(), Vec::new());
    for (span, drums) in parts {
        let own = beats_of(*span);
        // A part with the tempo of the part before it continues the count of the beats.
        let first = if spans.last().is_some_and(|last| last.bpm == span.bpm) {
            beats.len()
        } else {
            0
        };
        play(&mut mix, &own, first, span.bpm, *drums);
        beats.extend(own);
        spans.push(*span);
    }
    if let (Some(first), Some(last)) = (spans.first(), spans.last()) {
        mix.pad(first.from, last.to);
    }
    (mix.done(peak), beats)
}

fn at(second: f64) -> usize {
    (second * RATE as f64) as usize
}

fn drums(id: &str) -> (Vec<f32>, Vec<usize>) {
    let end = SECONDS * RATE;
    let whole = |from: f64, bpm: f64| Span {
        from: at(from),
        to: end,
        bpm,
    };
    // The breakdown keeps the beat grid: the first beat after it is on the grid of the part
    // before it.
    let grid = |from: f64, to: f64, bpm: f64| {
        let step = 60.0 / bpm * RATE as f64;
        let first = ((at(from) - at(0.5)) as f64 / step).ceil();
        Span {
            from: at(0.5) + (first * step).round() as usize,
            to: at(to),
            bpm,
        }
    };
    let house = Drums::House;
    match id {
        "click_120" => sound(&[(whole(0.5, 120.0), house)], 0.89),
        "house_128" => sound(&[(whole(0.5, 128.0), house)], 0.89),
        "break_174" => sound(&[(whole(0.5, 174.0), Drums::Break)], 0.89),
        "step_100_126" => {
            let slow = Span {
                from: at(0.5),
                to: at(14.0),
                bpm: 100.0,
            };
            sound(&[(slow, house), (whole(14.0, 126.0), house)], 0.89)
        }
        "breakdown_124" => sound(
            &[
                (grid(0.5, 10.0, 124.0), house),
                (grid(10.0, 20.0, 124.0), Drums::Hats),
                (grid(20.0, SECONDS as f64, 124.0), house),
            ],
            0.89,
        ),
        "another_song_128_122" => {
            let first = Span {
                from: at(0.5),
                to: at(14.0),
                bpm: 128.0,
            };
            sound(&[(first, house), (whole(14.0, 122.0), house)], 0.89)
        }
        "quiet_110" => sound(&[(whole(3.0, 110.0), house)], 0.89 * 0.0316),
        _ => panic!("{id} is not a test sound"),
    }
}

// The sounds of `aubio-link`.

/// A sound as the fork read it: each sample in the range from -1 to 1, as `f32`.
fn link(sound: Vec<f64>) -> Vec<f32> {
    sound
        .iter()
        .map(|sample| sample.clamp(-1.0, 1.0) as f32)
        .collect()
}

/// A sound of `length_s` seconds with silence in it.
fn silence(length_s: usize) -> Vec<f64> {
    vec![0.0; length_s * RATE]
}

/// Adds a click that is like a kick drum, from `start` to `end` (in samples): a 60 Hz sine
/// that decays, and a short burst of noise.
fn add_click(sound: &mut [f64], start: usize, end: usize, noise: &mut Noise) {
    for (at, sample) in sound.iter_mut().enumerate().take(end).skip(start) {
        let t = seconds(at - start);
        let body = 0.7 * (TAU * 60.0 * t).sin() * (-t / 0.08).exp();
        let burst = 0.25 * noise.next() * (-t / 0.004).exp();
        *sample += body + burst;
    }
}

/// Clicks at each of `starts` (in samples). Each click sounds until the next click starts.
fn clicks(length_s: usize, starts: &[usize]) -> Vec<f64> {
    let mut sound = silence(length_s);
    let mut noise = Noise(0x2545_F491);
    let end = sound.len();
    for (at, start) in starts.iter().enumerate() {
        let next = starts.get(at + 1).copied().unwrap_or(end);
        add_click(&mut sound, *start, next, &mut noise);
    }
    sound
}

/// Clicks at 90 BPM for 16 s, then at 128 BPM to the end at 40 s.
fn tempo_90_128() -> Vec<f64> {
    let change = 16 * RATE;
    let slow = (0..)
        .map(|beat| beat * 20_000)
        .take_while(|start| *start < change);
    let fast = (0_u32..)
        .map(|beat| change + (f64::from(beat) * 14_062.5).round() as usize)
        .take_while(|start| *start < 40 * RATE);
    let starts: Vec<usize> = slow.chain(fast).collect();
    clicks(40, &starts)
}

/// Clicks at 120 BPM in 3/4 time for 30 s: a click on the first beat of each bar, and a
/// short burst of noise on the 2 other beats.
fn waltz_120() -> Vec<f64> {
    const BEAT: usize = 15_000;
    let mut sound = silence(30);
    let mut noise = Noise(0x2545_F491);
    let end = sound.len();
    for start in (0..end).step_by(BEAT) {
        if start % (3 * BEAT) == 0 {
            add_click(&mut sound, start, (start + 3 * BEAT).min(end), &mut noise);
        } else {
            for (at, sample) in sound.iter_mut().enumerate().take(start + 1500).skip(start) {
                *sample += 0.2 * noise.next() * (-seconds(at - start) / 0.01).exp();
            }
        }
    }
    sound
}

/// A sine of `hz` with the amplitude 0.5, for `length_s` seconds.
fn tone(hz: f64, length_s: usize) -> Vec<f64> {
    let mut sound = silence(length_s);
    for (at, sample) in sound.iter_mut().enumerate() {
        *sample = 0.5 * (TAU * hz * seconds(at)).sin();
    }
    sound
}

/// A tone that starts fast and decays with the time constant `decay_s`.
fn note(hz: f64, t: f64, decay_s: f64) -> f64 {
    (t / 0.002).min(1.0) * (-t / decay_s).exp() * (TAU * hz * t).sin()
}

/// Adds tones that are like music at 100 BPM, from the sample `start` to the sample `end`.
/// Each beat has a bass note. Each half beat has a melody note and a hi-hat. A chord swells
/// below them.
fn add_music(sound: &mut [f64], start: usize, end: usize, noise: &mut Noise) {
    const BASS_HZ: [f64; 4] = [55.0, 55.0, 65.41, 73.42];
    const CHORD_HZ: [f64; 3] = [220.0, 261.63, 329.63];
    const MELODY_HZ: [f64; 6] = [440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
    const HALF_BEAT: usize = 9_000;
    let mut last_noise = 0.0;
    for (at, sample) in sound.iter_mut().enumerate().take(end).skip(start) {
        let since = at - start;
        let (half, in_half) = (since / HALF_BEAT, seconds(since % HALF_BEAT));
        let in_beat = seconds(since % (2 * HALF_BEAT));
        let t = seconds(since);
        let bass = BASS_HZ[half / 2 % 4];
        let melody = MELODY_HZ[(half * 3 + half / 4) % 6];
        // The difference of 2 noise values has more high frequencies than the noise.
        let next_noise = noise.next();
        let hiss = next_noise - last_noise;
        last_noise = next_noise;
        let hat = if half % 2 == 1 { 0.1 } else { 0.05 };
        let chord: f64 = CHORD_HZ.iter().map(|hz| (TAU * hz * t).sin()).sum();
        *sample += 0.35 * (note(bass, in_beat, 0.25) + 0.3 * note(2.0 * bass, in_beat, 0.15))
            + 0.05 * (1.0 + 0.3 * (TAU * 0.5 * t).sin()) * chord
            + 0.18 * note(melody, in_half, 0.12)
            + hat * hiss * (-in_half / 0.015).exp();
    }
}

/// 5 s of silence, then 15 s of music.
fn silence_music() -> Vec<f64> {
    let mut sound = silence(20);
    let end = sound.len();
    add_music(&mut sound, 5 * RATE, end, &mut Noise(0x9E37_79B9));
    sound
}

/// A sound that closes and opens the noise gate: 3 s of music, 1.5 s of silence, 2.5 s of
/// music, 1 s of a tone 1 dB below the threshold of the gate (-80 dB), 1 s of the same tone
/// 1 dB above it, and 3 s of music.
fn gate_gaps() -> Vec<f64> {
    let second = RATE;
    let mut sound = silence(12);
    let mut noise = Noise(0x1234_5678);
    add_music(&mut sound, 0, 3 * second, &mut noise);
    add_music(&mut sound, 9 * second / 2, 7 * second, &mut noise);
    for (rms_db, start) in [(-81.0, 7 * second), (-79.0, 8 * second)] {
        let amplitude = 10_f64.powf(rms_db / 20.0) * SQRT_2;
        for (at, sample) in sound
            .iter_mut()
            .enumerate()
            .take(start + second)
            .skip(start)
        {
            *sample += amplitude * (TAU * 480.0 * seconds(at)).sin();
        }
    }
    add_music(&mut sound, 9 * second, 12 * second, &mut noise);
    sound
}

/// The SHA-256 of `bytes` as 64 hex digits (FIPS 180-4).
pub fn sha256(bytes: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a_2f98,
        0x7137_4491,
        0xb5c0_fbcf,
        0xe9b5_dba5,
        0x3956_c25b,
        0x59f1_11f1,
        0x923f_82a4,
        0xab1c_5ed5,
        0xd807_aa98,
        0x1283_5b01,
        0x2431_85be,
        0x550c_7dc3,
        0x72be_5d74,
        0x80de_b1fe,
        0x9bdc_06a7,
        0xc19b_f174,
        0xe49b_69c1,
        0xefbe_4786,
        0x0fc1_9dc6,
        0x240c_a1cc,
        0x2de9_2c6f,
        0x4a74_84aa,
        0x5cb0_a9dc,
        0x76f9_88da,
        0x983e_5152,
        0xa831_c66d,
        0xb003_27c8,
        0xbf59_7fc7,
        0xc6e0_0bf3,
        0xd5a7_9147,
        0x06ca_6351,
        0x1429_2967,
        0x27b7_0a85,
        0x2e1b_2138,
        0x4d2c_6dfc,
        0x5338_0d13,
        0x650a_7354,
        0x766a_0abb,
        0x81c2_c92e,
        0x9272_2c85,
        0xa2bf_e8a1,
        0xa81a_664b,
        0xc24b_8b70,
        0xc76c_51a3,
        0xd192_e819,
        0xd699_0624,
        0xf40e_3585,
        0x106a_a070,
        0x19a4_c116,
        0x1e37_6c08,
        0x2748_774c,
        0x34b0_bcb5,
        0x391c_0cb3,
        0x4ed8_aa4a,
        0x5b9c_ca4f,
        0x682e_6ff3,
        0x748f_82ee,
        0x78a5_636f,
        0x84c8_7814,
        0x8cc7_0208,
        0x90be_fffa,
        0xa450_6ceb,
        0xbef9_a3f7,
        0xc671_78f2,
    ];
    let mut state: [u32; 8] = [
        0x6a09_e667,
        0xbb67_ae85,
        0x3c6e_f372,
        0xa54f_f53a,
        0x510e_527f,
        0x9b05_688c,
        0x1f83_d9ab,
        0x5be0_cd19,
    ];
    let mut message = bytes.to_vec();
    message.push(0x80);
    while message.len() % 64 != 56 {
        message.push(0);
    }
    message.extend_from_slice(&(bytes.len() as u64 * 8).to_be_bytes());
    for chunk in message.as_chunks::<64>().0 {
        let mut w = [0_u32; 64];
        for (word, four) in w.iter_mut().zip(chunk.as_chunks::<4>().0) {
            *word = u32::from_be_bytes(*four);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = state;
        for (k, w) in K.iter().zip(w) {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let choice = (e & f) ^ (!e & g);
            let t1 = h
                .wrapping_add(s1)
                .wrapping_add(choice)
                .wrapping_add(*k)
                .wrapping_add(w);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let majority = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(majority);
            (h, g, f, e, d, c, b, a) = (g, f, e, d.wrapping_add(t1), c, b, a, t1.wrapping_add(t2));
        }
        for (word, add) in state.iter_mut().zip([a, b, c, d, e, f, g, h]) {
            *word = word.wrapping_add(add);
        }
    }
    state.iter().map(|word| format!("{word:08x}")).collect()
}
