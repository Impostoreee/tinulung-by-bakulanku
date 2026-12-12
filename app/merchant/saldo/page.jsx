"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import {
  useTm, useMerchant, MerchantNav, MerchantGate, OutletPicker, formatRupiah, isSuspended, accessRole, useLoadSeq,
} from "../merchant-shared";

// Saldo merchant (Batch D+E T Merchant, 11 Des 2026): kartu saldo
// saat ini + masuk hari ini + riwayat mutasi dari GET
// /merchants/me/balance?merchant_id=<warung aktif>, lalu pencairan
// H+1 dari GET /merchants/me/payouts?merchant_id=&date=YYYY-MM-DD:
// kartu pencairan (terjadwal PENDING, tersedia belum terjadwal,
// siap cair, tertahan di bawah minimum Rp10.000, rekening TERSAMAR,
// peringatan rekening belum lengkap), riwayat pencairan
// PENDING/PAID/FAILED, dan statement penjualan per tanggal
// (order Tunai terpisah dari yang terkredit ke saldo). Pencairan
// otomatis H+1 — TANPA tombol tarik. Warung SUSPENDED tetap bisa
// melihat semua ini. Batch F: halaman ini khusus OWNER (API
// balance/payouts menolak MANAGER/STAFF 403). Komisi tampil di sini karena ini portal
// merchant. Nomor rekening PENUH tidak pernah tampil di sini.
function paymentLabel(tm, method) {
  const v = String(method || "").trim().toLowerCase();
  if (v === "tunai" || v === "cash") return tm("mrc.order.payCash");
  if (v === "qris") return tm("mrc.order.payQris");
  if (v.startsWith("saldo")) return tm("mrc.order.payBalance");
  return method || "—";
}

// Tanggal periode "YYYY-MM-DD" -> tanggal lokal terbaca (tanpa jam,
// tanpa geser zona waktu). Nilai lain diteruskan apa adanya.
function formatDateOnly(value, lang) {
  if (!value) return "—";
  const m = String(value).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(value);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(
    lang === "en" ? "en-US" : "id-ID",
    { day: "numeric", month: "short", year: "numeric" },
  );
}

export default function MerchantBalance() {
  const router = useRouter();
  const { tm, lang } = useTm();
  const state = useMerchant();
  const m = state.merchant;
  const merchantId = m?.id || null;

  const [data, setData] = useState(null); // { balance, today_in, entries }
  const [loadError, setLoadError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  // Pencairan H+1 (Batch E): respons GET /merchants/me/payouts.
  const [payout, setPayout] = useState(null);
  const [payoutError, setPayoutError] = useState("");
  const [stmtDate, setStmtDate] = useState("");
  const [stmtLoading, setStmtLoading] = useState(false);
  const [loadingMoreEntries, setLoadingMoreEntries] = useState(false);
  const [loadingMorePayouts, setLoadingMorePayouts] = useState(false);

  const isOwner = m ? accessRole(m) === "OWNER" : false;
  // Token urutan terpisah per sumber: muat saldo dan pencairan jalan
  // bersamaan, token bersama membuat salah satunya selalu dibuang.
  const balanceSeq = useLoadSeq();
  const payoutSeq = useLoadSeq();
  // Ganti outlet: kosongkan angka lama (bug A3).
  useEffect(() => {
    balanceSeq.invalidate();
    payoutSeq.invalidate();
    setData(null); setPayout(null);
    setLoadError(""); setPayoutError(""); setStmtDate("");
    setLoadingMoreEntries(false); setLoadingMorePayouts(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [merchantId]);
  const load = useCallback(async (offset = 0, append = false) => {
    if (!merchantId || !isOwner) return;
    const token = balanceSeq.next();
    const r = await apiFetch(
      `/merchants/me/balance?merchant_id=${encodeURIComponent(merchantId)}&limit=50&offset=${offset}`,
    );
    if (!balanceSeq.isCurrent(token)) return;
    if (r.status === 401) {
      router.replace("/merchant/masuk");
      return;
    }
    if (!r.ok) {
      setLoadError(r.error || `HTTP ${r.status}`);
      return;
    }
    const pageEntries = Array.isArray(r.data?.entries) ? r.data.entries : [];
    setData((prev) => {
      const entries = append && prev
        ? [
            ...prev.entries,
            ...pageEntries.filter(
              (e) => !prev.entries.some((old) => String(old.id) === String(e.id)),
            ),
          ]
        : pageEntries;
      return {
        balance: Number(r.data?.balance) || 0,
        today_in: Number(r.data?.today_in) || 0,
        entries,
        entries_pagination: r.data?.entries_pagination || null,
      };
    });
    setLoadError("");
  }, [merchantId, router, isOwner, balanceSeq]);

  async function loadMoreEntries() {
    if (loadingMoreEntries || !data?.entries_pagination?.has_more) return;
    setLoadingMoreEntries(true);
    try {
      await load(data.entries.length, true);
    } finally {
      setLoadingMoreEntries(false);
    }
  }

  // Tanpa date: statement tanggal bawaan dari API (mengisi input
  // tanggal). Dengan date: statement tanggal pilihan merchant.
  const loadPayouts = useCallback(
    async (date, offset = 0, append = false) => {
      if (!merchantId || !isOwner) return;
      const token = payoutSeq.next();
      const qs = new URLSearchParams({
        merchant_id: merchantId,
        limit: "50",
        offset: String(offset),
      });
      if (date) qs.set("date", date);
      const r = await apiFetch(`/merchants/me/payouts?${qs.toString()}`);
      if (!payoutSeq.isCurrent(token)) return;
      if (r.status === 401) {
        router.replace("/merchant/masuk");
        return;
      }
      if (!r.ok) {
        setPayoutError(r.error || `HTTP ${r.status}`);
        return;
      }
      setPayout((prev) => {
        if (!append || !prev) return r.data || {};
        const prevPayouts = Array.isArray(prev.payouts) ? prev.payouts : [];
        const pagePayouts = Array.isArray(r.data?.payouts) ? r.data.payouts : [];
        return {
          ...r.data,
          payouts: [
            ...prevPayouts,
            ...pagePayouts.filter(
              (p) => !prevPayouts.some((old) => String(old.id) === String(p.id)),
            ),
          ],
        };
      });
      setPayoutError("");
      const apiDate = r.data?.statement?.date;
      if (apiDate) setStmtDate((prev) => prev || String(apiDate).slice(0, 10));
    },
    [merchantId, router, isOwner, payoutSeq],
  );

  async function loadMorePayouts() {
    if (loadingMorePayouts || !payout?.payouts_pagination?.has_more) return;
    setLoadingMorePayouts(true);
    try {
      await loadPayouts(
        stmtDate || undefined,
        Array.isArray(payout.payouts) ? payout.payouts.length : 0,
        true,
      );
    } finally {
      setLoadingMorePayouts(false);
    }
  }

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadPayouts(); }, [loadPayouts]);

  async function manualRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    await Promise.all([load(), loadPayouts(stmtDate || undefined)]);
    setRefreshing(false);
  }

  async function showStatement() {
    if (!stmtDate || stmtLoading) return;
    setStmtLoading(true);
    await loadPayouts(stmtDate);
    setStmtLoading(false);
  }

  const row = (label, value, strong = false) =>
    value != null && value !== "" ? (
      <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", padding: "0.35rem 0", borderBottom: "1px solid #eef2f9" }}>
        <span style={{ color: "#5b6b8c", fontSize: "0.9rem" }}>{label}</span>
        <span style={{ fontWeight: strong ? 800 : 600, textAlign: "right" }}>{value}</span>
      </div>
    ) : null;

  const payoutStatusLabel = (code) => {
    const label = tm(`mrc.payout.status.${String(code || "").toUpperCase()}`);
    return label.startsWith("mrc.") ? code || "—" : label;
  };
  const payoutBadgeStyle = (code) =>
    code === "PAID"
      ? { background: "#eaf7ee", color: "#146c2e" }
      : code === "FAILED"
        ? { background: "#fdeeee", color: "#9b1c1c" }
        : { background: "#fff7e6", color: "#8a5a00" };

  // Rekening hanya dari field tersamar API — nomor rekening penuh
  // tidak pernah dibaca/ditampilkan di frontend merchant.
  const maskedBank = (src) =>
    [src?.bank_name, src?.account_number_masked, src?.account_holder]
      .filter(Boolean)
      .join(" · ");

  function entryCard(entry) {
    const isCash = entry.kind === "CASH_PAID_BY_DRIVER";
    // Debit pencairan dilabeli "Pencairan ke rekening" (bug sisa B),
    // bukan generik "Saldo berkurang".
    const isPayout = entry.kind === "PAYOUT";
    const isDebit = entry.kind === "SALDO_DEBIT" || Number(entry.amount) < 0;
    const kindLabel = isCash
      ? tm("mrc.saldo.kindCash")
      : isPayout
        ? tm("mrc.bugB.kindPayout")
        : isDebit
          ? tm("mrc.saldo.kindDebit")
          : tm("mrc.saldo.kindCredit");
    const amount = Number(entry.amount) || 0;
    return (
      <div key={entry.id} className="card" style={{ margin: "0 0 0.75rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
          <span
            className="mrc-badge mrc-badge-soft"
            style={isCash ? { background: "#fff7e6", color: "#8a5a00" } : undefined}
          >
            {kindLabel}
          </span>
          {!isCash && (
            <span style={{ fontWeight: 800, color: amount < 0 ? "#9b1c1c" : "#146c2e" }}>
              {amount < 0 ? "−" : "+"}{formatRupiah(Math.abs(amount))}
            </span>
          )}
        </div>
        {entry.created_at && (
          <p style={{ margin: "0.45rem 0 0.25rem", color: "#5b6b8c", fontSize: "0.88rem" }}>
            {formatDateTime(entry.created_at, lang)}
          </p>
        )}
        {row(tm("mrc.order.foodTotal"), entry.food_total != null ? formatRupiah(entry.food_total) : null)}
        {row(
          tm("mrc.saldo.commission", { percent: entry.commission_percent ?? 10 }),
          entry.commission_amount != null ? `−${formatRupiah(entry.commission_amount)}` : null,
        )}
        {row(tm("mrc.saldo.net"), entry.net_amount != null ? formatRupiah(entry.net_amount) : null, true)}
        {!isPayout && (
          <p style={{ margin: "0.45rem 0 0", color: "#5b6b8c", fontSize: "0.9rem", fontWeight: 600 }}>
            {tm("mrc.order.payment", { method: paymentLabel(tm, entry.payment_method) })}
          </p>
        )}
      </div>
    );
  }

  function payoutCard(p) {
    return (
      <div key={p.id} className="card" style={{ margin: "0 0 0.75rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
          <span className="mrc-badge mrc-badge-soft" style={payoutBadgeStyle(p.status)}>
            {payoutStatusLabel(p.status)}
          </span>
          <span style={{ fontWeight: 800 }}>{formatRupiah(p.amount)}</span>
        </div>
        <p style={{ margin: "0.45rem 0 0.25rem", color: "#5b6b8c", fontSize: "0.88rem" }}>
          {tm("mrc.payout.period", {
            start: formatDateOnly(p.period_start_date, lang),
            end: formatDateOnly(p.period_end_date, lang),
          })}
        </p>
        {row(tm("mrc.payout.bankAccount"), maskedBank(p) || null)}
        {row(tm("mrc.payout.createdAt"), p.created_at ? formatDateTime(p.created_at, lang) : null)}
        {row(tm("mrc.payout.paidAt"), p.paid_at ? formatDateTime(p.paid_at, lang) : null)}
        {p.status === "FAILED" && p.failure_reason && (
          <p className="mrc-msg mrc-msg-err" style={{ margin: "0.6rem 0 0" }}>
            {tm("mrc.payout.failureReason", { reason: p.failure_reason })}
          </p>
        )}
        {p.admin_note && (
          <p style={{ margin: "0.45rem 0 0", color: "#5b6b8c", fontSize: "0.9rem" }}>
            {tm("mrc.payout.adminNote", { note: p.admin_note })}
          </p>
        )}
      </div>
    );
  }

  function statementOrderCard(o) {
    const isCash = o.is_cash === true;
    return (
      <div key={o.order_id} className="card" style={{ margin: "0 0 0.75rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
          <span
            className="mrc-badge mrc-badge-soft"
            style={isCash ? { background: "#fff7e6", color: "#8a5a00" } : undefined}
          >
            {isCash ? tm("mrc.saldo.kindCash") : tm("mrc.payout.credited")}
          </span>
          <span style={{ fontWeight: 800 }}>{formatRupiah(o.net_amount)}</span>
        </div>
        <p style={{ margin: "0.45rem 0 0.25rem", color: "#5b6b8c", fontSize: "0.88rem", wordBreak: "break-all" }}>
          {tm("mrc.payout.orderLabel", { id: o.order_id })}
          {o.completed_at ? ` · ${formatDateTime(o.completed_at, lang)}` : ""}
        </p>
        {Number(o.discount_amount) > 0 &&
          row(
            tm("mrc.payout.foodBeforeDiscount"),
            o.food_total_before_discount != null
              ? formatRupiah(o.food_total_before_discount)
              : null,
          )}
        {Number(o.discount_amount) > 0 &&
          row(tm("mrc.payout.discount"), `−${formatRupiah(o.discount_amount)}`)}
        {row(tm("mrc.order.foodTotal"), o.food_total != null ? formatRupiah(o.food_total) : null)}
        {row(
          tm("mrc.saldo.commission", { percent: o.commission_percent ?? 10 }),
          o.commission_amount != null ? `−${formatRupiah(o.commission_amount)}` : null,
        )}
        {row(tm("mrc.saldo.net"), o.net_amount != null ? formatRupiah(o.net_amount) : null, true)}
        {isCash
          ? row(tm("mrc.payout.cashNet"), formatRupiah(o.net_amount))
          : row(
              tm("mrc.payout.credited"),
              o.credited_amount != null ? formatRupiah(o.credited_amount) : null,
            )}
        <p style={{ margin: "0.45rem 0 0", color: "#5b6b8c", fontSize: "0.9rem", fontWeight: 600 }}>
          {tm("mrc.order.payment", { method: paymentLabel(tm, o.payment_method) })}
        </p>
      </div>
    );
  }

  const statement = payout?.statement || null;
  const stmtOrders = Array.isArray(statement?.orders) ? statement.orders : [];
  const stmtTotals = statement?.totals || {};
  const payoutHistory = Array.isArray(payout?.payouts) ? payout.payouts : [];
  const nextPayout = payout?.next_payout || null;

  return (
    <>
      <h1>{tm("mrc.saldo.title")}</h1>
      <p className="lead">{tm("mrc.saldo.lead")}</p>
      <MerchantGate tm={tm} state={state}>
        {m && (
          <div style={{ maxWidth: 560 }}>
            <OutletPicker tm={tm} merchants={state.merchants} merchant={m} />
            <MerchantNav tm={tm} merchantId={m.id} merchant={m} active="saldo" />
            {isSuspended(m) && (
              <p className="mrc-msg mrc-msg-err">{tm("mrc.common.suspendedNote")}</p>
            )}
            {!isOwner && <p className="mrc-msg mrc-msg-err">{tm("mrc.role.forbidden")}</p>}

            {isOwner && !data && !loadError && <p>{tm("mrc.common.loading")}</p>}
            {isOwner && !data && loadError && (
              <div className="card" style={{ marginTop: "1rem" }}>
                <p style={{ marginTop: 0 }}>{tm("mrc.saldo.loadError", { error: loadError })}</p>
                <button type="button" className="btn" onClick={manualRefresh}>
                  {tm("mrc.dash.retry")}
                </button>
              </div>
            )}

            {data && (
              <>
                <div className="mrc-balance">
                  <p style={{ margin: 0, opacity: 0.92, fontWeight: 600 }}>
                    {tm("mrc.saldo.current")}{m.nama ? ` · ${m.nama}` : ""}
                  </p>
                  <p className="mrc-amt">
                    {formatRupiah(data.balance)}
                  </p>
                  {/* today_in = bersih hari ini (kredit - debit);
                      pada hari pencairan bisa negatif — labelnya
                      dibuat jelas, bukan "Masuk hari ini: Rp-…" */}
                  <p style={{ margin: "0.35rem 0 0", fontWeight: 700 }}>
                    {data.today_in < 0
                      ? `${tm("mrc.bugB.todayNet")}: −${formatRupiah(Math.abs(data.today_in))}`
                      : `${tm("mrc.saldo.todayIn")}: ${formatRupiah(data.today_in)}`}
                  </p>
                  {data.today_in < 0 && (
                    <p className="mrc-bugb-todaynote">{tm("mrc.bugB.todayNetNote")}</p>
                  )}
                </div>

                <p style={{ margin: "0 0 1rem", color: "#5b6b8c" }}>
                  {tm("mrc.saldo.payoutNote")}
                </p>
              </>
            )}

            {/* Pencairan H+1 (Batch E) — tampil terpisah dari mutasi
                supaya tetap terlihat walau salah satu API gagal. */}
            {isOwner && !payout && !payoutError && <p>{tm("mrc.common.loading")}</p>}
            {!payout && payoutError && (
              <div className="card" style={{ margin: "0 0 1rem" }}>
                <p style={{ marginTop: 0 }}>{tm("mrc.payout.loadError", { error: payoutError })}</p>
                <button type="button" className="btn" onClick={manualRefresh}>
                  {tm("mrc.dash.retry")}
                </button>
              </div>
            )}
            {payout && (
              <>
                {payoutError && (
                  <p className="mrc-msg mrc-msg-err" role="alert">
                    {tm("mrc.payout.loadError", { error: payoutError })}
                  </p>
                )}
                <h2 style={{ fontSize: "1.15rem", fontWeight: 800, margin: "0.5rem 0 0.75rem" }}>
                  {tm("mrc.payout.title")}
                </h2>
                <div className="card" style={{ margin: "0 0 1rem" }}>
                  {row(tm("mrc.payout.scheduled"), formatRupiah(payout.pending_total), true)}
                  {row(tm("mrc.payout.available"), formatRupiah(payout.available_balance))}
                  {row(tm("mrc.payout.eligible"), formatRupiah(payout.eligible_amount))}
                  {row(
                    tm("mrc.payout.heldBelowMin", {
                      minimum: formatRupiah(payout.payout_minimum ?? 10000),
                    }),
                    formatRupiah(payout.held_below_minimum),
                  )}
                  {nextPayout &&
                    row(
                      tm("mrc.payout.nextTitle"),
                      `${tm("mrc.payout.nextPeriod", { date: formatDateOnly(nextPayout.period_end, lang) })} · ${formatRupiah(nextPayout.eligible_amount)} · ${nextPayout.ready ? tm("mrc.payout.nextReady") : tm("mrc.payout.nextNotReady")}`,
                    )}
                  {row(tm("mrc.payout.bankAccount"), maskedBank(payout) || null)}
                  {nextPayout?.reason && (
                    <p style={{ margin: "0.45rem 0 0", color: "#5b6b8c", fontSize: "0.9rem" }}>
                      {["READY", "BELOW_MINIMUM", "MISSING_BANK", "MERCHANT_STATUS", "NONE"].includes(nextPayout.reason)
                        ? tm(`mrc.bugB.payoutReason.${nextPayout.reason}`)
                        : tm("mrc.bugB.payoutReason.unknown")}
                    </p>
                  )}
                  {payout.bank_complete === false && (
                    <>
                      <p className="mrc-msg mrc-msg-err" style={{ margin: "0.75rem 0" }}>
                        {tm("mrc.payout.bankIncomplete")}
                      </p>
                      <Link
                        className="btn"
                        href={`/merchant/profil?m=${encodeURIComponent(m.id)}`}
                      >
                        {tm("mrc.payout.completeBank")}
                      </Link>
                    </>
                  )}
                </div>

                <h2 style={{ fontSize: "1.15rem", fontWeight: 800, margin: "0.5rem 0 0.75rem" }}>
                  {tm("mrc.payout.historyTitle")}
                </h2>
                {payoutHistory.length === 0 ? (
                  <div className="card" style={{ margin: "0 0 1rem" }}>
                    <p style={{ margin: 0, color: "#5b6b8c" }}>{tm("mrc.payout.historyEmpty")}</p>
                  </div>
                ) : (
                  payoutHistory.map(payoutCard)
                )}
                {payout.payouts_pagination?.has_more && (
                  <div className="mrc-load-more">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={loadingMorePayouts}
                      onClick={loadMorePayouts}
                    >
                      {loadingMorePayouts ? tm("mrc.bugA.loadingMore") : tm("mrc.bugA.loadMore")}
                    </button>
                    <small>
                      {tm("mrc.bugA.showingOf", {
                        shown: payoutHistory.length,
                        total: payout.payouts_pagination.total,
                      })}
                    </small>
                  </div>
                )}

                <h2 style={{ fontSize: "1.15rem", fontWeight: 800, margin: "1rem 0 0.75rem" }}>
                  {tm("mrc.payout.statementTitle")}
                </h2>
                <div style={{ display: "flex", gap: "0.5rem", alignItems: "flex-end", flexWrap: "wrap", margin: "0 0 1rem" }}>
                  <label style={{ display: "flex", flexDirection: "column", gap: "0.3rem", fontWeight: 600, color: "#5b6b8c", fontSize: "0.9rem" }}>
                    {tm("mrc.payout.statementDate")}
                    <input
                      type="date"
                      value={stmtDate}
                      onChange={(e) => setStmtDate(e.target.value)}
                      style={{
                        padding: "0.6rem 0.75rem", border: "1px solid #cbd5e1",
                        borderRadius: 10, font: "inherit", color: "inherit",
                        background: "#fff", minHeight: 44,
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn"
                    disabled={!stmtDate || stmtLoading}
                    style={{ minHeight: 44 }}
                    onClick={showStatement}
                  >
                    {stmtLoading ? tm("mrc.payout.statementShowing") : tm("mrc.payout.statementShow")}
                  </button>
                </div>
                {statement && (
                  <>
                    {(statement.period_start_date || statement.period_end_date) && (
                      <p style={{ margin: "0 0 0.75rem", color: "#5b6b8c", fontWeight: 600 }}>
                        {tm("mrc.payout.period", {
                          start: formatDateOnly(statement.period_start_date, lang),
                          end: formatDateOnly(statement.period_end_date, lang),
                        })}
                      </p>
                    )}
                    {stmtOrders.length === 0 ? (
                      <div className="card" style={{ margin: "0 0 1rem" }}>
                        <p style={{ margin: 0, color: "#5b6b8c" }}>{tm("mrc.payout.statementEmpty")}</p>
                      </div>
                    ) : (
                      stmtOrders.map(statementOrderCard)
                    )}
                    <div className="card" style={{ margin: "0 0 1rem" }}>
                      {row(tm("mrc.payout.totalOrders"), String(stmtTotals.orders ?? stmtOrders.length))}
                      {Number(stmtTotals.discount_amount) > 0 &&
                        row(
                          tm("mrc.payout.totalBeforeDiscount"),
                          formatRupiah(stmtTotals.food_total_before_discount),
                        )}
                      {Number(stmtTotals.discount_amount) > 0 &&
                        row(
                          tm("mrc.payout.totalDiscount"),
                          `−${formatRupiah(stmtTotals.discount_amount)}`,
                        )}
                      {row(tm("mrc.payout.totalFood"), formatRupiah(stmtTotals.food_total))}
                      {row(tm("mrc.payout.totalCommission"), `−${formatRupiah(stmtTotals.commission_amount)}`)}
                      {row(tm("mrc.payout.totalNet"), formatRupiah(stmtTotals.net_total), true)}
                      {row(tm("mrc.payout.totalCredited"), formatRupiah(stmtTotals.credited_net))}
                      {row(tm("mrc.payout.totalCash"), formatRupiah(stmtTotals.cash_net))}
                      {row(tm("mrc.payout.totalPayout"), formatRupiah(stmtTotals.payout_amount), true)}
                      {row(tm("mrc.payout.totalHeld"), formatRupiah(stmtTotals.held_amount))}
                      {statement.payout && (
                        <p style={{ margin: "0.6rem 0 0", fontWeight: 700 }}>
                          {tm("mrc.payout.statementPayout", {
                            amount: formatRupiah(statement.payout.amount),
                            status: payoutStatusLabel(statement.payout.status),
                          })}
                          {maskedBank(statement.payout)
                            ? ` · ${maskedBank(statement.payout)}`
                            : ""}
                        </p>
                      )}
                    </div>
                  </>
                )}
              </>
            )}

            {data && (
              <>
                {loadError && (
                  <p className="mrc-msg mrc-msg-err" role="alert">
                    {tm("mrc.saldo.loadError", { error: loadError })}
                  </p>
                )}

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
                  <h2 style={{ fontSize: "1.15rem", fontWeight: 800, margin: "0.5rem 0 0.75rem" }}>
                    {tm("mrc.saldo.historyTitle")}
                  </h2>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={refreshing}
                    style={{ padding: "0.45rem 1rem" }}
                    onClick={manualRefresh}
                  >
                    {refreshing ? tm("mrc.order.refreshing") : tm("mrc.saldo.refresh")}
                  </button>
                </div>

                {data.entries.length === 0 ? (
                  <div className="card" style={{ margin: "0 0 1rem" }}>
                    <p style={{ margin: 0, color: "#5b6b8c" }}>{tm("mrc.saldo.empty")}</p>
                  </div>
                ) : (
                  data.entries.map(entryCard)
                )}
                {data.entries_pagination?.has_more && (
                  <div className="mrc-load-more">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={loadingMoreEntries}
                      onClick={loadMoreEntries}
                    >
                      {loadingMoreEntries ? tm("mrc.bugA.loadingMore") : tm("mrc.bugA.loadMore")}
                    </button>
                    <small>
                      {tm("mrc.bugA.showingOf", {
                        shown: data.entries.length,
                        total: data.entries_pagination.total,
                      })}
                    </small>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </MerchantGate>
    </>
  );
}
