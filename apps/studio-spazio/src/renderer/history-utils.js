export const HISTORY_VERSION_LIMIT = 20;
export const HISTORY_VERSION_BYTES = 5 * 1024 * 1024;
export const HISTORY_TOTAL_BYTES = 20 * 1024 * 1024;

export function estimateHistoryBytes(value) {
  const encoder = new TextEncoder();
  const seen = new WeakSet();
  const measure = item => {
    if (item == null) return 4;
    if (typeof item === "string") return encoder.encode(item).byteLength;
    if (typeof item === "number" || typeof item === "boolean") return 8;
    if (typeof item !== "object") return 0;
    if (seen.has(item)) return 0;
    seen.add(item);
    if (item instanceof Blob) return item.size + 128;
    if (Array.isArray(item)) return 16 + item.reduce((sum, entry) => sum + measure(entry), 0);
    return Object.entries(item).reduce((sum, [key, entry]) => sum + encoder.encode(key).byteLength + measure(entry), 24);
  };
  return measure(value);
}

export function historyFingerprint(value) {
  return JSON.stringify(value, (_key, item) => item instanceof Blob
    ? { __blob: true, size: item.size, type: item.type, name: item.name || "", lastModified: item.lastModified || 0 }
    : item);
}

export function planHistoryRetention(versions, incoming, limits = {}) {
  const maxVersions = limits.maxVersions ?? HISTORY_VERSION_LIMIT;
  const maxVersionBytes = limits.maxVersionBytes ?? HISTORY_VERSION_BYTES;
  const maxTotalBytes = limits.maxTotalBytes ?? HISTORY_TOTAL_BYTES;
  if (incoming.sizeBytes > maxVersionBytes) return { accepted: false, duplicate: false, deleteIds: [] };

  const ordered = [...versions].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (ordered.at(-1)?.fingerprint === incoming.fingerprint) {
    return { accepted: true, duplicate: true, deleteIds: [] };
  }

  let totalBytes = ordered.reduce((sum, version) => sum + (version.sizeBytes || 0), 0);
  const deleteIds = [];
  while (ordered.length >= maxVersions || totalBytes + incoming.sizeBytes > maxTotalBytes) {
    if (!ordered.length) break;
    const oldest = ordered.shift();
    deleteIds.push(oldest.id);
    totalBytes -= oldest.sizeBytes || 0;
  }
  return {
    accepted: totalBytes + incoming.sizeBytes <= maxTotalBytes,
    duplicate: false,
    deleteIds
  };
}
