"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "../lib/tinulung-api";
import { useLanguage } from "../components/LanguageProvider";
import { merchantDict } from "../lib/i18n/merchant";

// Komponen + hook bersama portal merchant (Batch B T Merchant,
// 11 Des 2026): kamus tm(), muat GET /merchants/me, navigasi
// Dashboard/Menu/Profil/Jam, saklar, format Rupiah, dan unggah foto
// multipart. Halaman: dashboard, menu, profil, jam — semua khusus HP,
// biru Tinulung. Warung aktif dipilih lewat ?m=<id> (dashboard menaut
// dengan id itu); tanpa parameter dipakai warung pertama.

export function useTm() {
  const { lang } = useLanguage();
  const tm = useCallback(
    (key, vars) => {
      let s = merchantDict[lang]?.[key] ?? merchantDict.id[key] ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
      return s;
    },
    [lang]
  );
  return { tm, lang };
}

export function formatRupiah(n) {
  return `Rp${(Number(n) || 0).toLocaleString("id-ID")}`;
}

export function isSuspended(m) {
  return String(m?.status || "").toUpperCase() === "SUSPENDED";
}

// Muat data merchant; 401 → /merchant/masuk. reload() memuat ulang
// tanpa mengosongkan tampilan (dipakai setelah mutasi).
export function useMerchant() {
  const router = useRouter();
  const [state, setState] = useState({ loading: true, error: "", user: null, merchants: [] });
  const load = useCallback(
    async (keep = false) => {
      if (!keep) setState((s) => ({ ...s, loading: true, error: "" }));
      const r = await apiFetch("/merchants/me");
      if (r.status === 401) {
        router.replace("/merchant/masuk");
        return null;
      }
      if (!r.ok) {
        setState((s) => ({ ...s, loading: false, error: r.error || `HTTP ${r.status}` }));
        return null;
      }
      const merchants = Array.isArray(r.data?.merchants) ? r.data.merchants : [];
      setState({ loading: false, error: "", user: r.data?.user || null, merchants });
      return merchants;
    },
    [router]
  );
  useEffect(() => { load(); }, [load]);
  const wantedId =
    typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("m") : null;
  const merchant =
    state.merchants.find((m) => String(m.id) === String(wantedId)) || state.merchants[0] || null;
  return { ...state, merchant, load, reload: () => load(true) };
}

// PATCH /merchants/me — mengembalikan { ok, error } apa adanya.
export async function patchMerchant(merchantId, fields) {
  const r = await apiFetch("/merchants/me", {
    method: "PATCH",
    body: { merchant_id: merchantId, ...fields },
  });
  return { ok: r.ok, error: r.error, status: r.status, data: r.data };
}

// Unggah foto multipart (pola daftar Batch A: field "foto", envelope
// { ok, data, error } dibaca manual). path relatif /api/tinulung.
export async function uploadPhoto(path, file, method = "PUT", extraFields = null) {
  const body = new FormData();
  body.append("foto", file);
  if (extraFields) {
    for (const [k, v] of Object.entries(extraFields)) body.append(k, v);
  }
  let res;
  try {
    res = await fetch(`/api/tinulung${path}`, { method, credentials: "include", body });
  } catch {
    return { ok: false, error: "unavailable", status: 0 };
  }
  let raw = null;
  try { raw = await res.json(); } catch { raw = null; }
  if (res.ok && raw?.ok !== false) return { ok: true, error: null, status: res.status, data: raw?.data ?? raw };
  return { ok: false, error: raw?.error || raw?.message || `HTTP ${res.status}`, status: res.status };
}

export function MerchantNav({ tm, merchantId, active }) {
  const q = merchantId ? `?m=${encodeURIComponent(merchantId)}` : "";
  const items = [
    ["dashboard", `/merchant/dashboard${q}`, tm("mrc.nav.dashboard")],
    ["menu", `/merchant/menu${q}`, tm("mrc.nav.menu")],
    ["profil", `/merchant/profil${q}`, tm("mrc.nav.profile")],
    ["jam", `/merchant/jam${q}`, tm("mrc.nav.hours")],
  ];
  return (
    <nav className="mrc-nav" aria-label={tm("mrc.nav.label")}>
      {items.map(([key, href, label]) => (
        <Link key={key} href={href} className={active === key ? "mrc-nav-on" : undefined} aria-current={active === key ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function Switch({ checked, onChange, disabled, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!checked}
      aria-label={label}
      className={`mrc-switch${checked ? " mrc-switch-on" : ""}`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

// Kerangka keadaan muat/gagal/tidak ada warung untuk halaman turunan.
export function MerchantGate({ tm, state, children }) {
  if (state.loading) return <p>{tm("mrc.common.loading")}</p>;
  if (state.error)
    return (
      <div className="card" style={{ maxWidth: 560 }}>
        <p style={{ marginTop: 0 }}>{tm("mrc.dash.loadError", { error: state.error })}</p>
        <button type="button" className="btn" onClick={() => state.load()}>{tm("mrc.dash.retry")}</button>
      </div>
    );
  if (!state.merchant)
    return (
      <div className="card" style={{ maxWidth: 560 }}>
        <p style={{ marginTop: 0 }}>{tm("mrc.dash.noShop")}</p>
        <Link href="/merchant/daftar" className="btn">{tm("mrc.dash.registerShop")}</Link>
      </div>
    );
  return children;
}

export function Msg({ msg, error }) {
  if (error) return <p className="mrc-msg mrc-msg-err" role="alert">{error}</p>;
  if (msg) return <p className="mrc-msg mrc-msg-ok" role="status">{msg}</p>;
  return null;
}
