// Admin — penarikan saldo pelanggan (Andrea 11 Des 2026, item 14).
// Daftar permintaan penarikan (pelanggan minta lewat tab Dompet).
// Transfer bank dilakukan admin SECARA MANUAL di luar aplikasi,
// lalu admin menandai dibayar di sini (saldo pelanggan terpotong
// saat itu juga). Tolak wajib disertai alasan singkat.
// Kamus lokal id/en di file ini (bukan app/lib/i18n/admin.js).
// API:
//   GET  /admin/customer-payouts?status=PENDING|PAID|REJECTED|ALL
//   POST /admin/customer-payouts/[id]/review { action: "PAID"|"REJECTED", note? }
"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";

const DICT = {
  id: {
    title: "Penarikan Pelanggan",
    lead: "Permintaan penarikan saldo pelanggan. Transfer bank dilakukan manual di luar aplikasi, lalu tandai dibayar di sini — saldo pelanggan terpotong saat itu juga. Minimal Rp25.000, tanpa biaya penarikan.",
    apiDown: "API penarikan pelanggan belum bisa dimuat. Coba lagi nanti.",
    loading: "Memuat…",
    filterLabel: "Status",
    filterPending: "Menunggu diproses",
    filterPaid: "Dibayar",
    filterRejected: "Ditolak",
    filterAll: "Semua",
    empty: "Tidak ada permintaan penarikan pada status ini.",
    bank: "Bank",
    requestedAt: "Diminta",
    processedAt: "Diproses",
    adminNote: "Catatan admin",
    amount: "Jumlah",
    noteLabel: "Catatan / alasan penolakan",
    notePh: "Wajib diisi bila menolak (min. 3 karakter)",
    markPaid: "Tandai Dibayar",
    reject: "Tolak",
    saving: "Menyimpan…",
    rejectRequired: "Alasan penolakan wajib diisi (min. 3 karakter).",
    paidConfirm:
      "Sudah transfer Rp{amount} ke rekening {name}? Saldo pelanggan akan terpotong Rp{amount} sekarang.",
    paidSuccess:
      "Penarikan Rp{amount} untuk {name} ditandai dibayar. Saldo pelanggan sekarang Rp{balance}.",
    rejectedSuccess: "Permintaan penarikan {name} ditolak. Saldo tidak berubah.",
    failed: "Gagal",
    unavailable: "API tidak tersedia",
  },
  en: {
    title: "Customer Payouts",
    lead: "Customer balance withdrawal requests. Bank transfers are done manually outside the app, then mark paid here — the customer's balance is deducted at that moment. Minimum Rp25,000, no withdrawal fee.",
    apiDown: "Customer payout API can't be loaded right now. Please try again later.",
    loading: "Loading…",
    filterLabel: "Status",
    filterPending: "Waiting to be processed",
    filterPaid: "Paid",
    filterRejected: "Rejected",
    filterAll: "All",
    empty: "No withdrawal requests with this status.",
    bank: "Bank",
    requestedAt: "Requested",
    processedAt: "Processed",
    adminNote: "Admin note",
    amount: "Amount",
    noteLabel: "Note / rejection reason",
    notePh: "Required when rejecting (min. 3 characters)",
    markPaid: "Mark Paid",
    reject: "Reject",
    saving: "Saving…",
    rejectRequired: "A rejection reason is required (min. 3 characters).",
    paidConfirm:
      "Have you transferred Rp{amount} to {name}'s account? The customer's balance will be deducted by Rp{amount} now.",
    paidSuccess:
      "Withdrawal of Rp{amount} for {name} marked paid. Customer balance is now Rp{balance}.",
    rejectedSuccess: "{name}'s withdrawal request was rejected. Balance unchanged.",
    failed: "Failed",
    unavailable: "API unavailable",
  },
};

export default function AdminCustomerPayouts() {
  return (
    <AdminShell>
      {(pin) => <CustomerPayoutsBody pin={pin} />}
    </AdminShell>
  );
}

function rupiah(n) {
  return `Rp${(Number(n) || 0).toLocaleString("id-ID")}`;
}

function CustomerPayoutsBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => (DICT[lang] && DICT[lang][key]) || DICT.id[key] || key;
  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [payouts, setPayouts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState({});

  const statusLabel = (code) =>
    code === "PAID"
      ? t("filterPaid")
      : code === "REJECTED"
        ? t("filterRejected")
        : t("filterPending");
  const statusClass = (code) =>
    code === "PAID"
      ? "doc-approved"
      : code === "REJECTED"
        ? "doc-rejected"
        : "doc-pending";

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch(
      `/admin/customer-payouts?status=${encodeURIComponent(statusFilter)}`,
      { pin },
    );
    setLoading(false);
    if (r.ok) {
      setPayouts(Array.isArray(r.data?.payouts) ? r.data.payouts : []);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  async function review(p, action) {
    const reason = (note[p.id] || "").trim();
    if (action === "REJECTED" && reason.length < 3) {
      setMsg(t("rejectRequired"));
      return;
    }
    if (
      action === "PAID" &&
      !confirm(
        t("paidConfirm")
          .replaceAll("{amount}", (Number(p.amount) || 0).toLocaleString("id-ID"))
          .replace("{name}", p.customer_name || p.customer_id),
      )
    )
      return;
    setBusy(`${p.id}-${action}`);
    setMsg("");
    const r = await apiFetch(`/admin/customer-payouts/${p.id}/review`, {
      method: "POST",
      pin,
      body: { action, note: reason || undefined },
    });
    setBusy("");
    if (r.ok) {
      setMsg(
        action === "PAID"
          ? t("paidSuccess")
              .replace("{amount}", (Number(p.amount) || 0).toLocaleString("id-ID"))
              .replace("{name}", p.customer_name || p.customer_id)
              .replace("{balance}", (Number(r.data?.balance) || 0).toLocaleString("id-ID"))
          : t("rejectedSuccess").replace(
              "{name}",
              p.customer_name || p.customer_id,
            ),
      );
      setNote((m) => ({ ...m, [p.id]: "" }));
      await load();
    } else {
      setMsg(
        `${t("failed")}: ${r.error === "unavailable" ? t("unavailable") : r.error}`,
      );
    }
  }

  return (
    <div>
      <div className="adm-page-head">
        <h1>{t("title")}</h1>
      </div>
      <p className="lead">{t("lead")}</p>
      {apiDown && <p className="sheet-hint">{t("apiDown")}</p>}
      {msg && <p className="sheet-hint">{msg}</p>}
      <div className="field" style={{ maxWidth: 320 }}>
        <label>{t("filterLabel")}</label>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="PENDING">{t("filterPending")}</option>
          <option value="PAID">{t("filterPaid")}</option>
          <option value="REJECTED">{t("filterRejected")}</option>
          <option value="ALL">{t("filterAll")}</option>
        </select>
      </div>
      {loading ? (
        <p className="lead">{t("loading")}</p>
      ) : payouts.length === 0 ? (
        <p className="lead">{t("empty")}</p>
      ) : (
        payouts.map((p) => (
          <div className="card" key={p.id} style={{ marginBottom: "1rem" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "0.5rem",
                flexWrap: "wrap",
              }}
            >
              <div>
                <strong>{p.customer_name || p.customer_id}</strong>{" "}
                <span className={`doc-badge ${statusClass(p.status)}`}>
                  {statusLabel(p.status)}
                </span>
                <div className="sheet-hint">
                  {[p.customer_phone, p.customer_email].filter(Boolean).join(" · ")}
                </div>
                <div className="sheet-hint">
                  {t("bank")}: {p.bank_name} · {p.account_number} ·{" "}
                  {p.account_holder}
                </div>
                <div className="sheet-hint">
                  {t("requestedAt")}: {formatDateTime(p.created_at, lang)}
                  {p.processed_at
                    ? ` · ${t("processedAt")}: ${formatDateTime(p.processed_at, lang)}`
                    : ""}
                </div>
                {p.admin_note && (
                  <div className="sheet-hint">
                    {t("adminNote")}: {p.admin_note}
                  </div>
                )}
              </div>
              <div style={{ textAlign: "right" }}>
                <small>{t("amount")}</small>
                <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>
                  {rupiah(p.amount)}
                </div>
              </div>
            </div>
            {p.status === "PENDING" && (
              <div style={{ marginTop: "0.75rem" }}>
                <div className="field">
                  <label>{t("noteLabel")}</label>
                  <input
                    type="text"
                    maxLength={500}
                    value={note[p.id] || ""}
                    onChange={(e) =>
                      setNote((m) => ({ ...m, [p.id]: e.target.value }))
                    }
                    placeholder={t("notePh")}
                  />
                </div>
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ minHeight: 44 }}
                    disabled={busy === `${p.id}-PAID`}
                    onClick={() => review(p, "PAID")}
                  >
                    {busy === `${p.id}-PAID` ? t("saving") : t("markPaid")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ minHeight: 44 }}
                    disabled={busy === `${p.id}-REJECTED`}
                    onClick={() => review(p, "REJECTED")}
                  >
                    {busy === `${p.id}-REJECTED` ? t("saving") : t("reject")}
                  </button>
                </div>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}
