"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import {
  useTm, useMerchant, MerchantNav, MerchantGate, OutletPicker, Switch, Msg,
  formatRupiah, isSuspended, merchantOrderMoney, isCashPayment, accessRole,
  useLoadSeq, useSyncGuard, MerchantConfirm,
} from "../merchant-shared";
import {
  orderRespondState, actionablePendingCount, actionablePendingOrders,
} from "../../lib/tinulung-merchant-ui-logic";

// Order masuk merchant (Batch C T Merchant, 11 Des 2026).
// Kontrak API: GET /merchants/me/orders → { server_now, pending,
// active, history }; POST /merchants/me/orders/[id]/action
// {action:'accept',prep_minutes} | {action:'preparing'} |
// {action:'ready'} | {action:'reject',reason}. Tanpa HP pelanggan.
// Batch D: label uang per order — Tunai = driver menalangi bersih di
// warung; Saldo/QRIS = bersih masuk saldo setelah selesai (komisi
// boleh tampil di portal merchant, tidak ke pelanggan). Angka dari
// merchant_net_amount dst. bila serializer meneruskannya, fallback
// hitung 90% total makanan untuk order lama.
//
// Polling: 5 detik saat ada pending/active, 15 detik saat kosong
// atau tab tersembunyi, + tombol muat ulang manual. Order pending
// BARU (id belum pernah terlihat; muatan pertama tidak dihitung)
// memicu bunyi WebAudio + getar navigator.vibrate — bunyi hanya
// setelah interaksi pengguna pertama (AudioContext dibuat/dilanjutkan
// dari ketukan) dan bisa dimatikan lewat saklar bunyi (tersimpan di
// localStorage perangkat ini). Hitung mundur batas respons memakai
// selisih server_now vs jam perangkat supaya tidak meleset.
const PREP_CHOICES = [10, 15, 20, 30];
// Antrean >100 (bug T-Merchant 12 Des 2026): tiap bagian dimuat
// per jendela 100; "Muat lagi" menaikkan jendela bagian itu dan
// polling berikutnya mempertahankan jendela yang sudah dibuka.
const ORDER_PAGE_SIZE = 100;
const ORDER_WINDOW_MAX = 1000;
const REJECT_REASONS = ["MENU_HABIS", "WARUNG_TUTUP", "TERLALU_RAMAI", "LAINNYA"];
const SOUND_KEY = "tinulung-merchant-order-sound";

function paymentLabel(tm, method) {
  const v = String(method || "").trim().toLowerCase();
  if (v === "tunai" || v === "cash") return tm("mrc.order.payCash");
  if (v === "qris") return tm("mrc.order.payQris");
  if (v.startsWith("saldo")) return tm("mrc.order.payBalance");
  return method || "—";
}

function fmtCountdown(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

export default function MerchantOrders() {
  const router = useRouter();
  const { tm, lang } = useTm();
  const state = useMerchant();
  const m = state.merchant;
  const suspended = isSuspended(m);

  const [data, setData] = useState(null); // { pending, active, history, pagination }
  const [shownLimits, setShownLimits] = useState({
    pending: ORDER_PAGE_SIZE, active: ORDER_PAGE_SIZE, history: ORDER_PAGE_SIZE,
  });
  const [loadingMore, setLoadingMore] = useState(""); // bagian | ""
  const [loadError, setLoadError] = useState("");
  const [pollError, setPollError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [soundOn, setSoundOn] = useState(true);
  const [prepSel, setPrepSel] = useState({}); // orderId -> menit | "custom"
  const [prepCustom, setPrepCustom] = useState({}); // orderId -> string
  const [rejectOpen, setRejectOpen] = useState(null); // orderId | null
  const [rejectReason, setRejectReason] = useState({}); // orderId -> kode
  const [readyConfirm, setReadyConfirm] = useState(null); // order | null
  const [audioReady, setAudioReady] = useState(false);
  const seq = useLoadSeq();
  const guard = useSyncGuard();

  const dataRef = useRef(null);
  const shownLimitsRef = useRef(shownLimits);
  shownLimitsRef.current = shownLimits;
  const offsetRef = useRef(0); // server_now - jam perangkat (ms)
  const seenPendingRef = useRef(new Set());
  const firstLoadRef = useRef(true);
  const audioRef = useRef(null);
  const soundOnRef = useRef(true);
  soundOnRef.current = soundOn;

  // --- bunyi -------------------------------------------------------
  const ensureAudio = useCallback(() => {
    try {
      if (!audioRef.current) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        audioRef.current = new Ctx();
      }
      if (audioRef.current.state === "suspended") {
        audioRef.current.resume().then(() => {
          setAudioReady(audioRef.current?.state === "running");
        }).catch(() => {});
      } else {
        setAudioReady(audioRef.current.state === "running");
      }
      return audioRef.current;
    } catch {
      return null;
    }
  }, []);

  const beep = useCallback(() => {
    const ctx = audioRef.current;
    if (!ctx || ctx.state !== "running") return; // belum ada interaksi
    try {
      [880, 1318].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t0 = ctx.currentTime + i * 0.22;
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.25, t0 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.22);
      });
    } catch {
      /* bunyi gagal — getar + tampilan tetap jalan */
    }
  }, []);

  // Interaksi pertama membuka AudioContext (syarat browser).
  useEffect(() => {
    const unlock = () => ensureAudio();
    window.addEventListener("pointerdown", unlock);
    return () => window.removeEventListener("pointerdown", unlock);
  }, [ensureAudio]);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(SOUND_KEY) === "off") setSoundOn(false);
    } catch { /* abaikan */ }
  }, []);

  function toggleSound(v) {
    setSoundOn(v);
    try { window.localStorage.setItem(SOUND_KEY, v ? "on" : "off"); } catch { /* abaikan */ }
    if (v) {
      ensureAudio();
      // Bunyi uji singkat supaya merchant tahu bunyinya bekerja.
      setTimeout(beep, 60);
    }
  }

  // --- muat + polling ----------------------------------------------
  const merchantId = m?.id || null;
  // Ganti outlet: kosongkan data lama seketika supaya kartu outlet
  // lama tidak bisa diaksi di bawah nama outlet baru (bug A3).
  useEffect(() => {
    seq.invalidate();
    dataRef.current = null;
    setData(null);
    setShownLimits({
      pending: ORDER_PAGE_SIZE, active: ORDER_PAGE_SIZE, history: ORDER_PAGE_SIZE,
    });
    setLoadingMore("");
    setLoadError(""); setPollError(""); setMsg(""); setError("");
    setRejectOpen(null); setReadyConfirm(null);
    seenPendingRef.current = new Set();
    firstLoadRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [merchantId]);
  const load = useCallback(async () => {
    if (!merchantId) return;
    const token = seq.next();
    const lim = shownLimitsRef.current;
    const r = await apiFetch(
      `/merchants/me/orders?merchant_id=${encodeURIComponent(merchantId)}` +
        `&pending_limit=${lim.pending}&active_limit=${lim.active}&history_limit=${lim.history}`,
    );
    if (!seq.isCurrent(token)) return; // respons basi, buang
    if (r.status === 401) {
      router.replace("/merchant/masuk");
      return;
    }
    if (!r.ok) {
      if (dataRef.current) setPollError(r.error || `HTTP ${r.status}`);
      else setLoadError(r.error || `HTTP ${r.status}`);
      return;
    }
    const pending = Array.isArray(r.data?.pending) ? r.data.pending : [];
    const active = Array.isArray(r.data?.active) ? r.data.active : [];
    const history = Array.isArray(r.data?.history) ? r.data.history : [];
    const serverNow = r.data?.server_now ? new Date(r.data.server_now).getTime() : NaN;
    if (Number.isFinite(serverNow)) offsetRef.current = serverNow - Date.now();

    // Bunyi/getar hanya untuk order yang SUDAH bisa direspons —
    // order terjadwal besok tidak mendesak (bug A2).
    const actionable = actionablePendingOrders(pending, Date.now() + offsetRef.current);
    const newOnes = actionable.filter((o) => !seenPendingRef.current.has(String(o.id)));
    for (const o of actionable) seenPendingRef.current.add(String(o.id));
    if (!firstLoadRef.current && newOnes.length > 0) {
      if (soundOnRef.current) beep();
      try { navigator.vibrate?.([200, 100, 200]); } catch { /* abaikan */ }
    }
    firstLoadRef.current = false;

    const next = {
      pending, active, history,
      pagination: r.data?.pagination || null,
      counts: r.data?.counts || null,
    };
    dataRef.current = next;
    setData(next);
    setLoadError("");
    setPollError("");
    setUpdatedAt(new Date());
  }, [router, beep, merchantId, seq]);

  useEffect(() => {
    let cancelled = false;
    let timer = null;
    const tick = async () => {
      await load();
      if (cancelled) return;
      const d = dataRef.current;
      const busyOrders = d && (d.pending.length > 0 || d.active.length > 0);
      const hidden = typeof document !== "undefined" && document.hidden;
      timer = setTimeout(tick, busyOrders && !hidden ? 5000 : 15000);
    };
    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [load]);

  // Bunyi diulang berkala selama order pending yang bisa direspons
  // belum ditangani (bug A6: sekali bunyi mudah terlewat). Berhenti
  // sendiri saat tidak ada lagi pending actionable / bunyi dimatikan.
  const actionableCount = data
    ? actionablePendingCount(data.pending, nowMs + offsetRef.current)
    : 0;
  useEffect(() => {
    if (!soundOn || actionableCount === 0) return undefined;
    const t = setInterval(() => {
      beep();
      try { navigator.vibrate?.([200, 100, 200]); } catch { /* abaikan */ }
    }, 20000);
    return () => clearInterval(t);
  }, [soundOn, actionableCount, beep]);

  // Detik berjalan untuk hitung mundur.
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  async function manualRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  async function loadMore(section) {
    if (loadingMore) return;
    const nextLimit = Math.min(
      ORDER_WINDOW_MAX,
      (shownLimitsRef.current[section] || ORDER_PAGE_SIZE) + ORDER_PAGE_SIZE,
    );
    if (nextLimit === shownLimitsRef.current[section]) return;
    const next = { ...shownLimitsRef.current, [section]: nextLimit };
    shownLimitsRef.current = next;
    setShownLimits(next);
    setLoadingMore(section);
    try {
      await load();
    } finally {
      setLoadingMore("");
    }
  }

  // --- aksi ----------------------------------------------------------
  async function act(order, body, okKey) {
    if (busy || !guard.tryLock()) return;
    setBusy(`act-${order.id}`);
    setMsg("");
    setError("");
    try {
      const r = await apiFetch(`/merchants/me/orders/${order.id}/action`, {
        method: "POST",
        body,
      });
      if (r.ok) {
        setMsg(tm(okKey));
        setRejectOpen(null);
        setReadyConfirm(null);
      } else {
        setError(tm("mrc.order.actionFailed", { error: r.error || `HTTP ${r.status}` }));
      }
      // Sinkronkan tampilan sebelum tombol aktif lagi (bug A7:
      // busy tidak dibersihkan sebelum muat ulang selesai).
      await load();
    } finally {
      setBusy("");
      guard.unlock();
    }
  }

  function accept(order) {
    const sel = prepSel[order.id] ?? 15;
    const minutes = sel === "custom" ? Number(prepCustom[order.id]) : Number(sel);
    if (!Number.isFinite(minutes) || minutes < 5 || minutes > 120) {
      setError(tm("mrc.order.prepInvalid"));
      setMsg("");
      return;
    }
    act(order, { action: "accept", prep_minutes: Math.round(minutes) }, "mrc.order.accepted");
  }

  const serverNowMs = nowMs + offsetRef.current;

  // --- kartu order ---------------------------------------------------
  function orderCard(order, section) {
    const food = order.food_order || {};
    // Serializer merchant mengirim items/food_total/note datar;
    // bentuk food_order bersarang diterima juga sebagai cadangan.
    const items = Array.isArray(order.items)
      ? order.items
      : Array.isArray(food.items)
        ? food.items
        : [];
    const foodTotal =
      order.food_total != null
        ? Number(order.food_total)
        : food.total != null
          ? Number(food.total)
          : items.reduce((sum, i) => sum + (Number(i.subtotal) || 0), 0);
    const note = order.note ?? food.note ?? null;
    const money = merchantOrderMoney(order);
    const orderDone = String(order.status || "").toUpperCase() === "COMPLETED";
    const orderDead =
      ["REJECTED", "EXPIRED"].includes(String(order.merchant_status || "").toUpperCase()) ||
      String(order.status || "").toUpperCase() === "CANCELLED";
    const cash = isCashPayment(order.payment_method);
    const scheduledMs = order.scheduled_at ? new Date(order.scheduled_at).getTime() : NaN;
    const isScheduled = Number.isFinite(scheduledMs) && scheduledMs > serverNowMs;
    const ms = String(order.merchant_status || "").toUpperCase();
    const deadlineMs = order.merchant_respond_deadline
      ? new Date(order.merchant_respond_deadline).getTime()
      : NaN;
    const remaining = Number.isFinite(deadlineMs) ? deadlineMs - serverNowMs : null;
    const acting = busy === `act-${order.id}`;
    const respond = orderRespondState(order, serverNowMs);
    const canRespond = section !== "pending" || respond.canRespond;
    const disabled = suspended || !!busy || !canRespond;

    const historyLabel =
      ms === "REJECTED" || ms === "EXPIRED"
        ? tm(`mrc.order.status.${ms}`)
        : ["COMPLETED", "CANCELLED"].includes(String(order.status || "").toUpperCase())
          ? tm(`mrc.order.status.${String(order.status).toUpperCase()}`)
          : ms && ["ACCEPTED", "PREPARING", "READY"].includes(ms)
            ? tm(`mrc.order.status.${ms}`)
            : order.status || ms || "—";
    const rejectReasonLabel = order.merchant_reject_reason
      ? REJECT_REASONS.includes(order.merchant_reject_reason)
        ? tm(`mrc.order.reason.${order.merchant_reject_reason}`)
        : order.merchant_reject_reason
      : "";

    return (
      <div
        key={order.id}
        className="card"
        style={{
          margin: "0 0 1rem",
          ...(section === "pending"
            ? { border: "2px solid #1B9BFF", boxShadow: "0 4px 18px rgba(27,155,255,.18)" }
            : {}),
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
          <p style={{ margin: 0, fontWeight: 800 }}>
            {order.customer_name ? tm("mrc.order.customer", { name: order.customer_name }) : `#${order.id}`}
          </p>
          {order.created_at && (
            <span style={{ color: "#5b6b8c", fontSize: "0.88rem" }}>
              {tm("mrc.order.placedAt", { time: formatDateTime(order.created_at, lang) })}
            </span>
          )}
        </div>

        {isScheduled && (
          <p style={{ margin: "0.5rem 0 0" }}>
            <span className="mrc-badge mrc-badge-soft">
              {tm("mrc.order.scheduled", { time: formatDateTime(order.scheduled_at, lang) })}
            </span>
          </p>
        )}

        {section === "pending" && !canRespond && respond.opensAtMs && (
          <p className="mrc-respond-later">
            {tm("mrc.order.respondOpensAt", {
              time: new Date(respond.opensAtMs).toLocaleString(
                lang === "en" ? "en-GB" : "id-ID",
                { timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" },
              ),
            })}
          </p>
        )}
        {section === "pending" && canRespond && remaining !== null && (
          remaining > 0 ? (
            <p className="mrc-count" role="timer">
              {tm("mrc.order.respondIn", { time: fmtCountdown(remaining) })}
            </p>
          ) : (
            <p style={{ margin: "0.5rem 0 0", fontWeight: 700, color: "#9b1c1c" }}>
              {tm("mrc.order.respondOverdue")}
            </p>
          )
        )}

        {section !== "pending" && (
          <p style={{ margin: "0.5rem 0 0", fontWeight: 800, color: "#274BA7" }}>
            {section === "active" && ["ACCEPTED", "PREPARING", "READY"].includes(ms)
              ? tm(`mrc.order.status.${ms}`)
              : historyLabel}
          </p>
        )}
        {section === "active" && order.merchant_prep_minutes != null && (
          <p style={{ margin: "0.25rem 0 0", color: "#5b6b8c" }}>
            {tm("mrc.order.prepEstimate", { minutes: order.merchant_prep_minutes })}
          </p>
        )}
        {rejectReasonLabel && (
          <p style={{ margin: "0.25rem 0 0", color: "#5b6b8c" }}>
            {tm("mrc.order.rejectReasonShown", { reason: rejectReasonLabel })}
          </p>
        )}

        <div style={{ margin: "0.75rem 0", borderTop: "1px solid #eef2f9" }}>
          {items.map((item, i) => (
            <div
              key={item.menu_id ?? i}
              style={{ display: "flex", justifyContent: "space-between", gap: "1rem", padding: "0.4rem 0", borderBottom: "1px solid #eef2f9" }}
            >
              <span>
                <strong>{item.qty}×</strong> {item.nama}
                {item.harga != null && (
                  <span style={{ color: "#5b6b8c" }}> · {formatRupiah(item.harga)}</span>
                )}
              </span>
              <span style={{ fontWeight: 700 }}>
                {formatRupiah(item.subtotal ?? (Number(item.harga) || 0) * (Number(item.qty) || 0))}
              </span>
            </div>
          ))}
        </div>

        {note && (
          <p style={{ margin: "0 0 0.5rem", background: "#fff7e6", borderRadius: 12, padding: "0.55rem 0.8rem" }}>
            {tm("mrc.order.note", { note })}
          </p>
        )}

        <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
          <span style={{ fontWeight: 800 }}>
            {tm("mrc.order.foodTotal")}: {formatRupiah(foodTotal)}
          </span>
          <span style={{ color: "#5b6b8c", fontWeight: 600 }}>
            {tm("mrc.order.payment", { method: paymentLabel(tm, order.payment_method) })}
          </span>
        </div>

        {/* Batch F: STAFF hanya melihat talangan tunai driver (uang
            yang ia terima di warung); rincian komisi/bersih masuk
            saldo khusus MANAGER+. */}
        {money && !orderDead && (cash || accessRole(m) !== "STAFF") && (
          <div
            style={{
              marginTop: "0.65rem", borderRadius: 12, padding: "0.6rem 0.85rem",
              background: cash ? "#fff7e6" : "#eaf7ee",
            }}
          >
            <p style={{ margin: 0, fontWeight: 800, color: cash ? "#8a5a00" : "#146c2e" }}>
              {cash
                ? tm(orderDone ? "mrc.order.cashAdvanceDone" : "mrc.order.cashAdvance", {
                    amount: formatRupiah(money.net),
                  })
                : String(order.payment_method || "").toLowerCase().includes("qris")
                  ? tm("mrc.order.qrisCredit", { amount: formatRupiah(money.net) })
                  : tm(orderDone ? "mrc.order.balanceCreditDone" : "mrc.order.balanceCredit", {
                      amount: formatRupiah(money.net),
                    })}
            </p>
            {accessRole(m) !== "STAFF" && Number(order.merchant_discount_amount) > 0 && (
            <p style={{ margin: "0.25rem 0 0", color: "#274BA7", fontSize: "0.88rem", fontWeight: 700 }}>
              {tm("mrc.order.promoBreakdown", {
                name: order.merchant_promo?.nama || "",
                before: formatRupiah(order.merchant_food_total_before_discount),
                discount: formatRupiah(order.merchant_discount_amount),
                food: formatRupiah(money.foodTotal),
              })}
            </p>
            )}
            {accessRole(m) !== "STAFF" && (
            <p style={{ margin: "0.25rem 0 0", color: "#5b6b8c", fontSize: "0.88rem" }}>
              {tm("mrc.order.moneyBreakdown", {
                food: formatRupiah(money.foodTotal),
                percent: money.percent,
                commission: formatRupiah(money.commission),
                net: formatRupiah(money.net),
              })}
            </p>
            )}
          </div>
        )}

        {section === "pending" && rejectOpen !== order.id && (
          <>
            <p style={{ margin: "0.9rem 0 0.45rem", fontWeight: 700 }}>{tm("mrc.order.prepChoice")}</p>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
              {PREP_CHOICES.map((min) => (
                <button
                  key={min}
                  type="button"
                  disabled={disabled}
                  className={`mrc-chip${(prepSel[order.id] ?? 15) === min ? " mrc-chip-on" : ""}`}
                  onClick={() => setPrepSel((s) => ({ ...s, [order.id]: min }))}
                >
                  {tm("mrc.order.prepMinutes", { minutes: min })}
                </button>
              ))}
              <button
                type="button"
                disabled={disabled}
                className={`mrc-chip${prepSel[order.id] === "custom" ? " mrc-chip-on" : ""}`}
                onClick={() => setPrepSel((s) => ({ ...s, [order.id]: "custom" }))}
              >
                {tm("mrc.order.prepCustom")}
              </button>
              {prepSel[order.id] === "custom" && (
                <input
                  value={prepCustom[order.id] || ""}
                  disabled={disabled}
                  inputMode="numeric"
                  placeholder={tm("mrc.order.prepCustomPh")}
                  aria-label={tm("mrc.order.prepChoice")}
                  onChange={(e) =>
                    setPrepCustom((s) => ({ ...s, [order.id]: e.target.value.replace(/[^0-9]/g, "") }))
                  }
                  style={{ width: 130, padding: "0.55rem 0.8rem", borderRadius: 999, border: "1.5px solid #c9d9f5", font: "inherit" }}
                />
              )}
            </div>
            <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.9rem" }}>
              <button
                type="button"
                className="btn"
                disabled={disabled}
                style={{ flex: 1 }}
                onClick={() => accept(order)}
              >
                {acting ? tm("mrc.order.sending") : tm("mrc.order.accept")}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={disabled}
                onClick={() => setRejectOpen(order.id)}
              >
                {tm("mrc.order.reject")}
              </button>
            </div>
          </>
        )}

        {section === "pending" && rejectOpen === order.id && (
          <div style={{ marginTop: "0.9rem", background: "#fdeeee", borderRadius: 12, padding: "0.75rem 0.9rem" }}>
            <p style={{ margin: "0 0 0.35rem", fontWeight: 800 }}>{tm("mrc.order.rejectTitle")}</p>
            <p style={{ margin: "0 0 0.65rem", color: "#5b6b8c" }}>{tm("mrc.order.rejectText")}</p>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
              {REJECT_REASONS.map((code) => (
                <button
                  key={code}
                  type="button"
                  disabled={disabled}
                  className={`mrc-chip${(rejectReason[order.id] || "MENU_HABIS") === code ? " mrc-chip-on" : ""}`}
                  onClick={() => setRejectReason((s) => ({ ...s, [order.id]: code }))}
                >
                  {tm(`mrc.order.reason.${code}`)}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button
                type="button"
                className="btn"
                disabled={disabled}
                style={{ flex: 1 }}
                onClick={() =>
                  act(
                    order,
                    { action: "reject", reason: rejectReason[order.id] || "MENU_HABIS" },
                    "mrc.order.rejectedDone"
                  )
                }
              >
                {acting ? tm("mrc.order.sending") : tm("mrc.order.rejectConfirm")}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={disabled}
                onClick={() => setRejectOpen(null)}
              >
                {tm("mrc.common.cancel")}
              </button>
            </div>
          </div>
        )}

        {section === "active" && ms === "ACCEPTED" && (
          <p style={{ margin: "0.9rem 0 0" }}>
            <button
              type="button"
              className="btn"
              disabled={disabled}
              style={{ width: "100%" }}
              onClick={() => act(order, { action: "preparing" }, "mrc.order.preparingDone")}
            >
              {acting ? tm("mrc.order.sending") : tm("mrc.order.startPreparing")}
            </button>
          </p>
        )}
        {section === "active" && ms === "PREPARING" && (
          <p style={{ margin: "0.9rem 0 0" }}>
            <button
              type="button"
              className="btn"
              disabled={disabled}
              style={{ width: "100%" }}
              onClick={() => setReadyConfirm(order)}
            >
              {acting ? tm("mrc.order.sending") : tm("mrc.order.markReady")}
            </button>
          </p>
        )}
        {section === "active" && ms === "READY" && (
          <p style={{ margin: "0.9rem 0 0", fontWeight: 700, color: "#146c2e" }}>
            {tm("mrc.order.readyWaiting")}
          </p>
        )}
      </div>
    );
  }

  function sectionBlock(titleKey, orders, emptyKey, section) {
    const meta = data?.pagination?.[section] || null;
    const total = meta?.total ?? orders.length;
    const truncated = meta?.truncated === true;
    const canLoadMore =
      truncated && (shownLimits[section] || ORDER_PAGE_SIZE) < ORDER_WINDOW_MAX;
    return (
      <>
        <h2 style={{ fontSize: "1.15rem", fontWeight: 800, margin: "1.25rem 0 0.75rem" }}>
          {tm(titleKey)}
          {section === "pending" && total > 0 && (
            <span className="mrc-badge">{total}</span>
          )}
        </h2>
        {orders.length === 0 ? (
          <div className="card" style={{ margin: "0 0 1rem" }}>
            <p style={{ margin: 0, color: "#5b6b8c" }}>{tm(emptyKey)}</p>
          </div>
        ) : (
          orders.map((o) => orderCard(o, section))
        )}
        {truncated && (
          <div className="mrc-load-more mrc-order-truncated">
            <small role="status">
              {tm("mrc.order.showingCount", { shown: orders.length, total })}
            </small>
            {canLoadMore && (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={loadingMore === section}
                onClick={() => loadMore(section)}
              >
                {loadingMore === section
                  ? tm("mrc.order.loadingMore")
                  : tm("mrc.order.loadMore")}
              </button>
            )}
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <h1>{tm("mrc.order.title")}</h1>
      <p className="lead">{tm("mrc.order.lead")}</p>
      <MerchantGate tm={tm} state={state}>
        {m && (
          <div style={{ maxWidth: 560 }}>
            <OutletPicker tm={tm} merchants={state.merchants} merchant={m} />
            <MerchantNav tm={tm} merchantId={m.id} merchant={m} active="order" orderBadge={actionableCount} />
            {suspended && <p className="mrc-msg mrc-msg-err">{tm("mrc.common.suspendedNote")}</p>}
            <Msg msg={msg} error={error} />

            <div
              style={{
                display: "flex", justifyContent: "space-between", alignItems: "center",
                gap: "1rem", flexWrap: "wrap", margin: "0.5rem 0 0.25rem",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
                <Switch checked={soundOn} label={tm("mrc.order.sound")} onChange={toggleSound} />
                <span style={{ fontWeight: 700 }}>
                  {soundOn
                    ? audioReady
                      ? tm("mrc.order.soundOn")
                      : tm("mrc.order.soundTapToEnable")
                    : tm("mrc.order.soundOff")}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={refreshing}
                style={{ padding: "0.45rem 1rem" }}
                onClick={manualRefresh}
              >
                {refreshing ? tm("mrc.order.refreshing") : tm("mrc.order.refresh")}
              </button>
            </div>
            {updatedAt && (
              <p style={{ margin: "0.25rem 0 0", color: "#5b6b8c", fontSize: "0.88rem" }}>
                {tm("mrc.order.updatedAt", {
                  time: updatedAt.toLocaleTimeString(lang === "en" ? "en-US" : "id-ID", {
                    hour: "2-digit", minute: "2-digit", second: "2-digit",
                  }),
                })}
              </p>
            )}
            {pollError && data && (
              <p className="mrc-msg mrc-msg-err" role="alert">
                {tm("mrc.order.pollError", { error: pollError })}
              </p>
            )}

            {!data && !loadError && <p>{tm("mrc.common.loading")}</p>}
            {!data && loadError && (
              <div className="card" style={{ marginTop: "1rem" }}>
                <p style={{ marginTop: 0 }}>{tm("mrc.order.loadError", { error: loadError })}</p>
                <button type="button" className="btn" onClick={manualRefresh}>
                  {tm("mrc.dash.retry")}
                </button>
              </div>
            )}

            {readyConfirm && (
              <MerchantConfirm
                tm={tm}
                title={tm("mrc.order.readyConfirmTitle")}
                text={tm("mrc.order.readyConfirmText")}
                confirmLabel={tm("mrc.order.markReady")}
                busy={!!busy}
                onCancel={() => setReadyConfirm(null)}
                onConfirm={() => act(readyConfirm, { action: "ready" }, "mrc.order.readyDone")}
              />
            )}
            {data && (
              <>
                {sectionBlock("mrc.order.pendingTitle", data.pending, "mrc.order.pendingEmpty", "pending")}
                {sectionBlock("mrc.order.activeTitle", data.active, "mrc.order.activeEmpty", "active")}
                {sectionBlock("mrc.order.historyTitle", data.history, "mrc.order.historyEmpty", "history")}
              </>
            )}
          </div>
        )}
      </MerchantGate>
    </>
  );
}
