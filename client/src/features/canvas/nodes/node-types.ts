import React from "react";
import { SystemNode } from "@/features/canvas/nodes/SystemNode";
import { NODE_DEFINITIONS } from "@/features/canvas/nodes/node-registry";
export { EXPANDABLE_TYPES } from "@/features/canvas/nodes/node-registry";
import { catalogGroup } from "./catalog-groups";
import { nodeGlyph } from "./node-glyph";
import {
  ServerIcon as Server,
  PlayIcon as PlayCircle,
  CreditCardIcon as CreditCard,
  DevicePhoneMobileIcon as Smartphone,
  ChatBubbleLeftRightIcon as MessageCircle,
  ShareIcon as Network,
} from "@heroicons/react/24/outline";

export const nodeTypes = Object.fromEntries(
  NODE_DEFINITIONS.map(({ id }) => [id, SystemNode]),
);

export const nodeTypesList = [
  ...NODE_DEFINITIONS.filter((definition) => definition.palette)
    .sort((a, b) => a.palette!.order - b.palette!.order)
    .map((definition) => ({
      type: definition.id,
      label: definition.palette!.label,
      icon: nodeGlyph(definition.id),
      category: definition.palette!.category,
    })),
  {
    type: "template:airbnb",
    label: "Airbnb",
    icon: Server,
    category: "Templates",
  },
  {
    type: "template:netflix",
    label: "Netflix",
    icon: PlayCircle,
    category: "Templates",
  },
  {
    type: "template:stripe",
    label: "Stripe",
    icon: CreditCard,
    category: "Templates",
  },
  {
    type: "template:uber",
    label: "Uber",
    icon: Smartphone,
    category: "Templates",
  },
  {
    type: "template:discord",
    label: "Discord",
    icon: MessageCircle,
    category: "Templates",
  },
  {
    type: "template:meshwork-studio",
    label: "Meshwork Target Stack",
    icon: Network,
    category: "Templates",
  },
];

// Favorites use the same labels and icons as the palette.
export const DEFAULT_FAVORITES = [
  "server",
  "database",
  "gateway",
  "microservice",
  "cache",
  "loadBalancer",
].map((type) => {
  const entry = nodeTypesList.find((node) => node.type === type);
  if (!entry) throw new Error(`Missing default favorite node: ${type}`);
  return { type: entry.type, label: entry.label, icon: entry.icon };
});

const normalize = (text: string) =>
  text.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
const catalog = nodeTypesList.filter(
  (entry) => !entry.type.startsWith("template:"),
);
const definitions = new Map(NODE_DEFINITIONS.map((d) => [d.id, d]));
const index = catalog.map((entry) => {
  const def = definitions.get(entry.type);
  const names = [entry.type, entry.label, ...(def?.aliases ?? [])].map(
    normalize,
  );
  const group = catalogGroup(entry.type);
  const words = normalize(
    [...names, entry.category, group, def?.description].join(" "),
  );
  return { entry, names, group, words };
});
export const catalogGroups = [...new Set(index.map((item) => item.group))].map(
  (group) => ({
    group,
    entries: index
      .filter((item) => item.group === group)
      .map((item) => item.entry),
  }),
);

/** Rank exact names and aliases above incidental matches in descriptions. */
export function searchNodeCatalog(query: string) {
  const text = normalize(query);
  if (!text) return [...catalog];
  const terms = text.split(" ");
  return index
    .filter(({ words }) => terms.every((term) => words.includes(term)))
    .map(({ entry, names }) => ({
      entry,
      rank: names.includes(text)
        ? 0
        : names.some((name) => name.startsWith(text))
          ? 1
          : names.some((name) => name.includes(text))
            ? 2
            : 3,
    }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ entry }) => entry);
}

// ── Usage tracking for dynamic favorites ──
const USAGE_KEY = "meshwork:node-usage";

export interface NodeUsageStats {
  counts: Record<string, number>;
  lastUsed: Record<string, number>;
}

export function getNodeUsage(): NodeUsageStats {
  try {
    const raw = localStorage.getItem(USAGE_KEY);
    return raw ? JSON.parse(raw) : { counts: {}, lastUsed: {} };
  } catch {
    return { counts: {}, lastUsed: {} };
  }
}

export function trackNodeUsage(nodeType: string): void {
  const stats = getNodeUsage();
  stats.counts[nodeType] = (stats.counts[nodeType] || 0) + 1;
  stats.lastUsed[nodeType] = Date.now();
  try {
    localStorage.setItem(USAGE_KEY, JSON.stringify(stats));
  } catch {
    /* localStorage full — ignore */
  }
}

export function getDynamicFavorites(): {
  type: string;
  label: string;
  icon: React.ComponentType<any>;
}[] {
  const stats = getNodeUsage();
  const now = Date.now();

  // Score each node type the user has used
  const scored = Object.entries(stats.counts).map(([type, count]) => {
    const hoursSinceUse =
      (now - (stats.lastUsed[type] || 0)) / (1000 * 60 * 60);
    const recencyBonus = Math.max(0, 10 - hoursSinceUse);
    return { type, score: count * 2 + recencyBonus };
  });

  scored.sort((a, b) => b.score - a.score);
  const topTypes = scored.slice(0, 6).map((s) => s.type);

  if (topTypes.length < 6) {
    return DEFAULT_FAVORITES; // Not enough usage data yet
  }

  return topTypes.map((type) => {
    const info = nodeTypesList.find((n) => n.type === type);
    return info
      ? { type: info.type, label: info.label, icon: info.icon }
      : DEFAULT_FAVORITES[0]; // fallback
  });
}

export const NODE_DESCRIPTIONS: Record<string, string> = Object.fromEntries(
  NODE_DEFINITIONS.flatMap(({ id, description }) =>
    description ? [[id, description]] : [],
  ),
);
