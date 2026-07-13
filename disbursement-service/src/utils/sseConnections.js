/**
 * Shared in-memory store of active SSE response objects.
 * Map<referenceId, Set<res>>
 *
 * When a transaction status changes (from provider callback or the
 * fallback status checker), call notifySSEClients() to push the update
 * to any browser tabs that are currently polling for that transaction.
 */
const clients = new Map();

export const addSSEClient = (referenceId, res) => {
  if (!clients.has(referenceId)) clients.set(referenceId, new Set());
  clients.get(referenceId).add(res);
};

export const removeSSEClient = (referenceId, res) => {
  const set = clients.get(referenceId);
  if (!set) return;
  set.delete(res);
  if (set.size === 0) clients.delete(referenceId);
};

export const notifySSEClients = (referenceId, data) => {
  const set = clients.get(referenceId);
  if (!set || set.size === 0) return;
  const payload = `data: ${JSON.stringify(data)}\n\n`;
  for (const res of set) {
    try { res.write(payload); } catch (_) {}
  }
};
