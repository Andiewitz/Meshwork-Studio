import { describe, it, expect } from "vitest";
import {
  draw,
  inputs,
  inspect,
  catalog,
  type Graph,
} from "../../../diagram/operations";
import { picture, preview } from "../../../server/services/connector/preview";

const base = {
  projectId: "fb04638c-77c7-4d3e-b7ac-32d4c5e22e67",
  baseRevision: 2,
  requestKey: "one-update",
  components: [],
  connections: [],
};
const api = { id: "app", label: "Order service", type: "server" };
const store = { id: "db", label: "Payments", type: "postgres" };
const link = { id: "sql", source: api.id, target: store.id, label: "INSERT" };
const empty: Graph = { nodes: [], edges: [], revision: 2 };
const create = (components: object[], connections: object[] = []) =>
  draw(empty, "create_diagram", {
    components,
    connections,
    title: "Test",
    requestKey: "one-create",
  });

describe("Connector diagram contract", () => {
  it("uses the editor registry and places connected nodes in flow order", () => {
    const g = create([api, store], [link]);
    expect(g.nodes[1].type).toBe("database");
    expect(g.nodes[1].position.x).toBeGreaterThan(g.nodes[0].position.x);
    expect(inspect(g)).toEqual({ overlaps: [], isolated: [], unlabeled: [] });
    expect(catalog.find((c) => c.type === "database")?.aliases).toContain(
      "postgres",
    );
  });
  it("preserves client-defined fields and positions on incremental edits", () => {
    const g = create([api]);
    g.nodes[0].position = { x: -500, y: 33 };
    g.nodes[0].data.notes = "private notes";
    const next = draw(g, "update_diagram", {
      ...base,
      edits: [{ id: "app", label: "Orders" }],
      components: [store],
      connections: [link],
    });
    expect(next.nodes[0]).toMatchObject({
      position: { x: -500, y: 33 },
      data: { label: "Orders", notes: "private notes" },
    });
    expect(g.nodes[0].data.label).toBe(api.label);
    expect(inspect(next).overlaps).toEqual([]);
  });
  it("rejects replacement, deletion, arbitrary CSS and forged approval in ordinary edits", () => {
    for (const change of [
      { replaceAll: true },
      { removeNodes: ["app"] },
      { edits: [{ id: "app", color: "url(http://example.test)" }] },
      { approved: true },
      { nodes: [] },
    ])
      expect(
        inputs.update_diagram.safeParse({ ...base, ...change }).success,
      ).toBe(false);
    expect(() =>
      draw(create([api]), "update_diagram", { ...base, components: [api] }),
    ).toThrow(/already used/);
    expect(Object.keys(inputs)).not.toContain("approve_change");
  });
  it("keeps the original snapshot intact when proposing cascading removals", () => {
    const g = create([api, store], [link]);
    const next = draw(g, "propose_destructive_change", {
      ...base,
      removeNodes: ["db"],
      removeEdges: [],
      replaceAll: false,
    });
    expect(next.edges).toHaveLength(0);
    expect(g.nodes).toHaveLength(2);
    expect(g.edges).toHaveLength(1);
  });
  it("rejects unknown roles, dangling edges, duplicate IDs and invalid groups", () => {
    expect(() => create([{ ...api, type: "madeup" }])).toThrow(/Unknown/);
    expect(() => create([api], [link])).toThrow();
    expect(() => create([api, api])).toThrow();
    expect(() => create([api, { ...store, parentId: api.id }])).toThrow(
      /container/,
    );
    expect(() => create([{ ...api, fold: "test" }])).toThrow(/Folds/);
  });
  it("fits child components in the same saved container", () => {
    const g = create([
      { id: "parent", label: "EU", type: "region" },
      { ...api, parentId: "parent" },
      { ...store, parentId: "parent" },
    ]);
    expect(g.nodes[0].height).toBeGreaterThan(
      g.nodes[2].position.y + Number(g.nodes[2].height),
    );
    expect(inspect(g).overlaps).toEqual([]);
  });
  it("uses local fold expansion and escapes markup in previews", () => {
    const g = create(
      [
        { ...api, label: "<script>", fold: "Core" },
        { ...store, fold: "Core" },
      ],
      [link],
    );
    expect(picture(g)).toContain("Core");
    expect(picture(g, true)).toContain("&#60;script&#62;");
    expect(picture(g, true)).not.toContain("<script>");
    expect(g.nodes[0].data.fold).toMatchObject({ closed: true });
  });
  it("renders labels into the PNG fallback as well as the SVG", () => {
    const a = create([api]);
    const b = structuredClone(a);
    b.nodes[0].data.label = "Alpha";
    expect(preview(a).png).not.toEqual(preview(b).png);
  });
  it("preserves pinned components in full layout mode", () => {
    const g = create([api, store]);
    g.nodes[0].data.layoutPinned = true;
    g.nodes[0].position = { x: 58, y: 109 };
    const { requestKey, projectId, baseRevision } = base;
    const next = draw(g, "organize_diagram", {
      requestKey,
      projectId,
      baseRevision,
      strategy: "grid",
    });
    expect(next.nodes[0].position).toEqual({ x: 58, y: 109 });
  });
});
