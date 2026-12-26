// Stands in for Cloudflare's key-value store in Node. For tests and `dev:sync`.
export function pretendShares() {
  const kept = new Map();
  return {
    kept,
    async put(name, value, { expiration, metadata }) {
      kept.set(name, { value, expiration, metadata });
    },
    async getWithMetadata(name, type) {
      const found = kept.get(name);
      if (!found || found.expiration * 1000 <= Date.now()) return { value: null, metadata: null };
      return { value: type === 'stream' ? new Blob([found.value]).stream() : found.value, metadata: found.metadata };
    },
    async delete(name) {
      kept.delete(name);
    },
  };
}
