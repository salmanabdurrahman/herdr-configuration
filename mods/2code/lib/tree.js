// Changed files as folders and files, flattened into fixed-height rows so the
// list stays a plain list. Folders first, then files, each alphabetically, the
// way the Changes panel nests them (the same shape better-changes draws).
export function changedTree(files, closed = new Set()) {
  const root = { dirs: new Map(), files: [] };
  for (const file of files) {
    const parts = file.path.split("/");
    parts.pop(); // The last component is the file itself.
    let node = root;
    let path = "";
    for (const part of parts) {
      path = path ? `${path}/${part}` : part;
      if (!node.dirs.has(part)) node.dirs.set(part, { path, dirs: new Map(), files: [] });
      node = node.dirs.get(part);
    }
    node.files.push(file);
  }

  const rows = [];
  const walk = (node, depth) => {
    for (const [name, directory] of [...node.dirs].sort(([a], [b]) => a.localeCompare(b))) {
      rows.push({ kind: "folder", name, path: directory.path, depth });
      if (!closed.has(directory.path)) walk(directory, depth + 1);
    }
    for (const file of node.files) rows.push({ kind: "file", file, depth });
  };
  walk(root, 0);
  return rows;
}

/** The files inside a folder, for its checkbox and its +/- totals. */
export function filesUnder(files, folderPath) {
  const prefix = `${folderPath}/`;
  return files.filter((file) => file.path.startsWith(prefix));
}

/** true, false or "some": what a folder's box shows for the files under it. */
export function folderIncludedState(under, excluded) {
  const picked = under.filter((file) => !excluded.has(file.path)).length;
  if (picked === under.length) return true;
  return picked === 0 ? false : "some";
}

/** The excluded set after including or excluding every file under a folder. */
export function withFolderIncluded(under, excluded, include) {
  const next = new Set(excluded);
  for (const file of under) {
    if (include) next.delete(file.path);
    else next.add(file.path);
  }
  return next;
}

export function savedClosed() {
  try {
    const saved = JSON.parse(localStorage.getItem("changesClosed") ?? "[]");
    return Array.isArray(saved) ? saved.filter((path) => typeof path === "string") : [];
  } catch {
    return [];
  }
}
