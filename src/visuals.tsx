import {
  Leaf,
  Mountain,
  PawPrint,
  Flower,
  TreePine,
  Triangle,
  Flower2,
  Coffee,
  Globe2,
  Crosshair,
  ChartNoAxesColumn,
  TriangleAlert,
  ShoppingBag,
  Box,
} from "lucide-react";
import { country, Lead } from "@/model";
export function SymbolMark() {
  return (
    <svg width="33" height="33" viewBox="0 0 36 36" fill="none">
      <g stroke="#fb6043" strokeWidth="5" strokeLinecap="round">
        <path d="M31 16a13 13 0 1 1-12-11" />
        <path d="M18 18 30 6" />
      </g>
      <circle r="5.7" cx="18" cy="18" fill="#fb6043" />
    </svg>
  );
}
export function Brand({ l }: { l: Lead }) {
  const n = l.logo ?? -1,
    I = [Leaf, Mountain, PawPrint, Flower, TreePine, Triangle, Flower2, Coffee][
      n
    ];
  return (
    <span
      className="logo"
      style={{
        background:
          [
            "#e0ede1",
            "#193651",
            "#ffe3c5",
            "#f4def0",
            "#eaeadb",
            "#24252a",
            "#def4ee",
            "#f0e0d2",
          ][n] || "#eeeef8",
        color:
          [
            "#2d694c",
            "white",
            "#c36320",
            "#a34883",
            "#5f693d",
            "white",
            "#2b856c",
            "#844422",
          ][n] || "#665abd",
      }}
    >
      {I ? (
        <I
          size={21}
          strokeWidth={n === 3 ? 1.6 : 2}
          fill={n === 2 ? "currentColor" : "none"}
        />
      ) : (
        l.name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}
export function Place({ code }: { code: string }) {
  return (
    <span className="place">
      <span
        style={{
          width: 19,
          height: 14,
          display: "inline-block",
          borderRadius: 2,
          background: `center / cover url(/flags/${code.toLowerCase()}.svg)`,
          boxShadow: "inset 0 0 0 1px #1212120c",
        }}
      />
      {country(code)}
    </span>
  );
}
export function Platform({ name }: { name: string }) {
  return (
    <span className="platform">
      {name === "Shopify" ? (
        <span className="bag">
          <ShoppingBag size={19} fill="#86bb44" stroke="#77a93a" />
          <b>S</b>
        </span>
      ) : name === "WooCommerce" ? (
        <b className="woo">woo</b>
      ) : name === "Wix" ? (
        <b className="wix">WiX</b>
      ) : name === "Squarespace" ? (
        <span className="square">◈</span>
      ) : (
        <Box size={16} color="#e76534" />
      )}
      {name}
    </span>
  );
}
export function Score({ value }: { value: number | null }) {
  if (value === null) return <>N/A</>;
  const c =
    value < 25
      ? "#f45145"
      : value < 45
        ? "#f48b30"
        : value < 60
          ? "#daa71d"
          : "#299d73";
  return (
    <span className="score" style={{ color: c }}>
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke={c}
        strokeWidth="3.5"
      >
        <circle cx="12" cy="12" r="9" opacity=".2" />
        <circle
          cx="12"
          cy="12"
          r="9"
          pathLength="100"
          strokeDasharray={`${value} 100`}
          strokeLinecap="round"
          transform="rotate(-90 12 12)"
        />
      </svg>
      {value}
    </span>
  );
}
const paths = [
  "M0 38 L9 35 L16 29 L24 32 L32 25 L39 26 L46 18 L53 23 L60 21 L68 14 L75 17 L82 9 L90 12 L100 3",
  "M0 37 L9 29 L16 31 L24 20 L32 25 L40 16 L48 21 L56 19 L64 25 L72 16 L79 18 L86 8 L92 11 L100 4",
  "M0 16 L8 22 L16 14 L24 19 L32 12 L40 23 L48 19 L56 26 L64 21 L72 30 L80 26 L88 34 L94 28 L100 31",
  "M0 37 L8 33 L16 35 L24 27 L32 31 L40 20 L48 22 L56 13 L64 19 L72 16 L80 22 L89 10 L95 12 L100 5",
];
export function Cards({
  leads,
  total,
  demo,
}: {
  leads: Lead[];
  total: number;
  demo: boolean;
}) {
  const avg = leads.length
    ? (leads.reduce((a, b) => a + (b.score || 0), 0) / leads.length).toFixed(1)
    : "N/A";
  return (
    <section className="cards">
      {[
        "Qualified leads",
        "Domains audited",
        "Avg. SEO score",
        "Critical issues",
      ].map((s, i) => {
        const Icon = [Crosshair, Globe2, ChartNoAxesColumn, TriangleAlert][i],
          color = ["#fc6445", "#7863eb", "#169f86", "#f59b26"][i];
        return (
          <article key={s}>
            <div>
              <span style={{ background: color + "18", color }}>
                <Icon size={18} strokeWidth={2.2} />
              </span>
              {s}
            </div>
            <strong>
              {
                [
                  leads.length,
                  total,
                  avg,
                  leads.reduce((a, b) => a + b.critical, 0),
                ][i]
              }
              {i === 2 && avg !== "N/A" && <small> / 100</small>}
            </strong>
            {demo && (
              <svg
                className="spark"
                viewBox="0 0 101 48"
                preserveAspectRatio="none"
                aria-hidden
              >
                <defs>
                  <linearGradient x1="0" y1="0" x2="0" y2="1" id={"g" + i}>
                    <stop stopColor={color} stopOpacity=".24" />
                    <stop offset="100%" stopColor={color} stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d={paths[i] + " V48 H0 Z"} fill={`url(#g${i})`} />
                <path
                  d={paths[i]}
                  fill="none"
                  stroke={color}
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </article>
        );
      })}
    </section>
  );
}
