import React, { useLayoutEffect, useMemo, useRef } from "react";
import {
  Handle,
  Position,
  NodeProps,
  NodeResizer,
  Node,
  useStore,
} from "@xyflow/react";
import {
  CONTAINER_TYPES,
  EXPANDABLE_TYPES,
} from "@/features/canvas/nodes/nodeRegistry";
import { getNodeMinimumDimensions } from "@/features/canvas/nodes/nodeGeometry";
import { fireEnterNode } from "@/features/workspace/utils/canvasEvents";
import type { NodeData } from "@/types/canvas";
import {
  hasLegacyDefaultAppearance,
  legacyFallbackBrand,
} from "@/features/canvas/nodes/legacyNodeAppearance";
import {
  nodePresentation,
  nodeSubtitle,
  nodeTextColor,
  sketchCategory,
  type SketchCategory,
} from "@/features/canvas/nodes/nodePresentation";
import { Sketch } from "@/lib/sketch/sketch";
import { getSketchiness, useSketchiness } from "@/lib/sketch/sketchSettings";
import "./node-layer-colors.css";
import * as HeroIcons from "@heroicons/react/24/outline";
import {
  UserIcon,
  ServerIcon as LucideServer,
  GlobeAltIcon as LucideGlobe,
  CubeIcon as LucideBox,
  BoltIcon as LucideZap,
  LockClosedIcon as LucideLock,
  ChartBarIcon as LucideActivity,
} from "@heroicons/react/24/outline";
import {
  SiLinux,
  SiDocker,
  SiCelery,
  SiAwslambda,
  SiPostgresql,
  SiRedis,
  SiAmazons3,
  SiElasticsearch,
  SiInfluxdb,
  SiSnowflake,
  SiClickhouse,
  SiNginx,
  SiCloudflare,
  SiApachekafka,
  SiRabbitmq,
  SiSocketdotio,
  SiPusher,
  SiGithubactions,
  SiJenkins,
  SiCircleci,
  SiGitlab,
  SiAuth0,
  SiOkta,
  SiPrometheus,
  SiGrafana,
  SiDatadog,
  SiReact,
  SiStripe,
  SiTwilio,
  SiSendgrid,
  SiShopify,
  SiPaypal,
  SiMongodb,
  SiMysql,
  SiOracle,
  SiAmazondynamodb,
  SiKubernetes,
} from "react-icons/si";
import { K8sLogo } from "@/features/canvas/nodes/icons/KubernetesIcons";

// ─────────────────────────────────────────────────────────────
// Sketch portrait layers (R-8, R-11, plan D4)
//
// The paper sheet, pencil passes, icon wash and selection loop are drawn by
// `Sketch.box/blob` at the node's measured size with a stable seed
// (`id` + layer suffix). Geometry is memoised by (id, w, h, r, cat, K,
// custom colour) so a resize redraws at the new size with the SAME seed
// (never reseeded, H8), and a K change redraws the same shapes at a new
// amplitude (R-13). Sizes come from a ResizeObserver on the RF wrapper, not
// from React Flow props (which lag a resize frame). No size yet → the real
// CSS border below acts as the fallback, like hand() chrome without JS.
// ─────────────────────────────────────────────────────────────

function cornerRadiusFor(
  shape: string,
  customRadius: number | undefined,
  w: number,
  h: number,
): number {
  if (customRadius !== undefined && Number.isFinite(customRadius))
    return Math.min(Math.max(customRadius, 0), Math.min(w, h) / 2);
  if (shape === "pill") return Math.min(w, h) / 2;
  if (shape === "database") return Math.min(30, Math.min(w, h) / 2);
  return 16;
}

function useMeasuredSize() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = React.useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0)
        setSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, size };
}

interface SketchPortraitProps {
  id: string;
  category: SketchCategory;
  radius: number;
  shape: string;
  /** Fills the sheet with this colour instead of the paper gradient (user custom colour, R-9). */
  customFill?: string;
  customBorder?: string;
  /** Dashed pencil loop (external nodes / trays) instead of a solid sheet edge. */
  dashed?: boolean;
  selected: boolean;
  lifted: boolean;
  /** Group/tray label rendered like the demo hand lettering (R-12). */
  label?: React.ReactNode;
  children: React.ReactNode;
}

function SketchPortrait({
  id,
  category,
  radius,
  shape,
  customFill,
  customBorder,
  dashed,
  selected,
  lifted,
  label,
  children,
}: SketchPortraitProps) {
  const { ref, size } = useMeasuredSize();
  useSketchiness();
  const k = getSketchiness();
  const w = size?.w ?? 0;
  const h = size?.h ?? 0;

  const layers = useMemo(() => {
    if (!w || !h) return null;
    const r = cornerRadiusFor(shape, radius, w, h);
    const sheet = dashed ? Sketch.loop(w, h, r, id) : Sketch.box(w, h, r, id);
    // (The icon wash blob is drawn by SketchWash inside .node__icon.)
    // Selection: loop around a box enlarged by 6px each side (W+12/H+12),
    // halo blob inset on the sheet, 4 handle squares at the corners.
    const selBox = Sketch.box(w + 12, h + 12, r + 6, `${id}:sel`);
    const halo = Sketch.blob(w, h, `${id}:halo`);
    // Database silhouette: a shallow top ellipse arc (D-SHAPE1 keeps it).
    const databaseArc =
      shape === "database" ? Sketch.blob(w, h * 0.34, `${id}:dbtop`) : "";
    const queueRails =
      shape === "queue"
        ? Sketch.box(w - 12, h, Math.min(12, r), `${id}:queue`, { amp: 0.6 })
        : null;
    return { sheet, selBox, halo, databaseArc, queueRails, r };
    // k is a dep: K changes redraw the same seeds at a new amplitude (R-13).
  }, [id, w, h, radius, shape, dashed, k]);

  const className = [
    "node",
    `sketch-node-portrait`,
    selected ? "is-selected" : "",
    lifted ? "is-lifted" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      ref={ref}
      className={className}
      data-cat={category}
      data-sketch-id={id}
    >
      {layers && (
        <>
          <svg
            className="layer node__paper"
            aria-hidden="true"
            viewBox={`0 0 ${w} ${h}`}
          >
            <path
              d={layers.sheet.fill}
              className="sheet-fill"
              {...(customFill ? { style: { fill: customFill } } : {})}
            />
          </svg>
          <svg
            className="layer node__ink"
            aria-hidden="true"
            viewBox={`0 0 ${w} ${h}`}
          >
            {layers.databaseArc && (
              <path d={layers.databaseArc} className="pencil" />
            )}
            {layers.queueRails && (
              <g transform="translate(6,0)">
                <path d={layers.queueRails.a} className="pencil2" />
                <path d={layers.queueRails.b} className="pencil2" />
              </g>
            )}
            <path
              d={layers.sheet.a}
              className="pencil"
              style={customBorder ? { stroke: customBorder } : undefined}
              {...(dashed ? { strokeDasharray: "9 8" } : {})}
            />
            <path
              d={layers.sheet.b}
              className="pencil2"
              style={customBorder ? { stroke: customBorder } : undefined}
              {...(dashed ? { strokeDasharray: "9 8" } : {})}
            />
          </svg>
          <svg
            className="layer node__sel"
            aria-hidden="true"
            viewBox={`-6 -6 ${w + 12} ${h + 12}`}
          >
            <path d={layers.halo} className="halo" />
            <path d={layers.selBox.a} className="loop" />
            <path d={layers.selBox.b} className="loop" />
            {[
              [0, 0],
              [w, 0],
              [w, h],
              [0, h],
            ].map(([x, y], i) => (
              <rect
                key={i}
                x={x - 5}
                y={y - 5}
                width="10"
                height="10"
                className="hnd"
              />
            ))}
          </svg>
        </>
      )}
      {label}
      {children}
    </div>
  );
}

function SketchWash({ id }: { id: string }) {
  const wash = useMemo(() => Sketch.blob(46, 46, `${id}:wash`), [id]);
  // K changes redraw the same blob at a new amplitude (Sketch.blob reads the
  // global K); subscribing keeps the memo honest.
  useSketchiness();
  return (
    <svg className="wash" aria-hidden="true" viewBox="0 0 46 46">
      <path d={wash} />
    </svg>
  );
}

// Logos from https://cdn.simpleicons.org/:slug/white
// ─────────────────────────────────────────────────────────────
interface NodeBrand {
  Icon: React.ElementType | string;
  isReactIcon?: boolean;
  color: string;
  borderColor: string;
  label: string;
}

export const nodeBrands: Record<string, NodeBrand> = {
  "workflow-lane": {
    Icon: HeroIcons.RectangleGroupIcon,
    color: "#64748B",
    borderColor: "#8999b9",
    label: "LANE",
  },
  // ── Compute ──
  server: {
    Icon: SiLinux,
    isReactIcon: true,
    color: "#1A1A2E",
    borderColor: "#333355",
    label: "SERVER",
  },
  microservice: {
    Icon: SiDocker,
    isReactIcon: true,
    color: "#2496ED",
    borderColor: "#1A7BC9",
    label: "DOCKER",
  },
  worker: {
    Icon: SiCelery,
    isReactIcon: true,
    color: "#37814A",
    borderColor: "#2C6A3C",
    label: "WORKER",
  },
  logic: {
    Icon: SiAwslambda,
    isReactIcon: true,
    color: "#FF9900",
    borderColor: "#CC7A00",
    label: "LAMBDA",
  },

  // ── Data ──
  database: {
    Icon: SiPostgresql,
    isReactIcon: true,
    color: "#4169E1",
    borderColor: "#3050B0",
    label: "DATABASE",
  },
  cache: {
    Icon: SiRedis,
    isReactIcon: true,
    color: "#FF4438",
    borderColor: "#CC362D",
    label: "REDIS",
  },
  storage: {
    Icon: SiAmazons3,
    isReactIcon: true,
    color: "#569A31",
    borderColor: "#457B27",
    label: "S3",
  },
  search: {
    Icon: SiElasticsearch,
    isReactIcon: true,
    color: "#005571",
    borderColor: "#003F55",
    label: "ELASTIC",
  },
  influxdb: {
    Icon: SiInfluxdb,
    isReactIcon: true,
    color: "#22ADF6",
    borderColor: "#1B8AC5",
    label: "INFLUXDB",
  },
  snowflake: {
    Icon: SiSnowflake,
    isReactIcon: true,
    color: "#29B5E8",
    borderColor: "#2191BA",
    label: "SNOWFLAKE",
  },
  clickhouse: {
    Icon: SiClickhouse,
    isReactIcon: true,
    color: "#FFCC01",
    borderColor: "#CCA301",
    label: "CLICKHOUSE",
  },

  // ── Networking ──
  gateway: {
    Icon: LucideZap,
    isReactIcon: true,
    color: "#FF4F8B",
    borderColor: "#CC3F6F",
    label: "GATEWAY",
  },
  loadBalancer: {
    Icon: SiNginx,
    isReactIcon: true,
    color: "#009639",
    borderColor: "#00782E",
    label: "NGINX",
  },
  cdn: {
    Icon: SiCloudflare,
    isReactIcon: true,
    color: "#F38020",
    borderColor: "#C2661A",
    label: "CDN",
  },
  bus: {
    Icon: SiApachekafka,
    isReactIcon: true,
    color: "#231F20",
    borderColor: "#444444",
    label: "KAFKA",
  },
  queue: {
    Icon: SiRabbitmq,
    isReactIcon: true,
    color: "#FF6600",
    borderColor: "#CC5200",
    label: "RABBITMQ",
  },
  route53: {
    Icon: LucideGlobe,
    isReactIcon: true,
    color: "#8C4FFF",
    borderColor: "#703FCC",
    label: "ROUTE 53",
  },
  nats: {
    Icon: LucideActivity,
    isReactIcon: true,
    color: "#27AAE1",
    borderColor: "#1F88B0",
    label: "NATS",
  },
  socketio: {
    Icon: SiSocketdotio,
    isReactIcon: true,
    color: "#010101",
    borderColor: "#333333",
    label: "SOCKET.IO",
  },
  pusher: {
    Icon: SiPusher,
    isReactIcon: true,
    color: "#300D4F",
    borderColor: "#260A3F",
    label: "PUSHER",
  },

  // ── CI/CD ──
  github_actions: {
    Icon: SiGithubactions,
    isReactIcon: true,
    color: "#2088FF",
    borderColor: "#1A6DCC",
    label: "GH ACTIONS",
  },
  jenkins: {
    Icon: SiJenkins,
    isReactIcon: true,
    color: "#D24939",
    borderColor: "#A83A2E",
    label: "JENKINS",
  },
  circleci: {
    Icon: SiCircleci,
    isReactIcon: true,
    color: "#343434",
    borderColor: "#2A2A2A",
    label: "CIRCLECI",
  },
  gitlab: {
    Icon: SiGitlab,
    isReactIcon: true,
    color: "#FC6D26",
    borderColor: "#C9571E",
    label: "GITLAB",
  },
  argocd: {
    Icon: LucideBox,
    isReactIcon: true,
    color: "#EF7B4D",
    borderColor: "#BF623D",
    label: "ARGO CD",
  },

  // ── Security ──
  vault: {
    Icon: LucideLock,
    isReactIcon: true,
    color: "#60BEA3",
    borderColor: "#4D9882",
    label: "VAULT",
  },
  auth0: {
    Icon: SiAuth0,
    isReactIcon: true,
    color: "#EB5424",
    borderColor: "#BC431D",
    label: "AUTH0",
  },
  okta: {
    Icon: SiOkta,
    isReactIcon: true,
    color: "#007DC1",
    borderColor: "#00649A",
    label: "OKTA",
  },
  waf: {
    Icon: SiCloudflare,
    isReactIcon: true,
    color: "#F38020",
    borderColor: "#C2661A",
    label: "WAF",
  },

  // ── Monitoring ──
  prometheus: {
    Icon: SiPrometheus,
    isReactIcon: true,
    color: "#E6522C",
    borderColor: "#B84123",
    label: "PROMETHEUS",
  },
  grafana: {
    Icon: SiGrafana,
    isReactIcon: true,
    color: "#F46800",
    borderColor: "#C35300",
    label: "GRAFANA",
  },
  datadog: {
    Icon: SiDatadog,
    isReactIcon: true,
    color: "#632CA6",
    borderColor: "#4F2385",
    label: "DATADOG",
  },

  // ── Infrastructure ──
  vpc: {
    Icon: LucideServer,
    isReactIcon: true,
    color: "#232F3E",
    borderColor: "#3A4A5C",
    label: "VPC",
  },
  region: {
    Icon: LucideGlobe,
    isReactIcon: true,
    color: "#232F3E",
    borderColor: "#3A4A5C",
    label: "REGION",
  },

  // ── External Services ──
  user: {
    Icon: UserIcon,
    isReactIcon: true,
    color: "#6366F1",
    borderColor: "#4F46E5",
    label: "USER",
  },
  app: {
    Icon: SiReact,
    isReactIcon: true,
    color: "#20232A",
    borderColor: "#383A45",
    label: "APP",
  },
  api: {
    Icon: LucideGlobe,
    isReactIcon: true,
    color: "#6BA539",
    borderColor: "#55842E",
    label: "API",
  },
  stripe: {
    Icon: SiStripe,
    isReactIcon: true,
    color: "#008CDD",
    borderColor: "#0070B1",
    label: "STRIPE",
  },
  twilio: {
    Icon: SiTwilio,
    isReactIcon: true,
    color: "#F22F46",
    borderColor: "#C12538",
    label: "TWILIO",
  },
  sendgrid: {
    Icon: SiSendgrid,
    isReactIcon: true,
    color: "#1A82E2",
    borderColor: "#1568B5",
    label: "SENDGRID",
  },
  shopify: {
    Icon: SiShopify,
    isReactIcon: true,
    color: "#7AB55C",
    borderColor: "#619149",
    label: "SHOPIFY",
  },
  paypal: {
    Icon: SiPaypal,
    isReactIcon: true,
    color: "#003087",
    borderColor: "#00266B",
    label: "PAYPAL",
  },
};

const providerBrands: Record<string, NodeBrand> = {
  postgresql: {
    Icon: SiPostgresql,
    isReactIcon: true,
    color: "#4169E1",
    borderColor: "#3050B0",
    label: "POSTGRESQL",
  },
  mongodb: {
    Icon: SiMongodb,
    isReactIcon: true,
    color: "#47A248",
    borderColor: "#3D8B3E",
    label: "MONGODB",
  },
  mysql: {
    Icon: SiMysql,
    isReactIcon: true,
    color: "#4479A1",
    borderColor: "#366080",
    label: "MYSQL",
  },
  redis: {
    Icon: SiRedis,
    isReactIcon: true,
    color: "#FF4438",
    borderColor: "#CC362D",
    label: "REDIS",
  },
  oracle: {
    Icon: SiOracle,
    isReactIcon: true,
    color: "#F80000",
    borderColor: "#C60000",
    label: "ORACLE",
  },
  dynamodb: {
    Icon: SiAmazondynamodb,
    isReactIcon: true,
    color: "#4053D6",
    borderColor: "#3342AB",
    label: "DYNAMODB",
  },
};

interface NodeStyle {
  backgroundColor?: string;
  borderColor?: string;
  borderRadius?: number;
  opacity?: number;
  fontColor?: string;
  fontSize?: number;
  icon?: string;
  theme?: string;
}

export function SystemNode({
  id,
  data,
  selected,
  dragging,
  type,
  width,
}: NodeProps<Node<NodeData>>) {
  // React Flow applies style to its wrapper and does not pass it as a node prop.
  const storedStyle = useStore(
    (state) => state.nodeLookup.get(id)?.internals.userNode.style,
  ) as (React.CSSProperties & NodeStyle) | undefined;
  const provider = (data.provider ?? "").toLowerCase();
  const isInfrastructure =
    CONTAINER_TYPES.has(type) && type !== "k8s-namespace";
  const isNote = type === "note";
  const isKubernetes = type.startsWith("k8s-");
  const isK8sNamespace = type === "k8s-namespace";
  const k8sStatus = data.status ?? "";

  const zoneLabelSize = width ? Math.max(9, Math.floor(width / 40)) : 9;
  const zoneIconSize = width ? Math.max(12, Math.floor(width / 30)) : 12;

  const brand: NodeBrand = isKubernetes
    ? {
        Icon: K8sLogo,
        isReactIcon: true,
        color: "#326CE5",
        borderColor: "#2457B5",
        label: type.replace("k8s-", "").toUpperCase() || "K8S",
      }
    : providerBrands[provider] ||
      nodeBrands[type] || {
        Icon: "",
        color: "#4F46E5",
        borderColor: "#4338CA",
        label: (data.originalType || type || "NODE").toUpperCase(),
      };

  const statusOverrides: Record<
    string,
    { color: string; borderColor: string }
  > = {
    healthy: { color: "#22C55E", borderColor: "#16A34A" },
    error: { color: "#EF4444", borderColor: "#DC2626" },
    pending: { color: "#6B7280", borderColor: "#4B5563" },
  };
  const statusBrand =
    isKubernetes && k8sStatus ? statusOverrides[k8sStatus] : null;
  const userAccent = data.accentColor;
  const finalColor = userAccent ?? statusBrand?.color ?? brand.color;
  const finalBorder =
    userAccent ?? statusBrand?.borderColor ?? brand.borderColor;

  // Old editor-created nodes stored the old default look as if it were a
  // customization. Recognize only the complete default tuple; keep all other
  // stored styles intact and never modify the saved node during rendering.
  const legacyBrand = nodeBrands[type] || legacyFallbackBrand;
  const legacyDefault = hasLegacyDefaultAppearance(
    { style: storedStyle, data },
    legacyBrand,
  );
  const customBg = legacyDefault ? undefined : storedStyle?.backgroundColor;
  const customBorder = legacyDefault ? undefined : storedStyle?.borderColor;
  const customRadius = legacyDefault ? undefined : storedStyle?.borderRadius;
  const customFontColor = legacyDefault
    ? undefined
    : data.fontColor || storedStyle?.fontColor;
  const customFontSize = legacyDefault ? undefined : storedStyle?.fontSize;
  const customIconName = data.icon || storedStyle?.icon;
  const customTheme = data.theme || storedStyle?.theme || "default";

  const finalBorderColor = customBorder || finalBorder;
  const finalRadius =
    customRadius !== undefined ? `${customRadius}px` : undefined;
  const finalFontSize =
    customFontSize !== undefined ? `${customFontSize}px` : undefined;

  let themeStyles: React.CSSProperties = {};
  if (customTheme === "neon") {
    themeStyles = {
      boxShadow: `0 0 20px ${finalBorderColor}50, inset 0 1px 0 rgba(255,255,255,0.15)`,
      border: `1.5px solid ${finalBorderColor}`,
    };
  } else if (customTheme === "glass") {
    themeStyles = {
      background: "rgba(255, 255, 255, 0.03)",
      backdropFilter: "blur(20px)",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      boxShadow: "0 8px 32px rgba(0, 0, 0, 0.2)",
    };
  } else if (customTheme === "minimal") {
    themeStyles = {
      background: "transparent",
      border: `1px solid rgba(255,255,255,0.15)`,
      boxShadow: "none",
      backdropFilter: "none",
    };
  }

  // ── Junction Point — Sketch pencil dot (R-10 source dot language) ──
  if (type === "junction") {
    const dot = Sketch.box(14, 14, 7, `${id}:junction`);
    return (
      <div className="relative w-6 h-6 group" data-sketch-junction={id}>
        <svg
          className="layer absolute inset-0 m-auto"
          width="18"
          height="18"
          viewBox="-2 -2 18 18"
          aria-hidden="true"
        >
          <path
            d={dot.fill}
            className="sheet-fill"
            style={{ fill: "var(--paper-top)" }}
          />
          <path d={dot.a} className="pencil" />
          <path d={dot.b} className="pencil2" />
          <circle cx="7" cy="7" r="3" className="dot-start" />
        </svg>
        <Handle
          type="source"
          position={Position.Top}
          style={{
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
          }}
          className="!opacity-0 !w-full !h-full !border-0"
        />
      </div>
    );
  }

  const handleCls =
    "!z-10 !w-2 !h-2 !rounded-full !border-2 !border-blue-400 !bg-white !opacity-0 group-hover:!opacity-100 !transition-opacity !shadow-sm";
  const minimumDimensions = getNodeMinimumDimensions(type);
  const { layer, shape } = nodePresentation(type);
  const category = sketchCategory(type);
  const customRadiusValue =
    customRadius !== undefined && Number.isFinite(customRadius)
      ? customRadius
      : undefined;
  const isLifted = dragging ?? false;
  // Node focus (keyboard) shows loop+handles only; selected adds the
  // highlighter (H9). React Flow nodes are focusable wrappers; the portrait
  // reacts to :focus-visible on the wrapper via CSS in sketch.css
  // (`.node:focus-visible`). Here we only need the selected/lifted states.
  const sketchProps = {
    id,
    category,
    radius:
      customRadiusValue ??
      (shape === "pill" ? 999 : shape === "database" ? 30 : 16),
    shape,
    customFill: customBg,
    customBorder,
    selected: selected ?? false,
    lifted: isLifted,
  };
  void layer;
  const subtitle = nodeSubtitle(
    type,
    data.label,
    data.provider,
    data.originalType,
    data.technology,
  );
  const iconByType: Record<string, keyof typeof HeroIcons> = {
    user: "UserIcon",
    app: "ComputerDesktopIcon",
    route53: "GlobeAltIcon",
    cdn: "CloudIcon",
    loadBalancer: "ArrowsRightLeftIcon",
    gateway: "GlobeAltIcon",
    dns: "GlobeAltIcon",
    firewall: "ShieldCheckIcon",
    "identity-provider": "KeyIcon",
    "secrets-manager": "LockClosedIcon",
    monitoring: "ChartBarIcon",
    "log-store": "CircleStackIcon",
    "metrics-store": "ChartBarIcon",
    "trace-store": "ChartBarIcon",
    "container-registry": "CubeIcon",
    scheduler: "ClockIcon",
    "data-warehouse": "CircleStackIcon",
    "ci-pipeline": "PlayCircleIcon",
    "workflow-task": "Cog6ToothIcon",
    "workflow-decision": "QuestionMarkCircleIcon",
    "workflow-event": "ClockIcon",
    "workflow-input": "ArrowDownOnSquareIcon",
    "workflow-output": "ArrowUpOnSquareIcon",
    "data-source": "ArrowDownOnSquareIcon",
    "data-transform": "Cog6ToothIcon",
    "data-dataset": "CircleStackIcon",
    "data-model": "Square2StackIcon",
    "data-destination": "ArrowUpOnSquareIcon",
    "data-schedule": "ClockIcon",
    server: "ServerIcon",
    microservice: "CodeBracketSquareIcon",
    worker: "CpuChipIcon",
    logic: "BoltIcon",
    database: "CircleStackIcon",
    cache: "BoltIcon",
    search: "MagnifyingGlassIcon",
    storage: "ArchiveBoxIcon",
    queue: "QueueListIcon",
    bus: "QueueListIcon",
    api: "ArrowTopRightOnSquareIcon",
    auth0: "ShieldCheckIcon",
    vault: "ShieldCheckIcon",
    okta: "ShieldCheckIcon",
    waf: "ShieldCheckIcon",
    nats: "QueueListIcon",
    socketio: "SignalIcon",
    pusher: "SignalIcon",
    github_actions: "PlayCircleIcon",
    jenkins: "Cog6ToothIcon",
    circleci: "PlayCircleIcon",
    gitlab: "CodeBracketIcon",
    argocd: "ArrowPathIcon",
    prometheus: "ChartBarIcon",
    grafana: "ChartBarIcon",
    datadog: "ChartBarIcon",
    influxdb: "CircleStackIcon",
    snowflake: "CircleStackIcon",
    clickhouse: "CircleStackIcon",
    stripe: "CreditCardIcon",
    paypal: "CreditCardIcon",
    twilio: "ChatBubbleLeftRightIcon",
    sendgrid: "EnvelopeIcon",
    shopify: "ShoppingBagIcon",
    "k8s-pod": "CubeIcon",
    "k8s-deployment": "Square3Stack3DIcon",
    "k8s-replicaset": "Square2StackIcon",
    "k8s-statefulset": "CircleStackIcon",
    "k8s-daemonset": "ServerStackIcon",
    "k8s-service": "GlobeAltIcon",
    "k8s-ingress": "ArrowDownOnSquareIcon",
    "k8s-configmap": "DocumentTextIcon",
    "k8s-secret": "KeyIcon",
    "k8s-pvc": "CircleStackIcon",
    "k8s-job": "PlayIcon",
    "k8s-cronjob": "ClockIcon",
    "k8s-hpa": "ArrowsUpDownIcon",
  };
  const iconAliases: Record<string, keyof typeof HeroIcons> = {
    Database: "CircleStackIcon",
    Globe: "GlobeAltIcon",
    Server: "ServerIcon",
    Box: "CubeIcon",
    Search: "MagnifyingGlassIcon",
    Zap: "BoltIcon",
  };
  const requestedIcon = customIconName
    ? iconAliases[customIconName] ||
      (customIconName.endsWith("Icon")
        ? customIconName
        : `${customIconName}Icon`)
    : undefined;
  const iconName =
    requestedIcon && HeroIcons[requestedIcon]
      ? requestedIcon
      : (iconByType[type] ?? "CubeIcon");
  const NodeIcon = HeroIcons[iconName] as React.ComponentType<{
    className?: string;
    style?: React.CSSProperties;
  }>;
  const showStatus = isKubernetes && !!k8sStatus;
  const textColor =
    customFontColor ||
    (customBg
      ? nodeTextColor(
          customBg,
          customTheme === "glass" || customTheme === "minimal",
        )
      : "var(--workspace-node-text)");
  const metadata = isKubernetes
    ? [
        data.replicas ? `${String(data.replicas)} replicas` : null,
        data.image,
        data.serviceType,
        data.schedule,
        data.storageSize,
      ]
        .filter(Boolean)
        .map(String)
        .join(" · ")
    : "";
  return (
    <>
      <NodeResizer
        minWidth={minimumDimensions.width}
        minHeight={minimumDimensions.height}
        isVisible={selected}
        lineClassName="!border-blue-500/50"
        lineStyle={{ padding: 6 }}
        handleClassName="!h-2.5 !w-2.5 !bg-white !border-2 !border-blue-500 !rounded-full !shadow-md"
        handleStyle={{ margin: -6 }}
      />
      <div className="group w-full h-full relative">
        {/* Connection Handles — small rounded dots on all 4 cardinal directions */}
        {/* Top */}
        <Handle
          type="target"
          position={Position.Top}
          id="top-target"
          className={handleCls}
        />
        <Handle
          type="source"
          position={Position.Top}
          id="top"
          className={handleCls}
        />

        {/* Bottom */}
        <Handle
          type="target"
          position={Position.Bottom}
          id="bottom-target"
          className={handleCls}
        />
        <Handle
          type="source"
          position={Position.Bottom}
          id="bottom"
          className={handleCls}
        />

        {/* Left */}
        <Handle
          type="target"
          position={Position.Left}
          id="left-target"
          className={handleCls}
        />
        <Handle
          type="source"
          position={Position.Left}
          id="left"
          className={handleCls}
        />

        {/* Right */}
        <Handle
          type="target"
          position={Position.Right}
          id="right-target"
          className={handleCls}
        />
        <Handle
          type="source"
          position={Position.Right}
          id="right"
          className={handleCls}
        />

        {/* ── PLAIN TEXT ANNOTATION ── */}
        {type === "annotation" ? (
          <SketchPortrait {...sketchProps} customFill={customBg}>
            <p
              className="leading-tight font-medium whitespace-pre-wrap break-all w-full max-w-full"
              style={{
                fontFamily: "var(--font-hand)",
                color: customFontColor || "var(--ink)",
                fontSize:
                  finalFontSize ||
                  `${Math.max(14, Math.floor((width || 160) / 10))}px`,
              }}
            >
              {data.label! || "Annotation"}
            </p>
          </SketchPortrait>
        ) : /* ── STICKY NOTE — Sketch paper sheet ── */
        isNote ? (
          <SketchPortrait {...sketchProps} customFill={customBg}>
            <p
              className="leading-relaxed font-medium whitespace-pre-wrap break-words w-full max-w-full p-1"
              style={{
                fontFamily: "var(--font-hand)",
                color:
                  customFontColor ||
                  (customBg ? nodeTextColor(customBg, false) : "var(--ink)"),
                fontSize:
                  finalFontSize ||
                  `${Math.max(14, Math.floor((width || 192) / 12))}px`,
              }}
            >
              {data.label! || ""}
            </p>
          </SketchPortrait>
        ) : /* ── INFRASTRUCTURE CONTAINERS (VPC / Region) — Sketch tray (R-12) ── */
        isInfrastructure ? (
          <SketchPortrait
            {...sketchProps}
            dashed
            customFill={customBg}
            label={
              <div className="tray__label flex items-center gap-1.5">
                {brand.Icon &&
                  (typeof brand.Icon === "string" ? (
                    <img
                      src={brand.Icon}
                      style={{
                        width: zoneLabelSize + 2,
                        height: zoneLabelSize + 2,
                      }}
                      alt=""
                      className="opacity-60"
                    />
                  ) : (
                    <brand.Icon
                      size={zoneLabelSize + 2}
                      style={{
                        color: customFontColor || finalColor,
                        opacity: 0.7,
                      }}
                    />
                  ))}
                <span
                  style={{
                    fontSize: `${zoneLabelSize}px`,
                    color: customFontColor || "var(--graphite)",
                  }}
                >
                  {brand.label}
                  {data.label ? ` / ${data.label}` : ""}
                </span>
              </div>
            }
          >
            {EXPANDABLE_TYPES.has(type) && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  fireEnterNode(id);
                }}
                className="nodrag absolute bottom-1.5 left-2 flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-white/[0.07] transition-colors group/enter"
                title="Open internal project"
                aria-label="Open internal project"
              >
                <HeroIcons.ArrowTopRightOnSquareIcon
                  className="h-3 w-3"
                  style={{ color: finalColor }}
                />
                {(data.subCanvas?.nodes?.length ?? 0) > 0 && (
                  <span
                    className="text-[9px] font-semibold"
                    style={{ color: finalColor }}
                  >
                    {data.subCanvas?.nodes?.length}
                  </span>
                )}
              </button>
            )}
          </SketchPortrait>
        ) : /* ── K8S NAMESPACE CONTAINER — Sketch tray (R-12) ── */
        isK8sNamespace ? (
          <SketchPortrait
            {...sketchProps}
            dashed
            customFill={customBg}
            label={
              <div className="tray__label flex items-center gap-2 self-start">
                <div
                  className="px-3 py-1 rounded-full font-semibold flex items-center gap-1.5"
                  style={{
                    fontSize: `${zoneLabelSize}px`,
                    color: customFontColor || "var(--graphite)",
                    background: "var(--paper-top)",
                  }}
                >
                  <SiKubernetes
                    style={{ width: zoneIconSize, height: zoneIconSize }}
                    className="text-[var(--workspace-node-icon)]"
                  />
                  ns: {data.label!}
                </div>
              </div>
            }
          >
            <span />
          </SketchPortrait>
        ) : (
          /* Sketch portrait: paper sheet + pencil + category wash (R-8/R-9).
             Brand glyph keeps its colour; wash/pen never recolour it. */
          <SketchPortrait {...sketchProps} dashed={shape === "external"}>
            <div className="node__icon">
              <SketchWash id={id} />
              <span
                className="glyph relative"
                style={{ color: customFontColor || userAccent || finalColor }}
              >
                <NodeIcon className="h-6 w-6" />
              </span>
              {showStatus && (
                <span
                  title={`Status: ${k8sStatus}`}
                  aria-label={`Status: ${k8sStatus}`}
                  className={`absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border border-white ${k8sStatus === "healthy" ? "bg-green-600" : k8sStatus === "error" ? "bg-red-600" : "bg-slate-500"}`}
                />
              )}
            </div>
            <div className="node__text" style={{ color: textColor }}>
              <div
                className="node__title"
                title={data.label}
                style={{ fontSize: finalFontSize }}
              >
                {data.label || type}
              </div>
              {subtitle && (
                <div className="node__meta" title={subtitle}>
                  {subtitle}
                </div>
              )}
              {metadata && (
                <div className="node__meta" title={metadata}>
                  {metadata}
                </div>
              )}
            </div>
            {EXPANDABLE_TYPES.has(type) && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  fireEnterNode(id);
                }}
                className="nodrag absolute bottom-1 right-1.5 flex min-h-5 min-w-5 items-center justify-center rounded-md opacity-60 hover:opacity-100 focus-visible:outline focus-visible:outline-2"
                style={{ color: textColor, outlineColor: "var(--ring)" }}
                title="Open internal project"
                aria-label="Open internal project"
              >
                <HeroIcons.ArrowTopRightOnSquareIcon className="h-3 w-3" />
                {(data.subCanvas?.nodes?.length ?? 0) > 0 && (
                  <span className="ml-0.5 text-[9px] font-semibold">
                    {data.subCanvas?.nodes?.length}
                  </span>
                )}
              </button>
            )}
          </SketchPortrait>
        )}

        {data.description && (
          <div
            role="tooltip"
            className="node-description-tooltip pointer-events-none invisible absolute bottom-full left-1/2 z-[1000] mb-2 w-48 -translate-x-1/2 rounded-lg border border-white/10 bg-[#121214] p-2.5 opacity-0 shadow-xl transition-opacity group-hover:visible group-hover:opacity-100"
          >
            <div className="mb-1 text-[11px] font-semibold text-white/90">
              {data.label || type}
            </div>
            <div className="whitespace-pre-wrap text-[11px] leading-relaxed text-white/70">
              {data.description}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
