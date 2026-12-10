"use client";
import { useRef, useState } from "react";

// Grafik Ringkasan admin — SVG murni tanpa library, pola yang sama
// dengan RevenueChart dashboard Bakulanku (area + tooltip hover,
// hari kosong diisi 0). Data ASLI dari GET /admin/overview (daily):
// TIDAK ADA data demo — bila total 0, tampil pesan jujur "belum ada
// data", bukan grafik kosong yang mengarang. Warna biru Modernize
// (#5D87FF) + biru muda #49BEFF (Andrea 11 Des 2026).

function rpCompact(v) {
  const n = Number(v || 0);
  if (n >= 1e9) return `Rp${(n / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 1 })} M`;
  if (n >= 1e6) return `Rp${(n / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt`;
  if (n >= 1e3) return `Rp${Math.round(n / 1e3)} rb`;
  return `Rp${n}`;
}

function fmtDay(key, locale) {
  return new Date(`${key}T00:00:00Z`).toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export function RevenueAreaChart({ daily, locale, emptyLabel, tooltipSuffix }) {
  const [hover, setHover] = useState(null);
  const svgRef = useRef(null);
  const W = 720, H = 260, padL = 52, padR = 12, padT = 14, padB = 28;
  const series = Array.isArray(daily) && daily.length > 0 ? daily : [];
  const max = Math.max(...series.map((p) => p.revenue || 0), 1);
  const x = (i) => padL + (series.length <= 1 ? 0 : (i * (W - padL - padR)) / (series.length - 1));
  const y = (v) => padT + (1 - v / max) * (H - padT - padB);
  const pts = series.map((p, i) => ({ x: x(i), y: y(p.revenue || 0) }));
  let line = "";
  if (pts.length >= 2) {
    line = `M ${pts[0].x},${pts[0].y}`;
    for (let i = 1; i < pts.length - 1; i++) {
      line += ` Q ${pts[i].x},${pts[i].y} ${(pts[i].x + pts[i + 1].x) / 2},${(pts[i].y + pts[i + 1].y) / 2}`;
    }
    line += ` L ${pts[pts.length - 1].x},${pts[pts.length - 1].y}`;
  }
  const area = line ? `${line} L ${pts[pts.length - 1].x},${H - padB} L ${pts[0].x},${H - padB} Z` : "";
  const ticks = [0, Math.round((series.length - 1) / 4), Math.round((series.length - 1) / 2), Math.round(((series.length - 1) * 3) / 4), series.length - 1]
    .filter((v, i, a) => a.indexOf(v) === i);
  const onMove = (e) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const vx = ((e.clientX - rect.left) * W) / rect.width;
    const idx = Math.round(((vx - padL) / (W - padL - padR)) * (series.length - 1));
    setHover(Math.max(0, Math.min(series.length - 1, idx)));
  };
  const totalRev = series.reduce((a, p) => a + (p.revenue || 0), 0);
  if (totalRev === 0) return <p className="muted">{emptyLabel}</p>;
  const hp = hover != null ? series[hover] : null;
  return (
    <div className="adm-chart-wrap">
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label="Grafik pendapatan harian">
        <defs>
          <linearGradient id="admArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#5D87FF" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#5D87FF" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={padL} x2={W - padR} y1={y(max * f)} y2={y(max * f)} stroke="#e6eaf4" strokeWidth="1" />
            <text x={padL - 8} y={y(max * f) + 4} textAnchor="end" fontSize="11" fill="#5b6b8c">{rpCompact(max * f)}</text>
          </g>
        ))}
        {area && <path d={area} fill="url(#admArea)" />}
        {line && <path d={line} fill="none" stroke="#5D87FF" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
        {pts.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={hover === i ? 5 : 3.5} fill="#fff" stroke="#5D87FF" strokeWidth="2" />
        ))}
        {ticks.map((i) => (
          <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === series.length - 1 ? "end" : "middle"} fontSize="11" fill="#5b6b8c">{fmtDay(series[i].date, locale)}</text>
        ))}
        {hp && (
          <line x1={pts[hover].x} x2={pts[hover].x} y1={padT} y2={H - padB} stroke="#5D87FF" strokeWidth="1" strokeDasharray="3 3" />
        )}
      </svg>
      {hp && (
        <div className="adm-tip" style={{ left: `${(pts[hover].x / W) * 100}%`, top: 0 }}>
          {fmtDay(hp.date, locale)} · {rpCompact(hp.revenue)} · {hp.orders} {tooltipSuffix}
        </div>
      )}
    </div>
  );
}

export function OrdersBarChart({ daily, locale, emptyLabel }) {
  const W = 720, H = 240, padL = 40, padR = 12, padT = 22, padB = 28;
  const series = Array.isArray(daily) && daily.length > 0 ? daily : [];
  const max = Math.max(...series.map((p) => p.orders || 0), 1);
  const slot = (W - padL - padR) / Math.max(series.length, 1);
  const barW = Math.min(44, slot * 0.55);
  const y = (v) => padT + (1 - v / max) * (H - padT - padB);
  const total = series.reduce((a, p) => a + (p.orders || 0), 0);
  if (total === 0) return <p className="muted">{emptyLabel}</p>;
  return (
    <div className="adm-chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Grafik order harian">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={padL} x2={W - padR} y1={y(max * f)} y2={y(max * f)} stroke="#e6eaf4" strokeWidth="1" />
            <text x={padL - 8} y={y(max * f) + 4} textAnchor="end" fontSize="11" fill="#5b6b8c">{Math.round(max * f)}</text>
          </g>
        ))}
        {series.map((p, i) => {
          const bx = padL + i * slot + (slot - barW) / 2;
          const by = y(p.orders || 0);
          // Ala Modernize (Employee Salary): batang tertinggi biru
          // #5D87FF, batang lain abu muda — bukan semua biru.
          const fill = (p.orders || 0) === 0 ? "#dfe7f5" : (p.orders || 0) === max ? "#5D87FF" : "#E3EAF7";
          return (
            <g key={p.date}>
              <rect x={bx} y={by} width={barW} height={Math.max(0, H - padB - by)} rx={6} fill={fill} />
              {(p.orders || 0) > 0 && (
                <text x={bx + barW / 2} y={by - 6} textAnchor="middle" fontSize="12" fontWeight="700" fill="#0f1e3d">{p.orders}</text>
              )}
              <text x={bx + barW / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="#5b6b8c">{fmtDay(p.date, locale)}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// Donut status order hari ini (ala "Yearly Breakup" Modernize):
// segmen SVG murni; total di tengah; legenda dirender halaman.
export function DonutChart({ segments }) {
  const items = (segments || []).filter((s) => (s.value || 0) > 0);
  const total = items.reduce((a, s) => a + s.value, 0);
  const R = 70, C = 2 * Math.PI * R;
  let offset = 0;
  if (total === 0) return null;
  return (
    <div className="adm-donut" role="img" aria-label={`Donut status order, total ${total}`}>
      <svg viewBox="0 0 180 180" style={{ width: 180, height: 180, display: "block" }}>
        <circle cx="90" cy="90" r={R} fill="none" stroke="#EDF1F8" strokeWidth="26" />
        {items.map((s) => {
          const len = (s.value / total) * C;
          const dash = `${Math.max(0, len - 2)} ${C - Math.max(0, len - 2)}`;
          const off = -offset;
          offset += len;
          return (
            <circle key={s.label} cx="90" cy="90" r={R} fill="none" stroke={s.color} strokeWidth="26"
              strokeDasharray={dash} strokeDashoffset={off} transform="rotate(-90 90 90)" />
          );
        })}
        <text x="90" y="86" textAnchor="middle" fontSize="30" fontWeight="800" fill="#0f1e3d">{total}</text>
        <text x="90" y="108" textAnchor="middle" fontSize="12" fill="#5b6b8c">order</text>
      </svg>
    </div>
  );
}

// Sparkline pendapatan 7 hari (ala "Monthly Earnings" Modernize):
// garis + area tanpa sumbu/label; total 0 = pesan jujur.
export function Sparkline({ daily, emptyLabel }) {
  const series = Array.isArray(daily) && daily.length > 0 ? daily : [];
  const total = series.reduce((a, p) => a + (p.revenue || 0), 0);
  if (total === 0) return <p className="muted">{emptyLabel}</p>;
  const W = 720, H = 84, padT = 10, padB = 6;
  const max = Math.max(...series.map((p) => p.revenue || 0), 1);
  const x = (i) => (series.length <= 1 ? W / 2 : (i * W) / (series.length - 1));
  const y = (v) => padT + (1 - v / max) * (H - padT - padB);
  const pts = series.map((p, i) => ({ x: x(i), y: y(p.revenue || 0) }));
  let line = "";
  if (pts.length >= 2) {
    line = `M ${pts[0].x},${pts[0].y}`;
    for (let i = 1; i < pts.length - 1; i++) {
      line += ` Q ${pts[i].x},${pts[i].y} ${(pts[i].x + pts[i + 1].x) / 2},${(pts[i].y + pts[i + 1].y) / 2}`;
    }
    line += ` L ${pts[pts.length - 1].x},${pts[pts.length - 1].y}`;
  }
  const area = line ? `${line} L ${pts[pts.length - 1].x},${H - padB} L ${pts[0].x},${H - padB} Z` : "";
  return (
    <div className="adm-sparkline" role="img" aria-label="Sparkline pendapatan 7 hari">
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} preserveAspectRatio="none">
        <defs>
          <linearGradient id="admSpark" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#5D87FF" stopOpacity="0.20" />
            <stop offset="100%" stopColor="#5D87FF" stopOpacity="0" />
          </linearGradient>
        </defs>
        {area && <path d={area} fill="url(#admSpark)" />}
        {line && <path d={line} fill="none" stroke="#5D87FF" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
      </svg>
    </div>
  );
}
