// The app's own recordings: mono 16-bit PCM WAVE.
export class WaveError extends Error {
  constructor() { super('录音格式不支持：需要应用录制的 WAVE（PCM）音频。'); this.name = 'WaveError' }
}
/** An oral lasts 30 minutes at most (DALF C1); several conversations of one oral may add up to more. */
export const MAX_WAVE_SECONDS = 60 * 60

/** A mono 16-bit PCM WAVE as the app records it → { sampleRate, data } (the samples' bytes). */
export function readPcm16Wave(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') throw new WaveError()
  let format, data
  for (let offset = 12; offset + 8 <= buffer.length;) {
    const id = buffer.toString('ascii', offset, offset + 4), size = buffer.readUInt32LE(offset + 4), start = offset + 8, end = start + size
    if (end > buffer.length) throw new WaveError()
    if (id === 'fmt ' && size >= 16) format = { encoding: buffer.readUInt16LE(start), channels: buffer.readUInt16LE(start + 2), sampleRate: buffer.readUInt32LE(start + 4), bits: buffer.readUInt16LE(start + 14) }
    else if (id === 'data') data = buffer.subarray(start, end)
    offset = end + (size % 2)
  }
  if (!format || format.encoding !== 1 || format.bits !== 16 || format.channels !== 1 || format.sampleRate < 8_000 || format.sampleRate > 96_000 || !data?.length || data.length % 2) throw new WaveError()
  return { sampleRate: format.sampleRate, data }
}
