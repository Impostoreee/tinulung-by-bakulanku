// Admin — verifikasi merchant T Merchant (keputusan Andrea:
// verifikasi manual oleh admin). Antrean pendaftaran warung: admin
// memeriksa data pemilik + rekening, lalu Setujui / Tolak /
// Tangguhkan. Tolak & tangguh wajib disertai alasan (dilihat
// merchant). Nomor rekening tampil PENUH di sini (khusus admin).
// Kamus lokal id/en di file ini (bukan app/lib/i18n/admin.js),
// mengikuti pola customer-payouts.
// API:
//   GET  /admin/merchants?status=PENDING|APPROVED|REJECTED|SUSPENDED|ALL
//   POST /admin/merchants/[id]/review { status, reason? }
"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";

const DICT = {
  id: {
    title: "Verifikasi Merchant",
    lead: "Antrean pendaftaran merchant T Merchant. Periksa data pemilik dan rekening, lalu setujui, tolak, atau tangguhkan. Alasan penolakan/penangguhan wajib diisi dan akan dilihat merchant.",
    apiDown: "API merchant belum bisa dimuat. Coba lagi nanti.",
    loading: "Memuat…",
    filterLabel: "Status",
    filterPending: "Menunggu",
    filterApproved: "Disetujui",
    filterRejected: "Ditolak",
    filterSuspended: "Ditangguhkan",
    filterAll: "Semua",
    empty: "Tidak ada merchant pada status ini.",
    owner: "Pemilik",
    branch: "Cabang dari outlet induk",
    address: "Alamat",
    warungPhone: "Telepon warung",
    bank: "Rekening",
    commission: "Komisi",
    registeredAt: "Daftar",
    reviewedAt: "Ditinjau",
    reason: "Alasan",
    openNow: "Sedang buka",
    closedNow: "Sedang tutup",
    reasonLabel: "Alasan tolak / tangguh",
    reasonPh: "Wajib diisi bila menolak atau menangguhkan",
    approve: "Setujui",
    reject: "Tolak",
    suspend: "Tangguhkan",
    saving: "Menyimpan…",
    reasonRequired: "Alasan wajib diisi untuk menolak atau menangguhkan.",
    approveConfirm: "Setujui merchant {name}? Warung langsung aktif dan bisa menerima pesanan.",
    approvedSuccess: "Merchant {name} disetujui dan aktif.",
    rejectedSuccess: "Merchant {name} ditolak.",
    suspendedSuccess: "Merchant {name} ditangguhkan dan outlet ditutup.",
    failed: "Gagal",
    unavailable: "API tidak tersedia",
    prev: "Sebelumnya",
    next: "Berikutnya",
    pageOf: "Halaman {page} dari {total}",
  },
  en: {
    title: "Merchant Verification",
    lead: "T Merchant registration queue. Check the owner and bank account details, then approve, reject, or suspend. A reason is required when rejecting or suspending and will be shown to the merchant.",
    apiDown: "Merchant API can't be loaded right now. Please try again later.",
    loading: "Loading…",
    filterLabel: "Status",
    filterPending: "Pending",
    filterApproved: "Approved",
    filterRejected: "Rejected",
    filterSuspended: "Suspended",
    filterAll: "All",
    empty: "No merchants with this status.",
    owner: "Owner",
    branch: "Branch of a parent outlet",
    address: "Address",
    warungPhone: "Outlet phone",
    bank: "Bank account",
    commission: "Commission",
    registeredAt: "Registered",
    reviewedAt: "Reviewed",
    reason: "Reason",
    openNow: "Open now",
    closedNow: "Closed now",
    reasonLabel: "Rejection / suspension reason",
    reasonPh: "Required when rejecting or suspending",
    approve: "Approve",
    reject: "Reject",
    suspend: "Suspend",
    saving: "Saving…",
    reasonRequired: "A reason is required to reject or suspend.",
    approveConfirm: "Approve merchant {name}? The outlet becomes active and can receive orders right away.",
    approvedSuccess: "Merchant {name} approved and active.",
    rejectedSuccess: "Merchant {name} rejected.",
    suspendedSuccess: "Merchant {name} suspended and the outlet is closed.",
    failed: "Failed",
    unavailable: "API unavailable",
    prev: "Previous",
    next: "Next",
    pageOf: "Page {page} of {total}",
  },
};

export default function AdminMerchants() {
  return (
    <AdminShell>
      {(pin) => <MerchantsBody pin={pin} />}
    </AdminShell>
  );
}

// Nama field serialize merchant (backend tinulung-merchant.js) —
// beberapa dibaca defensif dengan alias supaya halaman tetap jalan
// bila nama field final sedikit berbeda.
const merchantName = (m) => m.nama || m.name || m.id;
const merchantPhoto = (m) => m.foto_url || m.photo_url || null;
const merchantAddress = (m) => m.alamat || m.address || null;
const merchantPhone = (m) => m.telepon || m.phone || m.warung_phone || m.outlet_phone || null;
const bankName = (m) => m.bank_name || m.bank || null;
const accountHolder = (m) => m.account_holder || m.account_name || m.rekening_nama || null;
const commissionPct = (m) => m.commission_percent ?? m.commission_pct ?? m.komisi_percent ?? null;

function MerchantsBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => (DICT[lang] && DICT[lang][key]) || DICT.id[key] || key;
  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [page, setPage] = useState(1);
  const [merchants, setMerchants] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [reason, setReason] = useState({});

  const statusLabel = (code) =>
    code === "APPROVED"
      ? t("filterApproved")
      : code === "REJECTED"
        ? t("filterRejected")
        : code === "SUSPENDED"
          ? t("filterSuspended")
          : t("filterPending");
  const statusClass = (code) =>
    code === "APPROVED"
      ? "doc-approved"
      : code === "REJECTED" || code === "SUSPENDED"
        ? "doc-rejected"
        : "doc-pending";

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch(
      `/admin/merchants?status=${encodeURIComponent(statusFilter)}&page=${page}`,
      { pin },
    );
    setLoading(false);
    if (r.ok) {
      setMerchants(Array.isArray(r.data?.merchants) ? r.data.merchants : []);
      setPagination(r.data?.pagination || null);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin, statusFilter, page]);

  useEffect(() => {
    load();
  }, [load]);

  async function review(m, status) {
    const name = merchantName(m);
    const text = (reason[m.id] || "").trim();
    if (status !== "APPROVED" && !text) {
      setMsg(t("reasonRequired"));
      return;
    }
    if (status === "APPROVED" && !confirm(t("approveConfirm").replace("{name}", name))) return;
    setBusy(`${m.id}-${status}`);
    setMsg("");
    const r = await apiFetch(`/admin/merchants/${m.id}/review`, {
      method: "POST",
      pin,
      body: { status, reason: status === "APPROVED" ? undefined : text },
    });
    setBusy("");
    if (r.ok) {
      setMsg(
        (status === "APPROVED"
          ? t("approvedSuccess")
          : status === "REJECTED"
            ? t("rejectedSuccess")
            : t("suspendedSuccess")
        ).replace("{name}", name),
      );
      setReason((prev) => ({ ...prev, [m.id]: "" }));
      await load();
    } else {
      setMsg(`${t("failed")}: ${r.error === "unavailable" ? t("unavailable") : r.error}`);
    }
  }

  const totalPages = pagination?.total_pages || 1;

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
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="PENDING">{t("filterPending")}</option>
          <option value="APPROVED">{t("filterApproved")}</option>
          <option value="REJECTED">{t("filterRejected")}</option>
          <option value="SUSPENDED">{t("filterSuspended")}</option>
          <option value="ALL">{t("filterAll")}</option>
        </select>
      </div>
      {loading ? (
        <p className="lead">{t("loading")}</p>
      ) : merchants.length === 0 ? (
        <p className="lead">{t("empty")}</p>
      ) : (
        merchants.map((m) => {
          const photo = merchantPhoto(m);
          const pct = commissionPct(m);
          // Aksi sesuai status: menunggu -> setujui/tolak; disetujui
          // -> tangguhkan; ditolak/ditangguhkan -> setujui lagi
          // (mengaktifkan kembali setelah data diperbaiki).
          const canApprove = m.status !== "APPROVED";
          const canReject = m.status === "PENDING";
          const canSuspend = m.status === "APPROVED";
          return (
            <div className="card" key={m.id} style={{ marginBottom: "1rem" }}>
              <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
                {photo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={photo}
                    alt={merchantName(m)}
                    style={{ width: 96, height: 96, objectFit: "cover", borderRadius: 12, flexShrink: 0 }}
                  />
                )}
                <div style={{ flex: 1, minWidth: 240 }}>
                  <strong>{merchantName(m)}</strong>{" "}
                  <span className={`doc-badge ${statusClass(m.status)}`}>{statusLabel(m.status)}</span>
                  {m.parent_merchant_id && (
                    <span className="doc-badge"> {t("branch")}</span>
                  )}
                  {m.status === "APPROVED" && (
                    <span className="sheet-hint"> · {m.is_open ? t("openNow") : t("closedNow")}</span>
                  )}
                  <div className="sheet-hint">
                    {t("owner")}: {m.owner_name || "—"}
                    {[m.owner_phone, m.owner_email].filter(Boolean).length
                      ? ` · ${[m.owner_phone, m.owner_email].filter(Boolean).join(" · ")}`
                      : ""}
                  </div>
                  {merchantAddress(m) && (
                    <div className="sheet-hint">
                      {t("address")}: {merchantAddress(m)}
                    </div>
                  )}
                  {merchantPhone(m) && (
                    <div className="sheet-hint">
                      {t("warungPhone")}: {merchantPhone(m)}
                    </div>
                  )}
                  {(bankName(m) || m.account_number || accountHolder(m)) && (
                    <div className="sheet-hint">
                      {t("bank")}: {[bankName(m), m.account_number, accountHolder(m)].filter(Boolean).join(" · ")}
                    </div>
                  )}
                  <div className="sheet-hint">
                    {t("commission")}: {pct != null ? `${Number(pct)}%` : "—"} · {t("registeredAt")}:{" "}
                    {formatDateTime(m.created_at, lang)}
                    {m.reviewed_at ? ` · ${t("reviewedAt")}: ${formatDateTime(m.reviewed_at, lang)}` : ""}
                  </div>
                  {m.rejection_reason && (
                    <div className="sheet-hint">
                      {t("reason")}: {m.rejection_reason}
                    </div>
                  )}
                </div>
              </div>
              {(canReject || canSuspend) && (
                <div className="field" style={{ marginTop: "0.75rem" }}>
                  <label>{t("reasonLabel")}</label>
                  <input
                    type="text"
                    maxLength={500}
                    value={reason[m.id] || ""}
                    onChange={(e) => setReason((prev) => ({ ...prev, [m.id]: e.target.value }))}
                    placeholder={t("reasonPh")}
                  />
                </div>
              )}
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.75rem" }}>
                {canApprove && (
                  <button
                    type="button"
                    className="btn"
                    style={{ minHeight: 44 }}
                    disabled={busy === `${m.id}-APPROVED`}
                    onClick={() => review(m, "APPROVED")}
                  >
                    {busy === `${m.id}-APPROVED` ? t("saving") : t("approve")}
                  </button>
                )}
                {canReject && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ minHeight: 44 }}
                    disabled={busy === `${m.id}-REJECTED`}
                    onClick={() => review(m, "REJECTED")}
                  >
                    {busy === `${m.id}-REJECTED` ? t("saving") : t("reject")}
                  </button>
                )}
                {canSuspend && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ minHeight: 44 }}
                    disabled={busy === `${m.id}-SUSPENDED`}
                    onClick={() => review(m, "SUSPENDED")}
                  >
                    {busy === `${m.id}-SUSPENDED` ? t("saving") : t("suspend")}
                  </button>
                )}
              </div>
            </div>
          );
        })
      )}
      {!loading && totalPages > 1 && (
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            {t("prev")}
          </button>
          <span className="sheet-hint">
            {t("pageOf").replace("{page}", String(page)).replace("{total}", String(totalPages))}
          </span>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            {t("next")}
          </button>
        </div>
      )}
    </div>
  );
}
