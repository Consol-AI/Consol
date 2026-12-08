"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  getSpaceLeaf,
  type SpaceLeafId,
  SPACE_LEAVES,
} from "@/lib/workspace/space-nav";

const STORAGE_KEY = "consol.space-favorites";
const CHANGE_EVENT = "consol:space-favorites";

const VALID_IDS = new Set(SPACE_LEAVES.map((leaf) => leaf.id));

/** Stable empty snapshot for SSR / getServerSnapshot. */
const EMPTY_FAVORITES: SpaceLeafId[] = [];

let cachedRaw: string | null | undefined;
let cachedFavorites: SpaceLeafId[] = EMPTY_FAVORITES;

function parseFavorites(raw: string | null): SpaceLeafId[] {
  if (!raw) return EMPTY_FAVORITES;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return EMPTY_FAVORITES;
    const out: SpaceLeafId[] = [];
    for (const value of parsed) {
      if (typeof value === "string" && VALID_IDS.has(value as SpaceLeafId)) {
        const id = value as SpaceLeafId;
        if (!out.includes(id)) out.push(id);
      }
    }
    return out.length === 0 ? EMPTY_FAVORITES : out;
  } catch {
    return EMPTY_FAVORITES;
  }
}

function readFavorites(): SpaceLeafId[] {
  if (typeof window === "undefined") return EMPTY_FAVORITES;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) return cachedFavorites;
    cachedRaw = raw;
    cachedFavorites = parseFavorites(raw);
    return cachedFavorites;
  } catch {
    return EMPTY_FAVORITES;
  }
}

function writeFavorites(next: SpaceLeafId[]) {
  const raw = next.length === 0 ? null : JSON.stringify(next);
  if (raw === null) window.localStorage.removeItem(STORAGE_KEY);
  else window.localStorage.setItem(STORAGE_KEY, raw);
  cachedRaw = raw;
  cachedFavorites = next.length === 0 ? EMPTY_FAVORITES : next;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onStoreChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) onStoreChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onStoreChange);
  };
}

function getServerSnapshot(): SpaceLeafId[] {
  return EMPTY_FAVORITES;
}

/** SSR-safe favorites list for Space lists (Work, Knowledge, …). */
export function useSpaceFavorites(): [
  SpaceLeafId[],
  {
    toggle: (id: SpaceLeafId) => void;
    isFavorite: (id: SpaceLeafId) => boolean;
  },
] {
  const favorites = useSyncExternalStore(
    subscribe,
    readFavorites,
    getServerSnapshot,
  );

  const toggle = useCallback((id: SpaceLeafId) => {
    // Validate against the catalog so callers can't pin arbitrary strings.
    getSpaceLeaf(id);
    const current = readFavorites();
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id];
    writeFavorites(next);
  }, []);

  const isFavorite = useCallback(
    (id: SpaceLeafId) => favorites.includes(id),
    [favorites],
  );

  return [favorites, { toggle, isFavorite }];
}
