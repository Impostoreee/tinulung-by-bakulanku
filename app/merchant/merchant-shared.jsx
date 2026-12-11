"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { apiFetch } from "../lib/tinulung-api";
import { useLanguage } from "../components/LanguageProvider";
import { merchantDict } from "../lib/i18n/merchant";
import { MrcIcon } from "./icons";
import {
  pushSupported, pushPermission, getPushStatus, enablePush, disablePush,
} from "../lib/tinulung-push-client";

// Komponen + hook bersama portal merchant (Batch B T Merchant,
// 11 Des 2026): kamus tm(), muat GET /merchants/me, navigasi
// Dashboard/Menu/Profil/Jam, saklar, format Rupiah, dan unggah foto
// multipart. Halaman: dashboard, menu, profil, jam — semua khusus HP,
// biru Tinulung. Warung aktif dipilih lewat ?m=<id> (dashboard menaut
// dengan id itu); tanpa parameter dipakai warung pertama.
// Batch F Fase 1: outlet aktif juga diingat di localStorage
// (tinulung-merchant-outlet) supaya pilihan cabang bertahan antar
// halaman, pemilih outlet untuk multi-outlet, dan navigasi/kontrol
// menyesuaikan access_role (OWNER/MANAGER/STAFF dari server —
// penyembunyian di sini hanya tampilan, hak ditegakkan API).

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

// Peran sesi di outlet terpilih (dari server, access_role).
// Akun lama sebelum Batch F tidak membawa access_role di respons
// tersimpan — perlakukan sebagai OWNER (outletnya sendiri).
export function accessRole(m) {
  const role = String(m?.access_role || "OWNER").toUpperCase();
  return ["OWNER", "MANAGER", "STAFF"].includes(role) ? role : "STAFF";
}
const ROLE_RANK = { STAFF: 1, MANAGER: 2, OWNER: 3 };
export function roleAtLeast(m, minRole) {
  return ROLE_RANK[accessRole(m)] >= (ROLE_RANK[minRole] || 99);
}
export const OUTLET_STORAGE_KEY = "tinulung-merchant-outlet";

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
  const storedId =
    typeof window !== "undefined"
      ? (() => { try { return window.localStorage.getItem(OUTLET_STORAGE_KEY); } catch { return null; } })()
      : null;
  const merchant =
    state.merchants.find((m) => String(m.id) === String(wantedId)) ||
    state.merchants.find((m) => String(m.id) === String(storedId)) ||
    state.merchants[0] ||
    null;
  // Ingat outlet aktif (?m= menang) supaya halaman berikutnya tanpa
  // parameter tetap di cabang yang sama.
  const activeId = merchant?.id || null;
  useEffect(() => {
    if (!activeId) return;
    try { window.localStorage.setItem(OUTLET_STORAGE_KEY, String(activeId)); } catch { /* abaikan */ }
  }, [activeId]);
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

// POST multipart umum (tambah cabang Batch F): fields teks + file
// opsional { key, file }. Envelope dibaca seperti uploadPhoto.
export async function postMultipart(path, fields, fileField = null) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields || {})) {
    if (v != null && v !== "") body.append(k, String(v));
  }
  if (fileField?.file) body.append(fileField.key || "foto", fileField.file);
  let res;
  try {
    res = await fetch(`/api/tinulung${path}`, { method: "POST", credentials: "include", body });
  } catch {
    return { ok: false, error: "unavailable", status: 0 };
  }
  let raw = null;
  try { raw = await res.json(); } catch { raw = null; }
  if (res.ok && raw?.ok !== false) return { ok: true, error: null, status: res.status, data: raw?.data ?? raw };
  return { ok: false, error: raw?.error || raw?.message || `HTTP ${res.status}`, status: res.status };
}

// Pemilih outlet aktif (hanya tampil bila >1 outlet bisa diakses).
// Pindah outlet = ganti ?m= di halaman yang sama + ingat di
// localStorage (useMerchant membaca keduanya).
export function OutletPicker({ tm, merchants, merchant }) {
  const router = useRouter();
  const pathname = usePathname();
  if (!Array.isArray(merchants) || merchants.length < 2 || !merchant) return null;
  return (
    <div className="mrc-outlet-picker">
      <label htmlFor="mrc-outlet">{tm("mrc.outlet.label")}</label>
      <select
        id="mrc-outlet"
        value={merchant.id}
        onChange={(e) => {
          const id = e.target.value;
          try { window.localStorage.setItem(OUTLET_STORAGE_KEY, id); } catch { /* abaikan */ }
          router.replace(`${pathname}?m=${encodeURIComponent(id)}`);
        }}
      >
        {merchants.map((m) => (
          <option key={m.id} value={m.id}>
            {m.nama || m.id} · {tm(`mrc.role.${accessRole(m)}`)}
          </option>
        ))}
      </select>
    </div>
  );
}

// Menu bawah gaya pratinjau T Merchant: Beranda | Order | Menu |
// Saldo | Lainnya, ikon garis + label 11px, badge merah jumlah
// order masuk bila pemanggil memberi orderBadge (data asli).
// Halaman sub (jam/promo/ulasan/laporan/cabang/staf/profil) masuk
// tab Lainnya. Saldo khusus OWNER — peran lain tabnya menyesuaikan
// (hak tetap ditegakkan API, ini hanya tampilan).
const MORE_KEYS = ["lainnya", "jam", "promo", "ulasan", "laporan", "cabang", "staf", "profil"];
export function MerchantNav({ tm, merchantId, active, merchant = null, orderBadge = 0 }) {
  const q = merchantId ? `?m=${encodeURIComponent(merchantId)}` : "";
  const role = merchant ? accessRole(merchant) : "OWNER";
  const items = [
    ["dashboard", `/merchant/dashboard${q}`, tm("mrc.nav.home"), "home", true],
    ["order", `/merchant/order${q}`, tm("mrc.nav.ordersShort"), "receipt", true],
    ["menu", `/merchant/menu${q}`, tm("mrc.nav.menu"), "book", true],
    ["saldo", `/merchant/saldo${q}`, tm("mrc.nav.balance"), "wallet", role === "OWNER"],
    ["lainnya", `/merchant/lainnya${q}`, tm("mrc.nav.more"), "grid", true],
  ].filter(([, , , , show]) => show);
  const activeKey = MORE_KEYS.includes(active) ? "lainnya" : active;
  return (
    <nav
      className="mrc-nav"
      aria-label={tm("mrc.nav.label")}
      style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}
    >
      {items.map(([key, href, label, icon]) => (
        <Link key={key} href={href} className={activeKey === key ? "mrc-nav-on" : undefined} aria-current={activeKey === key ? "page" : undefined}>
          <MrcIcon name={icon} />
          {label}
          {key === "order" && orderBadge > 0 && (
            <span className="mrc-nav-badge">{orderBadge > 99 ? "99+" : orderBadge}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}

// Kepala halaman sub gaya pratinjau: tombol kembali bulat putih +
// judul 20px. Kembali ke Lainnya (atau href yang diberikan).
export function MerchantTopBar({ tm, title, backHref = "/merchant/lainnya" }) {
  return (
    <div className="mrc-topbar">
      <Link href={backHref} className="mrc-back" aria-label={tm("mrc.common.back")}>
        <MrcIcon name="back" size={20} />
      </Link>
      <h1>{title}</h1>
    </div>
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
