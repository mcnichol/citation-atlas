// Graph edges follow the selected traversal, not necessarily citation direction.
export function networkMetrics(graph, id) {
  if (!graph) return null;
  const outbound = new Map(graph.nodes.map(n => [n.id, new Set()]));
  const inbound = new Map(graph.nodes.map(n => [n.id, new Set()]));
  for (const {source, target} of graph.links) {
    outbound.get(source)?.add(target);
    inbound.get(target)?.add(source);
  }
  if (!outbound.has(id)) return null;
  const distances = new Map([[id, 0]]);
  const queue = [id];
  const levels = new Map();
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i];
    for (const neighbor of outbound.get(node) || []) {
      if (distances.has(neighbor)) continue;
      const depth = distances.get(node) + 1;
      distances.set(neighbor, depth);
      levels.set(depth, (levels.get(depth) || 0) + 1);
      queue.push(neighbor);
    }
  }
  const direction = graph.options.direction;
  const citing = direction === 'citing' ? outbound : inbound;
  const cited = direction === 'citing' ? inbound : outbound;
  const withoutSelf = set => [...set].filter(key => key !== id);
  // Rank the actual citing -> cited edges, regardless of traversal orientation.
  const ids = [...outbound.keys()];
  let ranks = new Map(ids.map(key => [key, 1 / ids.length]));
  const damping = 0.85, iterations = 60;
  for (let i = 0; i < iterations; i++) {
    let dangling = 0;
    for (const key of ids) if (!cited.get(key).size) dangling += ranks.get(key);
    const base = (1 - damping + damping * dangling) / ids.length;
    const next = new Map(ids.map(key => [key, base]));
    for (const key of ids) {
      const links = cited.get(key);
      for (const target of links) next.set(target, next.get(target) + damping * ranks.get(key) / links.size);
    }
    ranks = next;
  }
  return {
    direction,
    citing: withoutSelf(citing.get(id)),
    cited: withoutSelf(cited.get(id)),
    reachable: queue.slice(1),
    levels: [...levels].map(([depth,papers]) => ({depth,papers})),
    depth: Math.max(0, ...levels.keys()),
    breadth: Math.max(0, ...levels.values()),
    pageRank: ranks.get(id), damping, iterations,
    nodes: ids, edges: graph.links
  };
}
