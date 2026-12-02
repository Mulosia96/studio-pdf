export function formatTime(seconds) {
  const value = Number(seconds);
  const totalFrames = Math.max(0, Math.floor((Number.isFinite(value) ? value : 0) * 25));
  const frames = totalFrames % 25;
  const totalSeconds = Math.floor(totalFrames / 25);
  const ss = totalSeconds % 60;
  const mm = Math.floor(totalSeconds / 60) % 60;
  const hh = Math.floor(totalSeconds / 3600);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}${frames ? `:${String(frames).padStart(2, '0')}` : ''}`;
}

export function createTimelineModel(getItems) {
  if (typeof getItems !== 'function') throw new TypeError('La timeline richiede una funzione che restituisca gli elementi.');
  const readItems = () => {
    const items = getItems();
    return Array.isArray(items) ? items : [];
  };

  return {
    totalDuration() {
      const items = readItems();
      const videoDuration = items.filter(item => item.type === 'clip').reduce((sum, clip) => sum + clip.outPoint - clip.inPoint, 0);
      const audioEnd = Math.max(0, ...items.filter(item => item.type === 'audio').map(item => item.startTime + item.duration));
      return Math.max(videoDuration, audioEnd);
    },

    timelineStart(targetId) {
      let time = 0;
      for (const item of readItems()) {
        if (item.id === targetId) return time;
        if (item.type === 'clip') time += item.outPoint - item.inPoint;
      }
      return time;
    },

    visibleClipAt(time) {
      let cursor = 0;
      const clips = readItems().filter(item => item.type === 'clip');
      for (const [index, item] of clips.entries()) {
        const length = item.outPoint - item.inPoint;
        const atEnd = index === clips.length - 1 && time <= cursor + length;
        if (time >= cursor && (time < cursor + length || atEnd)) {
          return { item, cursor, localTime: item.inPoint + Math.min(length, Math.max(0, time - cursor)) };
        }
        cursor += length;
      }
      return null;
    }
  };
}
