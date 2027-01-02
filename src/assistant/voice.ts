/**
 * Voice for the assistant. Recording and noticing when someone starts and stops talking happen on the device; the
 * recording goes to the Atlas API to become text, the answer comes back as sound. Nothing recorded is kept.
 */
import { speech, transcribe } from './relay.ts';

export const voiceSupported = (): boolean => typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

const MAX_TAKE_MS = 90_000;

/** What MediaRecorder writes here, as the API names it. Safari writes MP4, the others WebM (or Ogg). */
export function formatOf(mime: string): string {
  return /mp4|aac|m4a/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : 'webm';
}

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function microphoneProblem(err: unknown): string {
  const name = (err as { name?: string }).name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Atlas may not use the microphone. Allow it for this site in your browser settings, then try again.';
  if (name === 'NotFoundError') return 'No microphone was found.';
  return 'The microphone could not be opened.';
}

const openMicrophone = (): Promise<MediaStream> => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });

class Take {
  private readonly chunks: Blob[] = [];
  private readonly recorder: MediaRecorder;
  constructor(stream: MediaStream) {
    this.recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32_000 });
    this.recorder.ondataavailable = (e) => this.chunks.push(e.data);
    this.recorder.start();
  }
  stop(): Promise<Blob> {
    return new Promise((resolve) => {
      const done = (): void => resolve(new Blob(this.chunks, { type: this.recorder.mimeType }));
      if (this.recorder.state === 'inactive') return done();
      this.recorder.onstop = done;
      this.recorder.stop();
    });
  }
}

/* ------------------------------------------------------------------ dictation: speak instead of typing */

export interface Dictation {
  /** Stops and returns what was said. */
  finish: () => Promise<{ ok: true; text: string } | { ok: false; message: string }>;
  cancel: () => void;
}

export async function dictate(): Promise<Dictation | string> {
  let stream: MediaStream;
  try {
    stream = await openMicrophone();
  } catch (err) {
    return microphoneProblem(err);
  }
  const take = new Take(stream);
  const close = (): void => stream.getTracks().forEach((t) => t.stop());
  return {
    finish: async () => {
      const blob = await take.stop();
      close();
      return transcribe(await base64(blob), formatOf(blob.type));
    },
    cancel: () => {
      void take.stop();
      close();
    },
  };
}

/* ------------------------------------------------------------------ hearing when someone talks */

/**
 * Turns loudness, read every TICK_MS, into "started" and "stopped" talking. It learns the room's own noise, so a fan
 * is not speech; a click is too short to count, and a breath between words does not end the sentence.
 */
export const TICK_MS = 50;
const START_MS = 150;
const END_MS = 1100;
export class SpeechDetector {
  private floor = 0.01;
  private loudFor = 0;
  private quietFor = 0;
  talking = false;

  feed(level: number): 'started' | 'stopped' | null {
    const threshold = Math.max(0.018, this.floor * (this.talking ? 2 : 3));
    const loud = level > threshold;
    // The room's noise is followed slowly upwards and quickly downwards, and not while someone talks.
    if (!this.talking) this.floor += (level - this.floor) * (level < this.floor ? 0.3 : 0.02);
    if (loud) {
      this.loudFor += TICK_MS;
      this.quietFor = 0;
    } else {
      this.quietFor += TICK_MS;
      if (this.quietFor >= 100) this.loudFor = 0;
    }
    if (!this.talking && this.loudFor >= START_MS) {
      this.talking = true;
      return 'started';
    }
    if (this.talking && this.quietFor >= END_MS) {
      this.talking = false;
      this.loudFor = 0;
      return 'stopped';
    }
    return null;
  }
}

/* ------------------------------------------------------------------ speaking */

/** An answer in pieces short enough to start playing soon; markdown and links are not read out. */
export function spokenPieces(text: string): string[] {
  const plain = text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>|]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/^\s*[-•]\s*/gm, '')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/([.!?:;,])\s*\./g, '$1')
    .trim();
  const sentences = plain.match(/[^.!?。！？]+(?:[.!?。！？]+|$)(?:\s|$)?/g) ?? [];
  const out: string[] = [];
  for (const s of sentences.map((x) => x.trim()).filter((x) => /[\p{L}\p{N}]/u.test(x))) {
    const last = out.at(-1);
    // The first sentence goes alone, so the voice starts quickly; later ones travel together.
    if (last && out.length > 1 && last.length + s.length < 240) out[out.length - 1] = last + ' ' + s;
    else for (let i = 0; i < s.length; i += 1000) out.push(s.slice(i, i + 1000));
  }
  return out;
}

/** The server's voice reads Latin-script languages; others use the device's own voice. */
const latin = (text: string): boolean => (text.match(/\p{Script=Latin}/gu)?.length ?? 0) >= (text.match(/\p{L}/gu)?.length ?? 0) / 2;

/** The device's own voice. Only voices on the device: a browser's "online" ones send the text to its maker. */
function deviceSpeak(text: string, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof speechSynthesis === 'undefined' || signal.aborted) return resolve(false);
    const wanted = /\p{Script=Cyrillic}/u.test(text) ? 'ru' : /\p{Script=Arabic}/u.test(text) ? 'ar' : latin(text) ? 'en' : '';
    const voice = speechSynthesis.getVoices().find((v) => v.localService && v.lang.toLowerCase().startsWith(wanted));
    if (!voice) return resolve(false);
    const say = new SpeechSynthesisUtterance(text);
    say.voice = voice;
    say.lang = voice.lang;
    say.onend = () => resolve(true);
    say.onerror = () => resolve(false);
    signal.addEventListener('abort', () => speechSynthesis.cancel(), { once: true });
    speechSynthesis.speak(say);
  });
}

/* ------------------------------------------------------------------ the conversation */

export type TalkState = 'starting' | 'listening' | 'hearing' | 'thinking' | 'speaking' | 'muted' | 'ended';

export interface TalkEvents {
  onState: (state: TalkState) => void;
  /** 0 to 1, for the moving circle. */
  onLevel: (level: number) => void;
  onProblem: (message: string | null) => void;
  /** Sends what was said to the assistant; resolves with its answer in words ('' when it gave none). */
  ask: (said: string) => Promise<string>;
}

/** A hands-free conversation: listens, answers aloud, listens again, until it is ended. */
export class Talk {
  private state: TalkState = 'starting';
  private stream: MediaStream | null = null;
  private audio: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private take: Take | null = null;
  private takeStarted = 0;
  private detector = new SpeechDetector();
  private speaking: AbortController | null = null;
  private readonly events: TalkEvents;

  constructor(events: TalkEvents) {
    this.events = events;
  }

  private set(state: TalkState): void {
    if (this.state === 'ended') return;
    this.state = state;
    this.events.onState(state);
  }

  private get over(): boolean {
    return this.state === 'ended';
  }

  /** Call from a tap: phones let a page make sound only after one. */
  async start(): Promise<void> {
    this.audio = new AudioContext();
    void this.audio.resume();
    try {
      this.stream = await openMicrophone();
    } catch (err) {
      this.events.onProblem(microphoneProblem(err));
      this.end();
      return;
    }
    if (this.over) {
      this.stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const analyser = this.audio.createAnalyser();
    analyser.fftSize = 1024;
    this.audio.createMediaStreamSource(this.stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    this.timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += s * s;
      this.tick(Math.sqrt(sum / samples.length));
    }, TICK_MS);
    this.listen();
  }

  private listen(): void {
    if (this.over || !this.stream) return;
    this.detector = new SpeechDetector();
    this.take = new Take(this.stream);
    this.takeStarted = Date.now();
    this.set('listening');
  }

  private tick(level: number): void {
    if (this.state !== 'listening' && this.state !== 'hearing') return;
    this.events.onLevel(Math.min(1, level * 8));
    const change = this.detector.feed(level);
    const age = Date.now() - this.takeStarted;
    if (change === 'started') {
      this.set('hearing');
      this.events.onProblem(null);
    } else if (change === 'stopped' || (this.state === 'hearing' && age > MAX_TAKE_MS)) void this.answer();
    // Silence is not kept: the recording starts over while nobody talks.
    else if (this.state === 'listening' && age > 15_000 && this.take) {
      void this.take.stop();
      this.take = new Take(this.stream!);
      this.takeStarted = Date.now();
    }
  }

  private async answer(): Promise<void> {
    const take = this.take;
    if (!take) return;
    this.take = null;
    this.set('thinking');
    this.events.onLevel(0);
    const blob = await take.stop();
    const heard = await transcribe(await base64(blob), formatOf(blob.type));
    if (this.over) return;
    if (!heard.ok) {
      this.events.onProblem(heard.message);
      return this.next();
    }
    if (!/[\p{L}\p{N}]/u.test(heard.text)) return this.next();
    const reply = await this.events.ask(heard.text);
    if (this.over) return;
    if (reply) await this.say(reply);
    this.next();
  }

  /** Back to listening, unless muted or ended meanwhile. */
  private next(): void {
    if (this.state !== 'muted') this.listen();
  }

  private async say(text: string): Promise<void> {
    const pieces = spokenPieces(text);
    const stop = new AbortController();
    this.speaking = stop;
    this.set('speaking');
    // The next piece is fetched while this one plays, so there is no gap.
    const fetchPiece = (i: number): Promise<Blob | string> | null => (pieces[i] && latin(pieces[i]) ? speech(pieces[i], stop.signal) : null);
    let coming = fetchPiece(0);
    for (let i = 0; i < pieces.length && !stop.signal.aborted; i++) {
      const now = coming;
      coming = fetchPiece(i + 1);
      const sound = now ? await now : null;
      if (stop.signal.aborted) break;
      const played = sound instanceof Blob ? await this.play(sound, stop.signal) : false;
      if (!played && !stop.signal.aborted && !(await deviceSpeak(pieces[i]!, stop.signal)) && !stop.signal.aborted) {
        this.events.onProblem(typeof sound === 'string' ? sound : 'This device has no voice for that language. The answer is in the chat.');
        break;
      }
    }
    stop.abort();
    if (this.speaking === stop) this.speaking = null;
  }

  private async play(blob: Blob, signal: AbortSignal): Promise<boolean> {
    const audio = this.audio;
    if (!audio) return false;
    try {
      const buffer = await audio.decodeAudioData(await blob.arrayBuffer());
      if (signal.aborted) return true;
      await audio.resume();
      await new Promise<void>((resolve) => {
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.connect(audio.destination);
        source.onended = () => resolve();
        signal.addEventListener('abort', () => {
          try {
            source.stop();
          } catch {
            // It had already finished.
          }
          resolve();
        }, { once: true });
        source.start();
      });
      return true;
    } catch {
      return false;
    }
  }

  /** Cuts the spoken answer short; it listens again at once. */
  interrupt(): void {
    this.speaking?.abort();
  }

  /** Muted, the microphone is off; the chat keeps any answer on its way. */
  mute(on: boolean): void {
    if (this.over) return;
    for (const t of this.stream?.getAudioTracks() ?? []) t.enabled = !on;
    if (on) {
      this.speaking?.abort();
      void this.take?.stop();
      this.take = null;
      this.events.onLevel(0);
      this.set('muted');
    } else if (this.state === 'muted') this.listen();
  }

  end(): void {
    if (this.over) return;
    this.set('ended');
    this.state = 'ended';
    if (this.timer) clearInterval(this.timer);
    this.speaking?.abort();
    void this.take?.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.audio?.close();
  }
}
