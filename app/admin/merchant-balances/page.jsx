"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime, maskPhone } from "../../lib/tinulung-api";
import { tAdmin } from "../../lib/i18n/admin";

// Admin — saldo merchant (Batch D T Merchant, 11 Des 2026).
// Daftar saldo bersih tiap merchant dari ledger MERCHANT_PAYABLE
// (kredit bersih order makanan dibayar Saldo yang selesai, setelah
// komisi merchant), total komisi yang terkredit ke platform dari
// merchant itu, dan jumlah order selesai. Semua merchant tampil,
// termasuk saldo Rp0. Tiap kartu bisa membuka riwayat mutasi ledger
// merchant itu (lazy load) lengkap dengan rincian order terkait
// (total makanan, komisi, bersih, cara bayar) bila ada.
// Murni pemantauan: top-up/koreksi/penarikan merchant BELUM ada.
// API:
//   GET /admin/merchant-balances — daftar merchant + saldo + ringkasan.
//   GET /admin/merchant-balances/[id]/entries — mutasi ledger merchant.
export default function AdminMerchantBalances() {
  return (
    <AdminShell>
      {(pin) => <BalancesBody pin={pin} />}
    </AdminShell>
  );
}

function rupiah(n) {
  return `Rp${(Number(n) || 0).toLocaleString("id-ID")}`;
}

function BalancesBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const [merchants, setMerchants] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [search, setSearch] = useState("");
  const [entriesOpen, setEntriesOpen] = useState({});
  const [entriesByMerchant, setEntriesByMerchant] = useState({});
  const [entriesLoading, setEntriesLoading] = useState({});

  const entryTypeLabel = (code) => {
    const label = t(`adm.mbal.entryType.${String(code || "").toLowerCase()}`);
    return label.startsWith("adm.") ? code : label;
  };

  // Mutasi satu merchant — baru dimuat saat dibuka (bukan sekaligus),
  // supaya daftar tetap ringan.
  const loadEntriesFor = useCallback(
    async (merchantId) => {
      if (entriesByMerchant[merchantId] || entriesLoading[merchantId]) return;
      setEntriesLoading((m) => ({ ...m, [merchantId]: true }));
      const r = await apiFetch(`/admin/merchant-balances/${merchantId}/entries`, {
        pin,
      });
      setEntriesLoading((m) => ({ ...m, [merchantId]: false }));
      if (r.ok) {
        setEntriesByMerchant((m) => ({
          ...m,
          [merchantId]: Array.isArray(r.data?.entries) ? r.data.entries : [],
        }));
      }
    },
    [pin, entriesByMerchant, entriesLoading],
  );

  function toggleEntries(merchantId) {
    const next = !entriesOpen[merchantId];
    setEntriesOpen((m) => ({ ...m, [merchantId]: next }));
    if (next) loadEntriesFor(merchantId);
  }

  // Cari merchant berdasarkan nama, ID, atau HP.
  const visibleMerchants = merchants.filter((m) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const hay = [m.name, m.id, m.phone, m.address]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });

  // Kode status verifikasi merchant sama dengan driver
  // (PENDING/APPROVED/REJECTED/SUSPENDED) — labelnya dipakai ulang.
  const statusLabel = (code) => {
    const label = t(`adm.drv.filter.${String(code || "").toLowerCase()}`);
    return label.startsWith("adm.") ? code : label;
  };
  const statusClass = (code) =>
    code === "APPROVED"
      ? "doc-approved"
      : code === "REJECTED"
        ? "doc-rejected"
        : code === "SUSPENDED"
          ? "doc-expired"
          : "doc-pending";

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch("/admin/merchant-balances", { pin });
    setLoading(false);
    if (r.ok) {
      setMerchants(Array.isArray(r.data?.merchants) ? r.data.merchants : []);
      setSummary(r.data?.summary || null);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div>
      <div className="adm-page-head">
        <h1>{t("adm.mbal.title")}</h1>
      </div>
      <p className="lead">{t("adm.mbal.lead")}</p>
      {apiDown && <p className="sheet-hint">{t("adm.mbal.apiDown")}</p>}
      {loading ? (
        <p className="lead">{t("adm.ov.loading")}</p>
      ) : (
        <>
          {summary && (
            <div className="adm-kpis">
              <div className="adm-kpi">
                <small>{t("adm.mbal.totalPayable")}</small>
                <strong>{rupiah(summary.total_payable)}</strong>
                <p>
                  {summary.merchants_with_balance} {t("adm.mbal.withBalance")}
                </p>
              </div>
              <div className="adm-kpi">
                <small>{t("adm.mbal.totalCommission")}</small>
                <strong>{rupiah(summary.total_commission)}</strong>
                <p>{t("adm.mbal.commissionNote")}</p>
              </div>
              <div className="adm-kpi">
                <small>{t("adm.mbal.merchants")}</small>
                <strong>{summary.merchants_total}</strong>
                <p>{t("adm.mbal.merchantsNote")}</p>
              </div>
            </div>
          )}
          {merchants.length === 0 ? (
            <p className="lead">{t("adm.mbal.empty")}</p>
          ) : (
            <>
              <div className="field" style={{ maxWidth: 360 }}>
                <label>{t("adm.mbal.searchLabel")}</label>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("adm.mbal.searchPh")}
                />
              </div>
              {visibleMerchants.length === 0 ? (
                <p className="lead">{t("adm.mbal.noMatch")}</p>
              ) : (
                visibleMerchants.map((m) => (
                  <div className="card" key={m.id} style={{ marginBottom: "1rem" }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: "0.5rem",
                        flexWrap: "wrap",
                      }}
                    >
                      <div>
                        <strong>{m.name || m.id}</strong>{" "}
                        <span className={`doc-badge ${statusClass(m.status)}`}>
                          {statusLabel(m.status)}
                        </span>
                        {m.is_active === false && (
                          <>
                            {" "}
                            <span className="doc-badge doc-expired">
                              {t("adm.mbal.inactive")}
                            </span>
                          </>
                        )}
                        <div className="sheet-hint">
                          {m.phone ? maskPhone(m.phone) : ""}
                          {m.address ? `${m.phone ? " · " : ""}${m.address}` : ""}
                        </div>
                        <div
                          className="sheet-hint"
                          style={{ wordBreak: "break-all" }}
                        >
                          {t("adm.mbal.idLabel")}: {m.id}
                        </div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <small>{t("adm.mbal.balance")}</small>
                        <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>
                          {rupiah(m.balance_payable)}
                        </div>
                      </div>
                    </div>
                    <div className="sheet-hint">
                      {t("adm.mbal.netEarned")}: {rupiah(m.total_net_earned)} ·{" "}
                      {t("adm.mbal.commission")}: {rupiah(m.total_commission)}
                      {m.commission_percent != null
                        ? ` (${t("adm.mbal.commissionRate")} ${m.commission_percent}%)`
                        : ""}{" "}
                      · {t("adm.mbal.completedOrders")}: {m.completed_orders} (
                      {m.settled_orders} {t("adm.mbal.settledOrders")}) ·{" "}
                      {t("adm.mbal.lastSettled")}:{" "}
                      {m.last_settled_at
                        ? formatDateTime(m.last_settled_at, lang)
                        : t("adm.mbal.never")}
                    </div>
                    <div style={{ marginTop: "0.75rem" }}>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => toggleEntries(m.id)}
                      >
                        {entriesOpen[m.id]
                          ? t("adm.mbal.hideEntries")
                          : t("adm.mbal.showEntries")}
                      </button>
                      {entriesOpen[m.id] &&
                        (entriesLoading[m.id] ? (
                          <p className="lead">{t("adm.ov.loading")}</p>
                        ) : (entriesByMerchant[m.id] || []).length === 0 ? (
                          <p className="lead">{t("adm.mbal.entriesEmpty")}</p>
                        ) : (
                          <div className="adm-table-wrap" style={{ marginTop: "0.5rem" }}>
                          <table className="table">
                            <thead>
                              <tr>
                                <th>{t("adm.mbal.entryDate")}</th>
                                <th>{t("adm.mbal.entryType")}</th>
                                <th>{t("adm.mbal.entryDesc")}</th>
                                <th>{t("adm.mbal.entryAmount")}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {entriesByMerchant[m.id].map((e) => (
                                <tr key={e.id}>
                                  <td>{formatDateTime(e.created_at, lang)}</td>
                                  <td>{entryTypeLabel(e.ref_type)}</td>
                                  <td>
                                    {e.description || "—"}
                                    {e.order && (
                                      <div className="sheet-hint">
                                        {t("adm.mbal.orderDetail")
                                          .replace(
                                            "{food}",
                                            e.order.food_total == null
                                              ? "—"
                                              : rupiah(e.order.food_total),
                                          )
                                          .replace(
                                            "{commission}",
                                            e.order.commission_amount == null
                                              ? "—"
                                              : rupiah(e.order.commission_amount),
                                          )
                                          .replace(
                                            "{net}",
                                            e.order.net_amount == null
                                              ? "—"
                                              : rupiah(e.order.net_amount),
                                          )
                                          .replace(
                                            "{method}",
                                            e.order.payment_method || "—",
                                          )}
                                      </div>
                                    )}
                                  </td>
                                  <td
                                    style={{
                                      color:
                                        (Number(e.amount) || 0) >= 0
                                          ? "#0a7d3b"
                                          : "#c0392b",
                                      fontWeight: 700,
                                    }}
                                  >
                                    {(Number(e.amount) || 0) >= 0 ? "+" : "−"}
                                    {rupiah(Math.abs(Number(e.amount) || 0))}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          </div>
                        ))}
                    </div>
                  </div>
                ))
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
