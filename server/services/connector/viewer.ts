import { App } from "@modelcontextprotocol/ext-apps/app-with-deps";
const app = new App({ name: "Meshwork", version: "1.0.0" });
document.body.innerHTML = `<style>
body{font:14px system-ui;margin:0;color:#272a31;background:#faf9f6}header,footer{display:flex;align-items:center;gap:6px;padding:10px;flex-wrap:wrap}strong{flex:1}button,select{font:inherit;color:inherit;background:white;border:1px solid #b3b6bc;border-radius:9px;padding:6px 10px;max-width:100%;cursor:pointer}#open{background:#28334a;color:white}main{height:320px;overflow:hidden;cursor:grab;touch-action:none;border-block:1px solid #d7d8da;background:radial-gradient(#ccc 1px,transparent 1px) 0 0/20px 20px}img{pointer-events:none;width:100%;height:100%;object-fit:contain}p{margin:0 10px 12px;overflow-wrap:anywhere}</style>
<header><strong>Meshwork</strong><button id="open">Open in Meshwork ↗</button></header><main><img alt="Diagram preview" /></main>
<footer><button id="out" aria-label="Zoom out">−</button><button id="fit">Fit</button><button id="in" aria-label="Zoom in">+</button><button id="fold">Expand folds</button><select aria-label="Inspect component"></select></footer><p></p>`;
const main = document.querySelector("main")!,
  img = document.querySelector("img")!,
  select = document.querySelector("select")!;
const btn = (id: string) => document.getElementById(id)!;
let x = 0,
  y = 0,
  scale = 1;
const render = () => {
  img.style.transform =
    "translate(" + x + "px," + y + "px) scale(" + scale + ")";
};
btn("fit").onclick = () => {
  x = y = 0;
  scale = 1;
  render();
};
btn("out").onclick = () => {
  scale = Math.max(0.4, scale / 1.3);
  render();
};
btn("in").onclick = () => {
  scale = Math.min(12, scale * 1.3);
  render();
};
main.onpointerdown = (e) => main.setPointerCapture(e.pointerId);
main.onpointermove = (e) => {
  if (main.hasPointerCapture(e.pointerId)) {
    x += e.movementX;
    y += e.movementY;
    render();
  }
};
app.ontoolresult = ({ structuredContent, _meta }) => {
  const p = _meta?.preview as { image: string; expanded?: string } | undefined;
  if (!p || !structuredContent) return;
  const { url, title, components, connections } = structuredContent as {
    url: string;
    title: string;
    components: { id: string; label: string; type: string }[];
    connections: { source: string; target: string; label: string }[];
  };
  document.querySelector("strong")!.textContent = title;
  btn("open").onclick = () => void app.openLink({ url });
  img.src = p.image;
  btn("fold").hidden = !p.expanded;
  btn("fold").onclick = () => {
    img.src = img.src === p.image ? p.expanded! : p.image;
    btn("fold").textContent =
      img.src === p.image ? "Expand folds" : "Collapse folds";
  };
  select.replaceChildren(
    new Option("Inspect a component", ""),
    ...components.map((n) => new Option(n.label, n.id)),
  );
  select.onchange = () => {
    const n = components.find((n) => n.id === select.value);
    document.querySelector("p")!.textContent = n
      ? [
          n.type,
          ...connections
            .filter((e) => e.source === n.id || e.target === n.id)
            .map((e) => e.label || e.source + " → " + e.target),
        ].join(" · ")
      : "";
  };
};
void app.connect();
