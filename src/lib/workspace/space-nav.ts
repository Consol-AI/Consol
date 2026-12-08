/**
 * ClickUp-style Space navigation: folders + lists nested under a Space.
 * Shared by the sidebar tree, breadcrumbs, and favorites.
 */

export type SpaceLeafId =
  | "overview"
  | "work"
  | "flows"
  | "targets"
  | "facts"
  | "knowledge"
  | "teammates";

export type SpaceFolderId = "delivery" | "strategy";

export type SpaceLeafDef = {
  id: SpaceLeafId;
  href: string;
  label: string;
  folderId?: SpaceFolderId;
  match?: (pathname: string) => boolean;
};

export type SpaceFolderDef = {
  id: SpaceFolderId;
  label: string;
  children: SpaceLeafId[];
};

export const SPACE_FOLDERS: SpaceFolderDef[] = [
  {
    id: "delivery",
    label: "Delivery",
    children: ["work", "flows"],
  },
  {
    id: "strategy",
    label: "Strategy",
    children: ["targets", "facts"],
  },
];

export const SPACE_LEAVES: SpaceLeafDef[] = [
  {
    id: "overview",
    href: "/app/workspace",
    label: "Overview",
    match: (pathname) =>
      pathname === "/app/workspace" || pathname.startsWith("/app/workspace/"),
  },
  {
    id: "work",
    href: "/app/work",
    label: "Work",
    folderId: "delivery",
  },
  {
    id: "flows",
    href: "/app/flows",
    label: "Flows",
    folderId: "delivery",
  },
  {
    id: "targets",
    href: "/app/targets",
    label: "Targets",
    folderId: "strategy",
  },
  {
    id: "facts",
    href: "/app/facts",
    label: "Facts",
    folderId: "strategy",
  },
  {
    id: "knowledge",
    href: "/app/knowledge",
    label: "Knowledge",
  },
  {
    id: "teammates",
    href: "/app/teammates",
    label: "Teammates",
  },
];

const LEAF_BY_ID = new Map(SPACE_LEAVES.map((leaf) => [leaf.id, leaf]));
const FOLDER_BY_ID = new Map(SPACE_FOLDERS.map((folder) => [folder.id, folder]));

export function getSpaceLeaf(id: SpaceLeafId): SpaceLeafDef {
  const leaf = LEAF_BY_ID.get(id);
  if (!leaf) throw new Error(`Unknown space leaf: ${id}`);
  return leaf;
}

export function getSpaceFolder(id: SpaceFolderId): SpaceFolderDef {
  const folder = FOLDER_BY_ID.get(id);
  if (!folder) throw new Error(`Unknown space folder: ${id}`);
  return folder;
}

export function leafActive(pathname: string, leaf: SpaceLeafDef): boolean {
  if (leaf.match) return leaf.match(pathname);
  return pathname === leaf.href || pathname.startsWith(`${leaf.href}/`);
}

/** Resolve which Space list (if any) the current path belongs to. */
export function resolveSpaceLocation(pathname: string): {
  leaf: SpaceLeafDef;
  folder: SpaceFolderDef | null;
} | null {
  const leaf =
    SPACE_LEAVES.find((candidate) => leafActive(pathname, candidate)) ?? null;
  if (!leaf) return null;
  const folder = leaf.folderId ? getSpaceFolder(leaf.folderId) : null;
  return { leaf, folder };
}

/** Root leaves shown directly under a Space (not inside a folder). */
export const SPACE_ROOT_LEAF_IDS: SpaceLeafId[] = [
  "overview",
  "knowledge",
  "teammates",
];
