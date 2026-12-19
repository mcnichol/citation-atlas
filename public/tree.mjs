// Shared citation ordering for the server and the browser. Unknown is not zero.
export function comparePapersByCitations(a, b) {
  const count = paper => Number.isFinite(paper?.citations) ? paper.citations : -1;
  return count(b) - count(a)
    || String(a?.title || '').localeCompare(String(b?.title || ''))
    || String(a?.id || '').localeCompare(String(b?.id || ''));
}

export const PAGE_SIZE = 15;

export function adjacency(graph) {
  const map = new Map();
  for (const edge of graph.links) {
    if (!map.has(edge.source)) map.set(edge.source, []);
    map.get(edge.source).push(edge.target);
  }
  return map;
}

// Project the graph breadth-first, ranking each sibling set before assigning
// its ordinal. Repeated papers are terminal occurrences, never recursive cycles.
export function project(root, adj, nodes, depthLimit) {
  const seen = new Set([root]);
  const levels = new Map([[0, { depth: 0, papers: 0, known: 0, unknown: 0, citationSum: 0 }]]);
  function ensureLevel(depth) {
    if (!levels.has(depth)) levels.set(depth, { depth, papers: 0, known: 0, unknown: 0, citationSum: 0 });
    return levels.get(depth);
  }
  let deepest = 0;
  const top = { id: root, key: root, depth: 0, children: [] };
  const queue = [top];
  for (let i = 0; i < queue.length; i++) {
    const parent = queue[i];
    const level = ensureLevel(parent.depth);
    level.papers++;
    const citations = nodes.get(parent.id)?.paper?.citations;
    if (Number.isFinite(citations) && citations >= 0) {
      level.known++;
      level.citationSum += citations;
    } else {
      level.unknown++;
    }
    if (parent.depth >= depthLimit) continue;
    const children = [...new Set(adj.get(parent.id) || [])]
      .filter(id => nodes.has(id))
      .sort((a, b) => comparePapersByCitations(nodes.get(a).paper, nodes.get(b).paper));
    children.forEach((id, index) => {
      const repeat = seen.has(id);
      const child = {
        id, key: parent.key + '/' + index, ordinal: index + 1,
        depth: parent.depth + 1, repeat, children: []
      };
      parent.children.push(child);
      ensureLevel(child.depth);
      if (!repeat) {
        seen.add(id);
        queue.push(child);
        deepest = Math.max(deepest, child.depth);
      }
    });
  }
  const levelSummaries = [...levels.values()].sort((a, b) => a.depth - b.depth);
  return { top, seen, deepest, width: Math.max(1, ...levelSummaries.map(level => level.papers)), levelSummaries };
}

// Each parent has an independent page. Returning a page does not change
// global graph statistics, citation ordering, or repeat detection.
export function pageTree(node, pages = new Map()) {
  const total = node.children.length;
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const page = Math.max(0, Math.min(maxPage, pages.get(node.key) || 0));
  const start = page * PAGE_SIZE;
  const end = Math.min(total, start + PAGE_SIZE);
  const children = node.children.slice(start, end).map(child => pageTree(child, pages));
  if (start > 0) children.unshift({
    key: node.key + ':previous', pager: true, parentKey: node.key,
    page: page - 1, remaining: start, direction: 'previous', children: []
  });
  if (end < total) children.push({
    key: node.key + ':next', pager: true, parentKey: node.key,
    page: page + 1, remaining: total - end, direction: 'next', children: []
  });
  return { ...node, children };
}
