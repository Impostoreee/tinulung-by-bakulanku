"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "../lib/tinulung-api";
import { useLanguage } from "../components/LanguageProvider";
import { merchantDict } from "../lib/i18n/merchant";
import {
  pushSupported, pushPermission, getPushStatus, enablePush, disablePush,
} from "../lib/tinulung-push-client";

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

// Uang merchant satu order (Batch D): total makanan, komisi, bersih
// untuk warung. Kolom snapshot merchant_* (migrasi 037, diteruskan
// serializer bila ada) didahulukan; order lama tanpa kolom dihitung
// fallback komisi 10% dari total makanan (food_total datar dari
// serializeMerchantOrder, atau food_order.total bentuk lama).
// Mengembalikan null bila total makanan tidak diketahui/0.
export function merchantOrderMoney(order) {
  if (!order) return null;
  const num = (v) => {
    if (v == null) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const foodTotal =
    num(order.merchant_food_total) ??
    num(order.food_total) ??
    num(order.food_order?.total);
  if (foodTotal == null || foodTotal <= 0) return null;
  const percent = num(order.merchant_commission_percent) ?? 10;
  const commission =
    num(order.merchant_commission_amount) ??
    Math.round((foodTotal * percent) / 100);
  const net = num(order.merchant_net_amount) ?? foodTotal - commission;
  return { foodTotal, percent, commission, net };
}

export function isCashPayment(method) {
  const v = String(method || "").trim().toLowerCase();
  return v === "tunai" || v === "cash";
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
    ["order", `/merchant/order${q}`, tm("mrc.nav.orders")],
    ["saldo", `/merchant/saldo${q}`, tm("mrc.nav.balance")],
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

// Toggle notifikasi push order masuk (Batch C) — pola
// DriverPushSettings, base endpoint merchant "/merchants/me/push".
// Status: "loading" | "unsupported" | "not-configured" | "denied" |
// "off" | "on". Keadaan belum dikonfigurasi server / ditolak browser
// ditampilkan jujur, bukan tombol aktif palsu.
const MERCHANT_PUSH_BASE = "/merchants/me/push";

export function MerchantPushSettings({ tm }) {
  const [state, setState] = useState("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const refresh = useCallback(async () => {
    if (!pushSupported()) {
      setState("unsupported");
      return;
    }
    try {
      const status = await getPushStatus(MERCHANT_PUSH_BASE);
      if (!status.configured) {
        setState("not-configured");
        return;
      }
      if (pushPermission() === "denied") {
        setState("denied");
        return;
      }
      setState(status.subscribed ? "on" : "off");
    } catch {
      // Endpoint belum bisa dihubungi — jujur sebagai belum bisa
      // diaktifkan, jangan tampilkan tombol yang pasti gagal.
      setState("not-configured");
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    setMsg("");
    try {
      if (state === "on") {
        await disablePush(MERCHANT_PUSH_BASE);
        setState("off");
        setMsg(tm("mrc.push.offMsg"));
      } else {
        await enablePush(MERCHANT_PUSH_BASE);
        setState("on");
        setMsg(tm("mrc.push.onMsg"));
      }
    } catch (err) {
      const code = String(err?.message || "");
      if (code === "unsupported") setState("unsupported");
      else if (code === "not-configured") setState("not-configured");
      else if (code === "denied") setState("denied");
      else setMsg(tm("mrc.push.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ margin: 0 }}>
      <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.5rem" }}>{tm("mrc.push.title")}</h2>
      <p style={{ margin: "0 0 0.75rem", color: "#5b6b8c" }}>{tm("mrc.push.text")}</p>
      {state === "loading" && <p style={{ margin: 0 }}>{tm("mrc.push.loading")}</p>}
      {state === "unsupported" && <p style={{ margin: 0 }}>{tm("mrc.push.unsupported")}</p>}
      {state === "not-configured" && <p style={{ margin: 0 }}>{tm("mrc.push.notConfigured")}</p>}
      {state === "denied" && (
        <>
          <p style={{ margin: "0 0 0.35rem", fontWeight: 700 }}>{tm("mrc.push.denied")}</p>
          <p style={{ margin: 0, color: "#5b6b8c" }}>{tm("mrc.push.deniedHint")}</p>
        </>
      )}
      {(state === "on" || state === "off") && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem" }}>
          <span style={{ fontWeight: 700 }}>{state === "on" ? tm("mrc.push.on") : tm("mrc.push.off")}</span>
          <Switch
            checked={state === "on"}
            disabled={busy}
            label={tm("mrc.push.title")}
            onChange={toggle}
          />
        </div>
      )}
      {busy && <p style={{ margin: "0.5rem 0 0", color: "#5b6b8c" }}>{tm("mrc.push.busy")}</p>}
      {msg && <p style={{ margin: "0.5rem 0 0", fontWeight: 600 }}>{msg}</p>}
    </div>
  );
}
