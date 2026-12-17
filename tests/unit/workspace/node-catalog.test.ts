import { catalogPosition } from "@/features/canvas/nodes/catalog-position";
import { catalogGroups } from "@/features/canvas/nodes/node-types";
import { describe, expect, it } from "vitest";
import { NODE_DEFINITIONS } from "@/features/canvas/nodes/node-registry";
import {
  nodeTypes,
  nodeTypesList,
  NODE_DESCRIPTIONS,
  searchNodeCatalog,
} from "@/features/canvas/nodes/node-types";

describe("node catalog consistency", () => {
  it("registers a renderer for every persisted type", () => {
    expect(Object.keys(nodeTypes).sort()).toEqual(
      NODE_DEFINITIONS.map(({ id }) => id).sort(),
    );
    for (const definition of NODE_DEFINITIONS)
      expect(nodeTypes[definition.id]).toBeDefined();
  });
  it("derives visible palette entries and descriptions from definitions", () => {
    const entries = nodeTypesList.filter(
      ({ type }) => !type.startsWith("template:"),
    );
    const expected = NODE_DEFINITIONS.filter(({ palette }) => palette).sort(
      (a, b) => a.palette!.order - b.palette!.order,
    );
    expect(entries.map(({ type }) => type)).toEqual(
      expected.map(({ id }) => id),
    );
    for (const entry of entries) expect(entry.icon).toBeDefined();
    for (const definition of NODE_DEFINITIONS)
      if (definition.description)
        expect(NODE_DESCRIPTIONS[definition.id]).toBe(definition.description);
    expect(
      nodeTypesList.filter(({ type }) => type.startsWith("template:")),
    ).toHaveLength(6);
  });
  it("finds infrastructure roles and existing aliases without listing templates", () => {
    expect(searchNodeCatalog("firewall").map((node) => node.type)).toContain(
      "firewall",
    );
    expect(searchNodeCatalog("credential").map((node) => node.type)).toContain(
      "secrets-manager",
    );
    expect(searchNodeCatalog("postgres").map((node) => node.type)).toContain(
      "database",
    );
    expect(
      searchNodeCatalog("").some((node) => node.type.startsWith("template:")),
    ).toBe(false);
    expect(searchNodeCatalog("no-such-component-xyz")).toEqual([]);
  });
});

it("groups every palette entry once and puts exact roles and aliases first", () => {
  const all = catalogGroups.flatMap(({ entries }) =>
    entries.map((entry) => entry.type),
  );
  expect(new Set(all).size).toBe(all.length);
  expect(all.sort()).toEqual(
    searchNodeCatalog("")
      .map((entry) => entry.type)
      .sort(),
  );
  expect(searchNodeCatalog("service")[0].type).toBe("microservice");
  expect(searchNodeCatalog("postgres")[0].type).toBe("database");
  expect(searchNodeCatalog("workflow decision")[0].type).toBe(
    "workflow-decision",
  );
  expect(searchNodeCatalog("load-balancer")[0].type).toBe("loadBalancer");
  expect(searchNodeCatalog("redis")[0].type).toBe("cache");
});
it("keeps right-click coordinates and finds the nearest free toolbar slot", () => {
  const point = { x: 200, y: 200 },
    size = { width: 160, height: 80 };
  const make = (y: number) => ({
    id: String(y),
    type: "server",
    position: { x: 120, y },
    ...size,
    data: {},
  });
  const nodes = [make(160), make(260)];
  expect(catalogPosition(point, size, nodes, 20, false)).toEqual(point);
  expect(catalogPosition(point, size, nodes, 20, true)).toEqual({
    x: 120,
    y: 60,
  });
  expect(
    catalogPosition(point, size, [{ ...make(160), type: "region" }], 20, true),
  ).toEqual({ x: 120, y: 160 });
});
