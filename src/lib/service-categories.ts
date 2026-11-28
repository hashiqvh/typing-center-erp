export type CategoryNode = {
  id: string;
  name: string;
  parentId: string | null;
};
export function categoryOptions(categories: CategoryNode[]) {
  const map = new Map(categories.map((c) => [c.id, c]));
  const path = (category: CategoryNode) => {
    const names = [category.name],
      seen = new Set([category.id]);
    let parent = category.parentId;
    while (parent && !seen.has(parent)) {
      seen.add(parent);
      const node = map.get(parent);
      if (!node) break;
      names.unshift(node.name);
      parent = node.parentId;
    }
    return names.join(" / ");
  };
  return categories
    .map((c) => ({ ...c, label: path(c) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
