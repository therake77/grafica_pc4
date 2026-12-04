/* Top 3 games of each stop: most icons first, ties won by the faster game. Pure, storage is injected. */
const KEEP = 3;
const better = (a, b) => b.score - a.score || a.ms - b.ms;
const valid = (r) => Number.isFinite(r?.score) && Number.isFinite(r?.ms);

export function createRecords(storage, key = 'ar-game-records') {
  const readAll = () => {
    try {
      return JSON.parse(storage?.getItem(key)) ?? {};
    } catch {
      return {};
    }
  };
  const memory = readAll(); // still works for the visit if the storage refuses writes
  const top = (stopId) => (Array.isArray(memory[stopId]) ? memory[stopId].filter(valid).sort(better).slice(0, KEEP) : []);
  return {
    top,
    // Games without a single catch are not records.
    add(stopId, score, ms) {
      if (!(score > 0)) return;
      memory[stopId] = [...top(stopId), { score, ms }].sort(better).slice(0, KEEP);
      try {
        storage?.setItem(key, JSON.stringify(memory));
      } catch {}
    },
  };
}

export const formatRecord = ({ score, ms }, total) => `${score}/${total} en ${(ms / 1000).toFixed(1).replace('.', ',')} s`;
