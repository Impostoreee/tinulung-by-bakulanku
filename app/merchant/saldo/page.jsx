"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import {
  useTm, useMerchant, MerchantNav, MerchantGate, formatRupiah, isSuspended,
} from "../merchant-shared";

// Saldo merchant (Batch D T Merchant, 11 Des 2026): kartu saldo saat
// ini + masuk hari ini + riwayat mutasi dari GET
// /merchants/me/balance?merchant_id=<warung aktif>. Baris riwayat:
// SALDO_CREDIT = bersih order Saldo/QRIS masuk saldo; order Tunai
// selesai tampil sebagai info "Dibayar tunai oleh driver" (amount 0,
// tidak masuk saldo). Komisi tampil di sini karena ini portal
// merchant. Pencairan H+1 menyusul (Batch E) — TANPA tombol tarik.
function paymentLabel(tm, method) {
  const v = String(method || "").trim().toLowerCase();
  if (v === "tunai" || v === "cash") return tm("mrc.order.payCash");
  if (v === "qris") return tm("mrc.order.payQris");
  if (v.startsWith("saldo")) return tm("mrc.order.payBalance");
  return method || "—";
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

  const load = useCallback(async () => {
    if (!merchantId) return;
    const r = await apiFetch(
      `/merchants/me/balance?merchant_id=${encodeURIComponent(merchantId)}`,
    );
    if (r.status === 401) {
      router.replace("/merchant/masuk");
      return;
    }
    if (!r.ok) {
      setLoadError(r.error || `HTTP ${r.status}`);
      return;
    }
    setData({
      balance: Number(r.data?.balance) || 0,
      today_in: Number(r.data?.today_in) || 0,
      entries: Array.isArray(r.data?.entries) ? r.data.entries : [],
    });
    setLoadError("");
  }, [merchantId, router]);

  useEffect(() => { load(); }, [load]);

  async function manualRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const row = (label, value, strong = false) =>
    value != null && value !== "" ? (
      <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", padding: "0.35rem 0", borderBottom: "1px solid #eef2f9" }}>
        <span style={{ color: "#5b6b8c", fontSize: "0.9rem" }}>{label}</span>
        <span style={{ fontWeight: strong ? 800 : 600, textAlign: "right" }}>{value}</span>
      </div>
    ) : null;

  function entryCard(entry) {
    const isCash = entry.kind === "CASH_PAID_BY_DRIVER";
    const isDebit = entry.kind === "SALDO_DEBIT" || Number(entry.amount) < 0;
    const kindLabel = isCash
      ? tm("mrc.saldo.kindCash")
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
        <p style={{ margin: "0.45rem 0 0", color: "#5b6b8c", fontSize: "0.9rem", fontWeight: 600 }}>
          {tm("mrc.order.payment", { method: paymentLabel(tm, entry.payment_method) })}
        </p>
      </div>
    );
  }

  return (
    <>
      <h1>{tm("mrc.saldo.title")}</h1>
      <p className="lead">{tm("mrc.saldo.lead")}</p>
      <MerchantGate tm={tm} state={state}>
        {m && (
          <div style={{ maxWidth: 560 }}>
            <MerchantNav tm={tm} merchantId={m.id} active="saldo" />
            {isSuspended(m) && (
              <p className="mrc-msg mrc-msg-err">{tm("mrc.common.suspendedNote")}</p>
            )}

            {!data && !loadError && <p>{tm("mrc.common.loading")}</p>}
            {!data && loadError && (
              <div className="card" style={{ marginTop: "1rem" }}>
                <p style={{ marginTop: 0 }}>{tm("mrc.saldo.loadError", { error: loadError })}</p>
                <button type="button" className="btn" onClick={manualRefresh}>
                  {tm("mrc.dash.retry")}
                </button>
              </div>
            )}

            {data && (
              <>
                <div
                  className="card"
                  style={{
                    margin: "0 0 1rem", color: "#fff", border: 0,
                    background: "linear-gradient(135deg,#274BA7,#1B9BFF)",
                  }}
                >
                  <p style={{ margin: 0, opacity: 0.92, fontWeight: 600 }}>
                    {tm("mrc.saldo.current")}{m.nama ? ` · ${m.nama}` : ""}
                  </p>
                  <p style={{ margin: "0.25rem 0 0", fontWeight: 800, fontSize: "1.9rem" }}>
                    {formatRupiah(data.balance)}
                  </p>
                  <p style={{ margin: "0.35rem 0 0", fontWeight: 700 }}>
                    {tm("mrc.saldo.todayIn")}: {formatRupiah(data.today_in)}
                  </p>
                </div>

                <p style={{ margin: "0 0 1rem", color: "#5b6b8c" }}>
                  {tm("mrc.saldo.payoutNote")}
                </p>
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
              </>
            )}
          </div>
        )}
      </MerchantGate>
    </>
  );
}
