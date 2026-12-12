"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime, maskPhone } from "../../lib/tinulung-api";
import { tAdmin } from "../../lib/i18n/admin";

// Admin — saldo driver (Andrea 11 Des 2026).
// Daftar saldo hak tiap driver dari ledger DRIVER_PAYABLE (bagi hasil
// 95% per trip yang dibayar Saldo + tip Saldo 100% + top-up manual
// admin), plus top-up manual dan koreksi (pengurangan) oleh admin
// (Rp1.000–Rp10.000.000, hanya untuk driver APPROVED; top-up dicatat
// ref_type TOPUP, koreksi ref_type DEDUCTION — keduanya tidak
// menggelembungkan "penghasilan trip" driver). Tiap kartu bisa
// membuka riwayat mutasi ledger driver itu (lazy load).
// Penarikan saldo driver: lihat /admin/payouts.
// API:
//   GET  /admin/driver-balances — daftar driver + saldo + ringkasan.
//   POST /admin/driver-balances { driver_id, amount, note?, kind? }
//        kind "topup" (default) | "deduction" (note wajib).
//   GET  /admin/driver-balances/[id]/entries — mutasi ledger driver.
const QUICK_AMOUNTS = [10000, 25000, 50000, 100000];

export default function AdminDriverBalances() {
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
  const [drivers, setDrivers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [msg, setMsg] = useState("");
  const [topupFor, setTopupFor] = useState(null);
  const [adjustKind, setAdjustKind] = useState("topup"); // "topup" | "deduction"
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const adjustKeyRef = useRef(null);
  const [search, setSearch] = useState("");
  const [entriesOpen, setEntriesOpen] = useState({});
  const [entriesByDriver, setEntriesByDriver] = useState({});
  const [entriesLoading, setEntriesLoading] = useState({});

  const entryTypeLabel = (code) => {
    const label = t(`adm.bal.entryType.${String(code || "").toLowerCase()}`);
    return label.startsWith("adm.") ? code : label;
  };

  // Mutasi satu driver — baru dimuat saat dibuka (bukan sekaligus),
  // supaya daftar tetap ringan.
  const loadEntriesFor = useCallback(
    async (driverId) => {
      if (entriesByDriver[driverId] || entriesLoading[driverId]) return;
      setEntriesLoading((m) => ({ ...m, [driverId]: true }));
      const r = await apiFetch(`/admin/driver-balances/${driverId}/entries`, {
        pin,
      });
      setEntriesLoading((m) => ({ ...m, [driverId]: false }));
      if (r.ok) {
      adjustKeyRef.current = null;
        setEntriesByDriver((m) => ({
          ...m,
          [driverId]: Array.isArray(r.data?.entries) ? r.data.entries : [],
        }));
      }
    },
    [pin, entriesByDriver, entriesLoading],
  );

  function toggleEntries(driverId) {
    const next = !entriesOpen[driverId];
    setEntriesOpen((m) => ({ ...m, [driverId]: next }));
    if (next) loadEntriesFor(driverId);
  }

  // Cari driver berdasarkan nama, ID, HP, atau kendaraan/plat.
  const visibleDrivers = drivers.filter((d) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const hay = [d.name, d.driver_code, d.id, d.phone, d.vehicle_brand, d.vehicle_plate, d.vehicle_type]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });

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
    const r = await apiFetch("/admin/driver-balances", { pin });
    setLoading(false);
    if (r.ok) {
      setDrivers(Array.isArray(r.data?.drivers) ? r.data.drivers : []);
      setSummary(r.data?.summary || null);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin]);

  useEffect(() => {
    load();
  }, [load]);

  function openTopup(d, kind = "topup") {
    setTopupFor(d);
    setAdjustKind(kind);
    setAmount("");
    setNote("");
    setMsg("");
  }

  async function submitTopup() {
    if (!topupFor) return;
    const value = Number(String(amount).replace(/[^0-9]/g, ""));
    if (!Number.isInteger(value) || value < 1000 || value > 10000000) {
      setMsg(t("adm.bal.amountInvalid"));
      return;
    }
    const isDeduction = adjustKind === "deduction";
    if (isDeduction && note.trim().length < 3) {
      setMsg(t("adm.bal.deductReasonRequired"));
      return;
    }
    if (
      !confirm(
        (isDeduction ? t("adm.bal.deductConfirm") : t("adm.bal.confirm"))
          .replace("{amount}", value.toLocaleString("id-ID"))
          .replace("{name}", topupFor.name || topupFor.id),
      )
    )
      return;
    setBusy(true);
    setMsg("");
    if (!adjustKeyRef.current) adjustKeyRef.current = crypto.randomUUID();
    const r = await apiFetch("/admin/driver-balances", {
      method: "POST",
      pin,
      body: {
        driver_id: topupFor.id,
        amount: value,
        note: note.trim() || undefined,
        kind: isDeduction ? "deduction" : "topup",
        idempotency_key: adjustKeyRef.current,
      },
    });
    setBusy(false);
    if (r.ok) {
      setMsg(
        (isDeduction ? t("adm.bal.deductSuccess") : t("adm.bal.success"))
          .replace("{amount}", value.toLocaleString("id-ID"))
          .replace("{name}", r.data?.driver_name || topupFor.name || topupFor.id)
          .replace("{balance}", (Number(r.data?.balance) || 0).toLocaleString("id-ID")),
      );
      setTopupFor(null);
      setAmount("");
      setNote("");
      await load();
    } else {
      setMsg(
        `${t("adm.common.failed")}: ${r.error === "unavailable" ? t("adm.common.unavailable") : r.error}`,
      );
    }
  }

  return (
    <div>
      <div className="adm-page-head">
        <h1>{t("adm.bal.title")}</h1>
      </div>
      <p className="lead">{t("adm.bal.lead")}</p>
      <p className="lead">{t("adm.bal.rules")}</p>
      {apiDown && <p className="sheet-hint">{t("adm.bal.apiDown")}</p>}
      {msg && <p className="sheet-hint">{msg}</p>}
      {loading ? (
        <p className="lead">{t("adm.ov.loading")}</p>
      ) : (
        <>
          {summary && (
            <div className="adm-kpis">
              <div className="adm-kpi">
                <small>{t("adm.bal.totalPayable")}</small>
                <strong>{rupiah(summary.total_payable)}</strong>
                <p>
                  {summary.drivers_with_balance} {t("adm.bal.withBalance")}
                </p>
              </div>
              <div className="adm-kpi">
                <small>{t("adm.bal.totalEarned")}</small>
                <strong>{rupiah(summary.total_earned)}</strong>
                <p>{t("adm.bal.earnedNote")}</p>
              </div>
              <div className="adm-kpi">
                <small>{t("adm.bal.drivers")}</small>
                <strong>{summary.drivers_total}</strong>
                <p>{t("adm.bal.driversNote")}</p>
              </div>
            </div>
          )}
          {drivers.length === 0 ? (
            <p className="lead">{t("adm.bal.empty")}</p>
          ) : (
            <>
              <div className="field" style={{ maxWidth: 360 }}>
                <label>{t("adm.bal.searchLabel")}</label>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("adm.bal.searchPh")}
                />
              </div>
              {visibleDrivers.length === 0 ? (
                <p className="lead">{t("adm.bal.noMatch")}</p>
              ) : (
                visibleDrivers.map((d) => {
              const vehicle = [d.vehicle_brand, d.vehicle_plate]
                .filter(Boolean)
                .join(" · ");
              const isOpen = topupFor?.id === d.id;
              return (
                <div className="card" key={d.id} style={{ marginBottom: "1rem" }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <strong>{d.name || d.driver_code || t("adm.common.noName")}</strong>{" "}
                      <span className={`doc-badge ${statusClass(d.status)}`}>
                        {statusLabel(d.status)}
                      </span>
                      <div className="sheet-hint">
                        {maskPhone(d.phone)}
                        {vehicle ? ` · ${vehicle}` : ""}
                      </div>
                      <div className="sheet-hint">
                        {t("adm.bal.idLabel")}: {d.driver_code || "—"}
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <small>{t("adm.bal.balance")}</small>
                      <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>
                        {rupiah(d.balance_payable)}
                      </div>
                    </div>
                  </div>
                  <div className="sheet-hint">
                    {t("adm.bal.earned")}: {rupiah(d.total_earned)} ·{" "}
                    {t("adm.bal.trips")}: {d.trips_paid} ·{" "}
                    {t("adm.bal.lastEarning")}:{" "}
                    {d.last_earning_at
                      ? formatDateTime(d.last_earning_at, lang)
                      : t("adm.bal.never")}
                  </div>
                  {d.status === "APPROVED" ? (
                    isOpen ? (
                      <div style={{ marginTop: "0.75rem" }}>
                        {adjustKind === "deduction" && (
                          <p style={{ color: "#b91c1c", fontWeight: 700 }}>
                            {t("adm.bal.deductWarning")}
                          </p>
                        )}
                        <div className="field">
                          <label>{t("adm.bal.amount")}</label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={1000}
                            max={10000000}
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            placeholder="10000"
                          />
                        </div>
                        <div
                          style={{
                            display: "flex",
                            gap: "0.5rem",
                            flexWrap: "wrap",
                            marginBottom: "0.75rem",
                          }}
                        >
                          {QUICK_AMOUNTS.map((q) => (
                            <button
                              key={q}
                              type="button"
                              className="btn btn-ghost"
                              onClick={() => setAmount(String(q))}
                            >
                              Rp{q.toLocaleString("id-ID")}
                            </button>
                          ))}
                        </div>
                        <div className="field">
                          <label>
                            {adjustKind === "deduction"
                              ? t("adm.bal.noteRequired")
                              : t("adm.bal.note")}
                          </label>
                          <input
                            type="text"
                            maxLength={200}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder={t("adm.bal.notePh")}
                          />
                        </div>
                        <div style={{ display: "flex", gap: "0.5rem" }}>
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={submitTopup}
                          >
                            {busy
                              ? t("adm.common.saving")
                              : adjustKind === "deduction"
                                ? t("adm.bal.deductSubmit")
                                : t("adm.bal.submit")}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            disabled={busy}
                            onClick={() => setTopupFor(null)}
                          >
                            {t("adm.bal.cancel")}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        style={{
                          marginTop: "0.75rem",
                          display: "flex",
                          gap: "0.5rem",
                          flexWrap: "wrap",
                        }}
                      >
                        <button
                          type="button"
                          className="btn"
                          onClick={() => openTopup(d, "topup")}
                        >
                          {t("adm.bal.topup")}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => openTopup(d, "deduction")}
                        >
                          {t("adm.bal.deduct")}
                        </button>
                      </div>
                    )
                  ) : (
                    <p className="sheet-hint">{t("adm.bal.topupOnlyApproved")}</p>
                  )}
                  <div style={{ marginTop: "0.75rem" }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => toggleEntries(d.id)}
                    >
                      {entriesOpen[d.id]
                        ? t("adm.bal.hideEntries")
                        : t("adm.bal.showEntries")}
                    </button>
                    {entriesOpen[d.id] &&
                      (entriesLoading[d.id] ? (
                        <p className="lead">{t("adm.ov.loading")}</p>
                      ) : (entriesByDriver[d.id] || []).length === 0 ? (
                        <p className="lead">{t("adm.bal.entriesEmpty")}</p>
                      ) : (
                        <div className="adm-table-wrap" style={{ marginTop: "0.5rem" }}>
                        <table className="table">
                          <thead>
                            <tr>
                              <th>{t("adm.bal.entryDate")}</th>
                              <th>{t("adm.bal.entryType")}</th>
                              <th>{t("adm.bal.entryDesc")}</th>
                              <th>{t("adm.bal.entryAmount")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {entriesByDriver[d.id].map((e) => (
                              <tr key={e.id}>
                                <td>{formatDateTime(e.created_at, lang)}</td>
                                <td>{entryTypeLabel(e.ref_type)}</td>
                                <td>{e.description || "—"}</td>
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
              );
            })
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
