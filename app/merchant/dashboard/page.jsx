"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { merchantDict } from "../../lib/i18n/merchant";

// Dashboard merchant minimal (Batch A T Merchant, 11 Des 2026):
// sapaan pemilik, kartu status warung (PENDING/APPROVED/REJECTED/
// SUSPENDED + alasan bila ada), ringkasan data warung (nama, alamat,
// telepon, rekening termasker, komisi), foto outlet bila ada, dan
// tombol Keluar. Menu, jam buka, saldo, dan order BELUM ditampilkan
// (Batch B–E) — jangan tampilkan tautan nonaktif untuk itu.
// Data dari GET /merchants/me → { user, merchants: [...] };
// 401 → arahkan ke /merchant/masuk. Keluar: POST /auth/logout lalu
// ke /merchant. Dua bahasa: kamus mrc.* lewat tm().
const STATUS_STYLE = {
  PENDING: { bg: "#fff7e6", border: "#f5d9a8", color: "#8a5a00" },
  APPROVED: { bg: "#eaf7ee", border: "#b7e3c4", color: "#146c2e" },
  REJECTED: { bg: "#fdeeee", border: "#f3c2c2", color: "#9b1c1c" },
  SUSPENDED: { bg: "#fdeeee", border: "#f3c2c2", color: "#9b1c1c" },
};

export default function MerchantDashboard() {
  const router = useRouter();
  const { lang } = useLanguage();
  const tm = (key, vars) => {
    let s = merchantDict[lang]?.[key] ?? merchantDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [state, setState] = useState({ loading: true, error: "", user: null, merchants: [] });
  const [loggingOut, setLoggingOut] = useState(false);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    const r = await apiFetch("/merchants/me");
    if (r.status === 401) {
      router.replace("/merchant/masuk");
      return;
    }
    if (!r.ok) {
      setState({ loading: false, error: r.error || `HTTP ${r.status}`, user: null, merchants: [] });
      return;
    }
    setState({
      loading: false,
      error: "",
      user: r.data?.user || null,
      merchants: Array.isArray(r.data?.merchants) ? r.data.merchants : [],
    });
  }, [router]);

  useEffect(() => { load(); }, [load]);

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/tinulung/auth/logout", { method: "POST", credentials: "include" });
    } catch {
      /* sesi lokal tetap ditinggalkan — arahkan ke landing merchant */
    }
    router.push("/merchant");
  }

  const ownerName = state.user?.name || state.user?.owner_name || "";
  const row = (label, value) =>
    value ? (
      <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", padding: "0.45rem 0", borderBottom: "1px solid #eef2f9" }}>
        <span style={{ color: "#5b6b8c", fontSize: "0.9rem" }}>{label}</span>
        <span style={{ fontWeight: 600, textAlign: "right" }}>{value}</span>
      </div>
    ) : null;

  return (
    <>
      <h1>{tm("mrc.dash.title")}</h1>
      <p className="lead">{ownerName ? tm("mrc.dash.greeting", { name: ownerName }) : tm("mrc.dash.greetingNoName")}</p>

      {state.loading && <p>{tm("mrc.dash.loading")}</p>}

      {!state.loading && state.error && (
        <div className="card" style={{ maxWidth: 560 }}>
          <p style={{ marginTop: 0 }}>{tm("mrc.dash.loadError", { error: state.error })}</p>
          <button type="button" className="btn" onClick={load}>{tm("mrc.dash.retry")}</button>
        </div>
      )}

      {!state.loading && !state.error && state.merchants.length === 0 && (
        <div className="card" style={{ maxWidth: 560 }}>
          <p style={{ marginTop: 0 }}>{tm("mrc.dash.noShop")}</p>
          <Link href="/merchant/daftar" className="btn">{tm("mrc.dash.registerShop")}</Link>
        </div>
      )}

      {!state.loading && !state.error && state.merchants.map((m) => {
        const status = String(m.status || "").toUpperCase();
        const style = STATUS_STYLE[status] || { bg: "#f2f6fd", border: "#dbe6f7", color: "#274BA7" };
        const statusLabel =
          status === "PENDING" ? tm("mrc.dash.status.pending")
          : status === "APPROVED" ? tm("mrc.dash.status.approved")
          : status === "REJECTED" ? tm("mrc.dash.status.rejected")
          : status === "SUSPENDED" ? tm("mrc.dash.status.suspended")
          : tm("mrc.dash.status.unknown", { status: m.status || "—" });
        const statusText =
          status === "PENDING" ? tm("mrc.dash.status.pendingText")
          : status === "APPROVED" ? tm("mrc.dash.status.approvedText")
          : status === "REJECTED" ? tm("mrc.dash.status.rejectedText")
          : status === "SUSPENDED" ? tm("mrc.dash.status.suspendedText")
          : "";
        const commission = Number(m.commission_percent);
        const commissionText = tm("mrc.dash.commissionValue", {
          percent: Number.isFinite(commission) ? String(commission) : "10",
        });
        const bankText = [m.bank_name, m.account_number_masked, m.account_holder]
          .filter(Boolean)
          .join(" · ");
        return (
          <div key={m.id} style={{ maxWidth: 560, display: "flex", flexDirection: "column", gap: "1rem", marginBottom: "1rem" }}>
            <div
              className="card"
              style={{ background: style.bg, border: `1px solid ${style.border}`, margin: 0 }}
            >
              <p style={{ margin: 0, fontWeight: 800, fontSize: "1.1rem", color: style.color }}>{statusLabel}</p>
              {statusText && <p style={{ margin: "0.35rem 0 0", color: "#374151" }}>{statusText}</p>}
              {(status === "REJECTED" || status === "SUSPENDED") && m.rejection_reason && (
                <p style={{ margin: "0.5rem 0 0", color: "#374151" }}>{tm("mrc.dash.reason", { reason: m.rejection_reason })}</p>
              )}
            </div>

            <div className="card" style={{ margin: 0 }}>
              <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.5rem" }}>{tm("mrc.dash.shopTitle")}</h2>
              {m.foto_url && (
                <img
                  src={m.foto_url}
                  alt={m.nama || tm("mrc.dash.shopName")}
                  style={{ display: "block", width: "100%", borderRadius: 16, marginBottom: "0.75rem" }}
                />
              )}
              {row(tm("mrc.dash.shopName"), m.nama)}
              {row(tm("mrc.dash.shopAddress"), m.alamat)}
              {row(tm("mrc.dash.shopPhone"), m.telepon)}
              {row(tm("mrc.dash.bankAccount"), bankText)}
              {row(tm("mrc.dash.commission"), commissionText)}
              {row(tm("mrc.dash.registeredAt"), m.created_at ? formatDateTime(m.created_at, lang) : "")}
            </div>
          </div>
        );
      })}

      <p style={{ maxWidth: 560 }}>
        <button type="button" className="btn btn-ghost" onClick={logout} disabled={loggingOut} style={{ width: "100%" }}>
          {loggingOut ? tm("mrc.dash.loggingOut") : tm("mrc.dash.logout")}
        </button>
      </p>
    </>
  );
}
