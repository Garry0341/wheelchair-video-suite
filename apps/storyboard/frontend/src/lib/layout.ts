import type { Block, EmotionNode, TrackName } from '../types';

const ALL_TRACKS: TrackName[] = ['a_roll', 'b_roll', 'music', 'sfx', 'notes'];

/** 仅对 A 轨执行首尾磁吸（当主轨磁吸开关开启时） */
export function snapARollTrack(blocks: Block[], gap = 0.0): void {
  const aBlocks = blocks.filter((b) => b.track === 'a_roll').sort((a, b) => a.start_sec - b.start_sec);
  let cursor = 0;
  for (const b of aBlocks) {
    const dur = Math.max(0.4, b.end_sec - b.start_sec);
    b.start_sec = Math.round(cursor * 100) / 100;
    b.end_sec = Math.round((cursor + dur) * 100) / 100;
    cursor = b.end_sec + gap;
  }
}

/** 对同一组严格互斥的卡片执行「允许留白 + 禁止叠压 + 级联向下顺推」 */
function resolveGroupMutualExclusion(group: Block[], activeSet: Set<string>): void {
  if (group.length <= 1) return;

  // 按中心点排序，确保拖入或跨过中心点时顺序自然重排
  group.sort((a, b) => {
    const ca = (a.start_sec + a.end_sec) / 2;
    const cb = (b.start_sec + b.end_sec) / 2;
    if (Math.abs(ca - cb) > 1e-3) return ca - cb;
    // 中心点相同时，正在被拖动的卡片排在前面（推开下方旧卡片）
    const aAct = activeSet.has(a.id) ? 0 : 1;
    const bAct = activeSet.has(b.id) ? 0 : 1;
    if (aAct !== bAct) return aAct - bAct;
    return a.start_sec - b.start_sec;
  });

  for (let i = 1; i < group.length; i++) {
    const prev = group[i - 1];
    const cur = group[i];
    if (cur.start_sec < prev.end_sec - 1e-4) {
      const dur = Math.max(0.4, cur.end_sec - cur.start_sec);
      cur.start_sec = Math.round(prev.end_sec * 100) / 100;
      cur.end_sec = Math.round((cur.start_sec + dur) * 100) / 100;
    }
  }
}

/**
 * 唯一通用同轨防重叠函数：
 * - 适用于全部五轨（a_roll / b_roll / music / sfx / notes）
 * - 允许自由留白，但绝对禁止任意两张同轨卡片时间区间重叠
 * - 特例：music 轨的 is_transition=true 转场胶囊不与普通音乐段落互斥（允许跨接接缝），
 *   但两张转场块之间依然严格互斥
 */
export function resolveTrackMutualExclusion(blocks: Block[], track: TrackName, activeIds?: string[]): void {
  const activeSet = new Set(activeIds || []);
  if (track === 'music') {
    const normalMusic = blocks.filter((b) => b.track === 'music' && !b.payload?.is_transition);
    const transitions = blocks.filter((b) => b.track === 'music' && Boolean(b.payload?.is_transition));
    resolveGroupMutualExclusion(normalMusic, activeSet);
    resolveGroupMutualExclusion(transitions, activeSet);
    return;
  }
  const sameTrack = blocks.filter((b) => b.track === track);
  resolveGroupMutualExclusion(sameTrack, activeSet);
}

/** 对全部五轨统一执行防重叠整理（用于加载自愈与任意编辑后收口） */
export function resolveAllTracksMutualExclusion(blocks: Block[], activeIds?: string[]): void {
  for (const track of ALL_TRACKS) {
    resolveTrackMutualExclusion(blocks, track, activeIds);
  }
}

/** 获取同轨中紧邻当前卡片上方的边界（用于顶部边缘向上拉伸时平滑止位，不穿透压叠） */
export function getUpperNeighborEndSec(blocks: Block[], block: Block): number {
  const isTr = block.track === 'music' && Boolean(block.payload?.is_transition);
  let maxEnd = 0;
  for (const b of blocks) {
    if (b.id === block.id || b.track !== block.track) continue;
    if (block.track === 'music' && Boolean(b.payload?.is_transition) !== isTr) continue;
    if (b.end_sec <= block.start_sec + 0.05 && b.end_sec > maxEnd) {
      maxEnd = b.end_sec;
    }
  }
  return maxEnd;
}

/** 获取同轨中紧邻当前卡片下方的边界（用于底部边缘向下拉伸时平滑止位，绝不顶飞下方卡片） */
export function getLowerNeighborStartSec(blocks: Block[], block: Block): number {
  const isTr = block.track === 'music' && Boolean(block.payload?.is_transition);
  let minStart = Infinity;
  for (const b of blocks) {
    if (b.id === block.id || b.track !== block.track) continue;
    if (block.track === 'music' && Boolean(b.payload?.is_transition) !== isTr) continue;
    if (b.start_sec >= block.end_sec - 0.05 && b.start_sec < minStart) {
      minStart = b.start_sec;
    }
  }
  return minStart;
}

/**
 * 缝隙自动适配（绝对不推开其他卡片）：
 * 给定目标落点 [desiredStart, desiredStart + desiredDur]，在同轨已有卡片之间寻找所属空隙：
 * - 若落在某空隙内且放不下，自动将当前卡片折短（裁剪）至 [gapStart, gapEnd]
 * - 若直接压在某张卡片正中间没有空隙，则返回 null
 */
export function fitBlockIntoGap(
  blocks: Block[],
  track: TrackName,
  desiredStart: number,
  desiredDur: number,
  options?: { excludeIds?: string[]; isTransition?: boolean; minDur?: number },
): { start_sec: number; end_sec: number } | null {
  const exclude = new Set(options?.excludeIds || []);
  const isTr = Boolean(options?.isTransition);
  const minDur = options?.minDur ?? 0.5;

  const others = blocks
    .filter((b) => {
      if (exclude.has(b.id) || b.track !== track) return false;
      if (track === 'music' && Boolean(b.payload?.is_transition) !== isTr) return false;
      return true;
    })
    .sort((a, b) => a.start_sec - b.start_sec);

  const safeStart = Math.max(0, desiredStart);
  const safeDur = Math.max(minDur, desiredDur);

  const gaps: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const b of others) {
    if (b.start_sec - cursor >= minDur - 1e-3) {
      gaps.push({ start: cursor, end: b.start_sec });
    }
    cursor = Math.max(cursor, b.end_sec);
  }
  gaps.push({ start: cursor, end: Infinity });

  let chosen = gaps.find((g) => safeStart >= g.start - 0.05 && safeStart < g.end - 0.05);
  if (!chosen) {
    const center = safeStart + safeDur / 2;
    chosen = gaps.find((g) => center >= g.start - 0.05 && center <= g.end + 0.05);
  }
  if (!chosen) return null;

  const gapWidth = chosen.end - chosen.start;
  if (gapWidth < minDur) return null;

  const fitDur = Math.min(safeDur, gapWidth);
  let start = Math.max(chosen.start, safeStart);
  let end = start + fitDur;
  if (end > chosen.end) {
    end = chosen.end;
    start = Math.max(chosen.start, end - fitDur);
  }
  if (end - start < minDur - 1e-3) return null;

  return {
    start_sec: Math.round(start * 100) / 100,
    end_sec: Math.round(end * 100) / 100,
  };
}

/** 顶部柔性插队：当拖动卡片到达 00:00 顶部缓冲带时，顺滑推开同轨重叠的下方卡片 */
export function ripplePushDownAtTop(blocks: Block[], insertedIds: string[], track: TrackName): void {
  const inserted = blocks.filter((b) => insertedIds.includes(b.id) && b.track === track);
  if (inserted.length === 0) return;
  const maxInsertedEnd = inserted.reduce((acc, b) => Math.max(acc, b.end_sec), 0);
  const others = blocks
    .filter((b) => b.track === track && !insertedIds.includes(b.id) && !(track === 'music' && b.payload?.is_transition))
    .sort((a, b) => a.start_sec - b.start_sec);

  let cursor = maxInsertedEnd;
  for (const b of others) {
    if (b.start_sec < cursor) {
      const shift = cursor - b.start_sec;
      b.start_sec = Math.round((b.start_sec + shift) * 100) / 100;
      b.end_sec = Math.round((b.end_sec + shift) * 100) / 100;
    }
    cursor = b.end_sec;
  }
}

/** 检查 M 轨在指定时间点附近是否已经存在转场块（同一处接缝最多只允许放 1 个转场） */
export function hasNearbyMusicTransition(
  blocks: Block[],
  startSec: number,
  durationSec: number,
  excludeId?: string,
  minGapSec = 6.0,
): boolean {
  const newCenter = startSec + durationSec / 2;
  for (const b of blocks) {
    if (b.id === excludeId) continue;
    if (b.track === 'music' && Boolean(b.payload?.is_transition)) {
      const center = (b.start_sec + b.end_sec) / 2;
      if (Math.abs(newCenter - center) < minGapSec) {
        return true;
      }
    }
  }
  return false;
}

/** 弹性锚点跟随：当某张 A 轨卡片时间变动后，同步更新吸附在它上面的所有元素 */
export function applyAnchorsFromARoll(blocks: Block[]): void {
  const aMap = new Map<string, Block>();
  for (const b of blocks) {
    if (b.track === 'a_roll') aMap.set(b.id, b);
  }

  for (const b of blocks) {
    if (b.track === 'b_roll') {
      b.lane = 0;
    }

    if (b.anchor && b.anchor.start_ref) {
      const refStart = aMap.get(b.anchor.start_ref.block_id);
      if (refStart) {
        const base = b.anchor.start_ref.edge === 'end' ? refStart.end_sec : refStart.start_sec;
        const newStart = Math.max(0, Math.round((base + b.anchor.start_ref.offset_sec) * 100) / 100);
        if (b.anchor.mode === 'point' || !b.anchor.end_ref) {
          const dur = Math.max(0.3, b.end_sec - b.start_sec);
          b.start_sec = newStart;
          b.end_sec = Math.round((newStart + dur) * 100) / 100;
        } else {
          const refEnd = aMap.get(b.anchor.end_ref.block_id);
          b.start_sec = newStart;
          if (refEnd) {
            const endBase = b.anchor.end_ref.edge === 'end' ? refEnd.end_sec : refEnd.start_sec;
            const newEnd = Math.round((endBase + b.anchor.end_ref.offset_sec) * 100) / 100;
            b.end_sec = Math.max(newStart + 0.5, newEnd);
          }
        }
      }
    }

    if (b.track === 'music' && Array.isArray(b.payload?.emotion_nodes)) {
      const nodes = b.payload.emotion_nodes as EmotionNode[];
      for (const n of nodes) {
        if (n.anchor_ref) {
          const ref = aMap.get(n.anchor_ref.block_id);
          if (ref) {
            const base = n.anchor_ref.edge === 'end' ? ref.end_sec : ref.start_sec;
            const absSec = base + n.anchor_ref.offset_sec;
            const off = Math.max(0, Math.min(b.end_sec - b.start_sec, absSec - b.start_sec));
            n.offset_sec = Math.round(off * 100) / 100;
          }
        }
      }
    }
  }
}

export interface ARollGap {
  id: string;
  startSec: number;
  endSec: number;
  duration: number;
  nextBlockId: string;
}

export function findARollGaps(blocks: Block[]): ARollGap[] {
  const aBlocks = blocks.filter((b) => b.track === 'a_roll').sort((a, b) => a.start_sec - b.start_sec);
  const gaps: ARollGap[] = [];
  if (aBlocks.length === 0) return gaps;

  if (aBlocks[0].start_sec > 0.6) {
    gaps.push({
      id: `gap_head_${aBlocks[0].id}`,
      startSec: 0,
      endSec: aBlocks[0].start_sec,
      duration: aBlocks[0].start_sec,
      nextBlockId: aBlocks[0].id,
    });
  }
  for (let i = 0; i < aBlocks.length - 1; i++) {
    const cur = aBlocks[i];
    const nxt = aBlocks[i + 1];
    const diff = nxt.start_sec - cur.end_sec;
    if (diff > 0.4) {
      gaps.push({
        id: `gap_${cur.id}_${nxt.id}`,
        startSec: cur.end_sec,
        endSec: nxt.start_sec,
        duration: diff,
        nextBlockId: nxt.id,
      });
    }
  }
  return gaps;
}
