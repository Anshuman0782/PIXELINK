import { breathe } from '../engine/breathe';
import type { AudioCodec, VideoCodec } from 'mediabunny';
import type { Renderer } from '../engine/renderer';
import type { Shot } from '../engine/shot';

export interface VideoJob {
  width: number; height: number; fps: number; duration: number; container: 'mp4' | 'webm'; quality: number; shutter: boolean;
  audio: AudioBuffer | null; volume: number;
  shot: (t: number) => Shot;
  /** Gets anything the next few frames need ready, so no frame is drawn early. */
  ready?: (shots: Shot[]) => Promise<void>;
}
export interface VideoResult { blob: Blob; ext: string; codec: string; silent: boolean }
export const videoSupported = () => typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

/** Letters are fine, high-contrast detail, so this asks for more bits than ordinary footage needs. */
export const bitrateFor = (w: number, h: number, fps: number, q: number) => Math.round(w * h * Math.pow(fps / 30, 0.7) * (3.2 + q * 7.5));

/** Renders every frame in order, however long it takes, so the file never drops one. */
export async function exportVideo(r: Renderer, job: VideoJob, signal: AbortSignal, onProgress: (done: number, total: number) => void): Promise<VideoResult> {
  const mb = await import('mediabunny');
  const { width, height, fps, duration } = job, bitrate = bitrateFor(width, height, fps, job.quality);
  let webm = job.container === 'webm';
  const pick = (w: boolean): Promise<VideoCodec | null> => mb.getFirstEncodableVideoCodec(w ? ['vp9', 'av1', 'vp8'] : ['avc', 'hevc', 'av1'], { width, height, frameRate: fps, quality: new mb.Quality({ bitrate }) });
  let codec = await pick(webm);
  if (!codec) { codec = await pick(!webm); if (codec) webm = !webm; }
  if (!codec) throw new Error(`This browser can't encode ${width} × ${height} video. Try a smaller size.`);

  let audio: AudioBuffer | null = job.audio, audioCodec: AudioCodec | null = null;
  if (audio) {
    audioCodec = await mb.getFirstEncodableAudioCodec(webm ? ['opus', 'vorbis'] : ['aac', 'opus'], { numberOfChannels: 2, sampleRate: audio.sampleRate });
    if (!audioCodec) audio = null;
  }
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: webm ? new mb.WebMOutputFormat() : new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const video = new mb.CanvasSource(r.canvas, { codec, quality: new mb.Quality({ bitrate }), keyFrameInterval: 2, latencyMode: 'quality' });
  output.addVideoTrack(video, { frameRate: fps });
  let sound: InstanceType<typeof mb.AudioBufferSource> | null = null;
  if (audio && audioCodec) { sound = new mb.AudioBufferSource({ codec: audioCodec, quality: new mb.Quality({ bitrate: 192000 }) }); output.addAudioTrack(sound); }

  const total = Math.max(1, Math.round(duration * fps)), gate = { x: 0, y: 0, w: width, h: height };
  try {
    await output.start();
    if (sound && audio) {
      const scaled = new AudioBuffer({ length: Math.min(audio.length, Math.round(job.duration * audio.sampleRate)), numberOfChannels: 2, sampleRate: audio.sampleRate });
      for (let c = 0; c < 2; c++) { const s = audio.getChannelData(Math.min(c, audio.numberOfChannels - 1)), d = scaled.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = s[i] * job.volume; }
      await sound.add(scaled); sound.close();
    }
    let breath = performance.now();
    for (let i = 0; i < total; i++) {
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      const t = i / fps;
      if (job.ready && i % 8 === 0) await job.ready([0, 3, 6, 9].map((k) => job.shot(Math.min(duration, t + k / fps))));
      // A 180-degree shutter: several moments spread over half the frame's time.
      const shots = job.shutter ? Array.from({ length: 6 }, (_, k) => job.shot(Math.min(duration, t + ((k - 2.5) / 6) * (0.5 / fps)))) : [job.shot(t)];
      r.frame(shots, width, height, gate, { seed: i * 7 });
      await video.add(t, 1 / fps);
      onProgress(i + 1, total);
      if (performance.now() - breath > 40) { await breathe(); breath = performance.now(); }
    }
    video.close();
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  }
  return { blob: new Blob([target.buffer!], { type: webm ? 'video/webm' : 'video/mp4' }), ext: webm ? 'webm' : 'mp4', codec, silent: !!job.audio && !audio };
}

export function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
