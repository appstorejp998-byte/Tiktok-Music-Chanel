export function clipClock(source) {
  const start = Number(source?.start);
  const end = Number(source?.end);
  const isExcerpt = source?.start != null && source?.end != null &&
    Number.isFinite(start) && Number.isFinite(end) && end > start;
  const rate = Number(source?.playbackSpeed);
  return {
    start: isExcerpt ? start : 0,
    end: isExcerpt ? end : Infinity,
    rate: isExcerpt && Number.isFinite(rate) && rate > 0 ? rate : 1
  };
}

export function toSongTime(clock, mediaTime) {
  return clock.start + mediaTime * clock.rate;
}

export function toMediaTime(clock, songTime) {
  return Math.max(0, (Math.min(clock.end, songTime) - clock.start) / clock.rate);
}

export function coversRange(clock, start, end) {
  return clock.start <= start && clock.end >= end;
}
