export function pretendShares(): KVNamespace & { kept: Map<string, { value: string; expiration: number; metadata: unknown }> };
