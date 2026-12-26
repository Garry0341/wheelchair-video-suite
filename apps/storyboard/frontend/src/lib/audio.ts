/** 使用原生 Web Audio API decodeAudioData 提取竖向静态波形峰值（零视频解码器） */
const peakCache = new Map<string, number[]>();

export async function decodeAudioPeaks(url: string, buckets = 140): Promise<number[]> {
  const cacheKey = `${url}::${buckets}`;
  if (peakCache.has(cacheKey)) return peakCache.get(cacheKey)!;

  const res = await fetch(url);
  if (!res.ok) throw new Error('音频读取失败');
  const buf = await res.arrayBuffer();

  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(buf);
    const ch0 = decoded.getChannelData(0);
    const step = Math.max(1, Math.floor(ch0.length / buckets));
    const peaks: number[] = [];
    let maxPeak = 0.01;
    for (let i = 0; i < buckets; i++) {
      const start = i * step;
      const end = Math.min(ch0.length, start + step);
      let sum = 0;
      for (let j = start; j < end; j++) {
        const v = Math.abs(ch0[j]);
        if (v > sum) sum = v;
      }
      peaks.push(sum);
      if (sum > maxPeak) maxPeak = sum;
    }
    const normalized = peaks.map((p) => Math.max(0.06, p / maxPeak));
    peakCache.set(cacheKey, normalized);
    return normalized;
  } finally {
    await ctx.close().catch(() => {});
  }
}
