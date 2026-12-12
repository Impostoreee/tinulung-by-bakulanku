"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import {
  useTm, useMerchant, patchMerchant, MerchantNav, Switch, Msg, isSuspended,
  MerchantPushSettings, formatRupiah, OutletPicker, accessRole, roleAtLeast,
  usePendingOrderBadge, useLoadSeq, useSyncGuard, MerchantConfirm,
} from "../merchant-shared";
import { MrcIcon } from "../icons";
import {
  jakartaTomorrow8am, merchantSwitchAction,
} from "../../lib/tinulung-merchant-ui-logic";

// Dashboard merchant (Batch A status verifikasi + Batch B kelola
// warung, 11 Des 2026): kartu verifikasi PENDING/APPROVED/REJECTED/
// SUSPENDED + alasan, status efektif besar (status_efektif dari
// server: buka + alasan BUKA/SAKLAR_TUTUP/TUTUP_SEMENTARA/
// DI_LUAR_JAM/LIBUR, fallback lain ditampilkan apa adanya), saklar
// Buka/Tutup (is_open), tutup sementara (1 jam/3 jam/sampai besok
// 08.00 + alasan opsional, bisa dibatalkan), checklist syarat
// aktivasi dengan tautan, navigasi Menu/Profil/Jam, ringkasan data
// warung, tombol Keluar. PENDING/REJECTED tetap bisa menyiapkan
// menu/profil/jam; SUSPENDED hanya lihat (kontrol nonaktif — server
// juga menolak PATCH dengan 403). Batch C: kartu Order masuk.
// Batch D: kartu Saldo warung (saldo + masuk hari ini dari
// GET /merchants/me/balance) menaut ke /merchant/saldo.
// Batch F Fase 1: dashboard menampilkan outlet terpilih saja
// (pemilih outlet untuk multi-outlet/cabang + staf); kartu saldo
// khusus OWNER, tutup sementara MANAGER+, saklar buka/tutup semua
// peran. Promo BELUM ditampilkan, jangan buat tautan mati.
const STATUS_STYLE = {
  PENDING: { bg: "#fff7e6", border: "#f5d9a8", color: "#8a5a00" },
  APPROVED: { bg: "#eaf7ee", border: "#b7e3c4", color: "#146c2e" },
  REJECTED: { bg: "#fdeeee", border: "#f3c2c2", color: "#9b1c1c" },
  SUSPENDED: { bg: "#fdeeee", border: "#f3c2c2", color: "#9b1c1c" },
};
const KNOWN_REASONS = [
  "BUKA", "SAKLAR_TUTUP", "TUTUP_SEMENTARA", "DI_LUAR_JAM", "LIBUR",
  "BELUM_LENGKAP", "BELUM_DISETUJUI", "SUSPENDED", "TIDAK_AKTIF",
];

export default function MerchantDashboard() {
  const router = useRouter();
  const { tm, lang } = useTm();
  const state = useMerchant();
  const [loggingOut, setLoggingOut] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [tempChoice, setTempChoice] = useState("1h");
  const [closeConfirm, setCloseConfirm] = useState(null); // merchant | null
  const guard = useSyncGuard();
  const balanceSeq = useLoadSeq();
  // Batch D: ringkasan saldo warung aktif untuk kartu Saldo.
  // null = belum berhasil dimuat (angka disembunyikan, tautan tetap).
  const [balanceInfo, setBalanceInfo] = useState(null);
  const activeMerchantId = state.merchant?.id || null;
  const isOwner = state.merchant ? accessRole(state.merchant) === "OWNER" : false;
  // Saldo: token urutan + reset saat outlet berganti (bug A3) —
  // angka outlet lama tidak tampil di bawah nama outlet baru.
  useEffect(() => {
    setBalanceInfo(null);
    if (!activeMerchantId || !isOwner) return undefined;
    let cancelled = false;
    const token = balanceSeq.next();
    (async () => {
      const r = await apiFetch(
        `/merchants/me/balance?merchant_id=${encodeURIComponent(activeMerchantId)}`,
      );
      if (!cancelled && balanceSeq.isCurrent(token) && r.ok) {
        setBalanceInfo({
          balance: Number(r.data?.balance) || 0,
          today_in: Number(r.data?.today_in) || 0,
        });
      }
    })();
    return () => { cancelled = true; balanceSeq.invalidate(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMerchantId, isOwner]);

  // Badge order bersama (bug A5): polling + penanganan gagal +
  // hanya order yang bisa direspons, sama seperti halaman lain.
  const pendingCount = usePendingOrderBadge(activeMerchantId);
  const [tempReason, setTempReason] = useState("");
  // Polling status berkala (bug sisa B): status efektif berubah
  // sendiri (tutup sementara berakhir, masuk/keluar jam operasional,
  // libur berganti) tanpa merchant menyentuh apa pun — tanpa polling
  // dashboard menampilkan status basi sampai dimuat ulang manual.
  // Hasil polling hanya menimpa kartu status (polledMerchant);
  // kegagalan sesaat diabaikan supaya dashboard tidak kosong, dan
  // polling berhenti saat tab sembunyi (langsung segar lagi saat
  // tab terlihat kembali).
  const [polledMerchant, setPolledMerchant] = useState(null);
  const busyRef = useRef("");
  busyRef.current = busy;
  useEffect(() => {
    setPolledMerchant(null);
    if (!activeMerchantId) return undefined;
    let cancelled = false;
    const poll = async () => {
      if (busyRef.current) return;
      if (typeof document !== "undefined" && document.hidden) return;
      const r = await apiFetch("/merchants/me");
      if (cancelled || busyRef.current || !r.ok) return;
      const fresh = (Array.isArray(r.data?.merchants) ? r.data.merchants : [])
        .find((x) => String(x.id) === String(activeMerchantId));
      if (fresh) setPolledMerchant(fresh);
    };
    const t = setInterval(poll, 25000);
    const onVisible = () => {
      if (typeof document === "undefined" || !document.hidden) poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [activeMerchantId]);
  const displayMerchant =
    polledMerchant && String(polledMerchant.id) === String(activeMerchantId)
      ? polledMerchant
      : state.merchant;

  async function mutate(key, merchantId, fields, okText) {
    if (busy || !guard.tryLock()) return;
    setBusy(key); setMsg(""); setError("");
    try {
      const r = await patchMerchant(merchantId, fields);
      if (r.ok) {
        setMsg(okText);
        setCloseConfirm(null);
        setPolledMerchant(null);
        await state.reload();
      } else {
        setError(tm("mrc.common.saveFailed", { error: r.error || `HTTP ${r.status}` }));
      }
    } finally {
      setBusy("");
      guard.unlock();
    }
  }

  function tempUntil(choice) {
    const now = new Date();
    if (choice === "1h") return new Date(now.getTime() + 60 * 60 * 1000);
    if (choice === "3h") return new Date(now.getTime() + 3 * 60 * 60 * 1000);
    // Besok 08.00 Asia/Jakarta, bukan zona perangkat (bug sisa B).
    return jakartaTomorrow8am(now);
  }

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/tinulung/auth/logout", { method: "POST", credentials: "include" });
    } catch {
      /* sesi lokal tetap ditinggalkan — arahkan ke landing merchant */
    }
    router.push("/merchant");
  }

  const ownerName = state.user?.name || state.user?.owner_name || "";
  const row = (label, value) =>
    value ? (
      <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", padding: "0.45rem 0", borderBottom: "1px solid #eef2f9" }}>
        <span style={{ color: "#5b6b8c", fontSize: "0.9rem" }}>{label}</span>
        <span style={{ fontWeight: 600, textAlign: "right" }}>{value}</span>
      </div>
    ) : null;

  return (
    <>
      <h1>{tm("mrc.dash.title")}</h1>
      <p className="lead">{ownerName ? tm("mrc.dash.greeting", { name: ownerName }) : tm("mrc.dash.greetingNoName")}</p>

      {state.loading && <p>{tm("mrc.dash.loading")}</p>}

      {!state.loading && state.error && (
        <div className="card" style={{ maxWidth: 560 }}>
          <p style={{ marginTop: 0 }}>{tm("mrc.dash.loadError", { error: state.error })}</p>
          <button type="button" className="btn" onClick={() => state.load()}>{tm("mrc.dash.retry")}</button>
        </div>
      )}

      {!state.loading && !state.error && state.merchants.length === 0 && (
        <div className="card" style={{ maxWidth: 560 }}>
          <p style={{ marginTop: 0 }}>{tm("mrc.dash.noShop")}</p>
          <Link href="/merchant/daftar" className="btn">{tm("mrc.dash.registerShop")}</Link>
        </div>
      )}

      {!state.loading && !state.error && state.merchant && (
        <>
          <OutletPicker tm={tm} merchants={state.merchants} merchant={state.merchant} />
          <MerchantNav tm={tm} merchantId={state.merchant.id} merchant={state.merchant} active="dashboard" orderBadge={pendingCount} />
          <p style={{ maxWidth: 560, margin: "0 0 1rem" }}>
            <span className="mrc-role-badge">
              {tm("mrc.role.yours", { role: tm(`mrc.role.${accessRole(state.merchant)}`) })}
            </span>
          </p>
        </>
      )}
      <div style={{ maxWidth: 560 }}><Msg msg={msg} error={error} /></div>

      {!state.loading && !state.error && state.merchant && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 12 }}>
          <div className="card" style={{ margin: 0 }}>
            <div className="mrc-warung">
              <div className="mrc-avatar">
                {state.merchant.foto_url ? (
                  <img src={state.merchant.foto_url} alt={state.merchant.nama || ""} />
                ) : (
                  (state.merchant.nama || "?").trim().charAt(0).toUpperCase()
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ margin: 0, fontWeight: 800, fontSize: 17 }}>{state.merchant.nama || "—"}</p>
                <p style={{ margin: "2px 0 0", color: "#667085", fontSize: 13 }}>
                  {tm("mrc.role.yours", { role: tm(`mrc.role.${accessRole(state.merchant)}`) })}
                </p>
              </div>
            </div>
          </div>
          <div className="mrc-quick" style={{ marginBottom: 0 }}>
            <Link href={`/merchant/menu?m=${state.merchant.id}`}>
              <span className="mrc-ic mrc-ic-blue"><MrcIcon name="book" size={22} /></span>
              {tm("mrc.nav.menu")}
            </Link>
            <Link href={`/merchant/jam?m=${state.merchant.id}`}>
              <span className="mrc-ic mrc-ic-sky"><MrcIcon name="clock" size={22} /></span>
              {tm("mrc.nav.hoursShort")}
            </Link>
            <Link href={`/merchant/promo?m=${state.merchant.id}`}>
              <span className="mrc-ic mrc-ic-amber"><MrcIcon name="tag" size={22} /></span>
              {tm("mrc.nav.promo")}
            </Link>
            <Link href={`/merchant/laporan?m=${state.merchant.id}`}>
              <span className="mrc-ic mrc-ic-green"><MrcIcon name="chart" size={22} /></span>
              {tm("mrc.nav.reports")}
            </Link>
          </div>
          <div className="card" style={{ margin: 0 }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.5rem" }}>
              {tm("mrc.dash.ordersTitle")}
              {pendingCount > 0 && <span className="mrc-badge">{pendingCount}</span>}
            </h2>
            <p style={{ margin: "0 0 0.5rem", color: "#5b6b8c" }}>{tm("mrc.dash.ordersText")}</p>
            {pendingCount !== null && (
              <p style={{ margin: "0 0 0.75rem", fontWeight: 700, color: pendingCount > 0 ? "#9b1c1c" : "#146c2e" }}>
                {pendingCount > 0
                  ? tm("mrc.dash.ordersPending", { count: pendingCount })
                  : tm("mrc.dash.ordersNone")}
              </p>
            )}
            <Link href={`/merchant/order?m=${state.merchant.id}`} className="btn">
              {tm("mrc.dash.ordersOpen")}
            </Link>
          </div>
          {isOwner && (
          <div className="card" style={{ margin: 0 }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.5rem" }}>
              {tm("mrc.dash.balanceTitle")}
            </h2>
            {balanceInfo && (
              <>
                <p style={{ margin: "0 0 0.25rem", fontWeight: 800, fontSize: "1.6rem", color: "#274BA7" }}>
                  {formatRupiah(balanceInfo.balance)}
                </p>
                <p style={{ margin: "0 0 0.5rem", fontWeight: 700, color: balanceInfo.today_in < 0 ? "#9b1c1c" : "#146c2e" }}>
                  {balanceInfo.today_in < 0
                    ? tm("mrc.bugB.todayNetAmount", {
                        amount: `−${formatRupiah(Math.abs(balanceInfo.today_in))}`,
                      })
                    : tm("mrc.dash.balanceToday", { amount: formatRupiah(balanceInfo.today_in) })}
                </p>
                {balanceInfo.today_in < 0 && (
                  <p style={{ margin: "0 0 0.5rem", color: "#5b6b8c", fontSize: "0.9rem" }}>
                    {tm("mrc.bugB.todayNetNote")}
                  </p>
                )}
              </>
            )}
            <p style={{ margin: "0 0 0.75rem", color: "#5b6b8c" }}>{tm("mrc.dash.balanceText")}</p>
            <Link href={`/merchant/saldo?m=${state.merchant.id}`} className="btn">
              {tm("mrc.dash.balanceOpen")}
            </Link>
          </div>
          )}
          <MerchantPushSettings tm={tm} />
        </div>
      )}

      {!state.loading && !state.error && state.merchant && displayMerchant && [displayMerchant].map((m) => {
        const status = String(m.status || "").toUpperCase();
        const style = STATUS_STYLE[status] || { bg: "#f2f6fd", border: "#dbe6f7", color: "#274BA7" };
        const statusLabel =
          status === "PENDING" ? tm("mrc.dash.status.pending")
          : status === "APPROVED" ? tm("mrc.dash.status.approved")
          : status === "REJECTED" ? tm("mrc.dash.status.rejected")
          : status === "SUSPENDED" ? tm("mrc.dash.status.suspended")
          : tm("mrc.dash.status.unknown", { status: m.status || "—" });
        const statusText =
          status === "PENDING" ? tm("mrc.dash.status.pendingText")
          : status === "APPROVED" ? tm("mrc.dash.status.approvedText")
          : status === "REJECTED" ? tm("mrc.dash.status.rejectedText")
          : status === "SUSPENDED" ? tm("mrc.dash.status.suspendedText")
          : "";
        const suspended = isSuspended(m);
        const eff = m.status_efektif || {};
        const isOpenNow = typeof eff.buka === "boolean" ? eff.buka : !!m.is_open;
        const alasan = String(eff.alasan || (isOpenNow ? "BUKA" : "SAKLAR_TUTUP")).toUpperCase();
        const alasanText = KNOWN_REASONS.includes(alasan)
          ? tm(`mrc.dash.reason.${alasan}`)
          : tm("mrc.dash.reason.other", { reason: eff.alasan });
        const tempUntilDate = m.tutup_sementara_sampai ? new Date(m.tutup_sementara_sampai) : null;
        const tempActive = tempUntilDate && !Number.isNaN(tempUntilDate.getTime()) && tempUntilDate > new Date();
        const checklist = m.checklist || null;
        const canManageShop = roleAtLeast(m, "MANAGER");
        const checkItems = checklist
          ? [
              ["foto_outlet", tm("mrc.dash.check.photo"), canManageShop ? `/merchant/profil?m=${m.id}` : null],
              ["jam_operasional", tm("mrc.dash.check.hours"), canManageShop ? `/merchant/jam?m=${m.id}` : null],
              ["menu_berfoto", tm("mrc.dash.check.menuPhoto"), `/merchant/menu?m=${m.id}`],
              ["koordinat", tm("mrc.dash.check.coords"), canManageShop ? `/merchant/profil?m=${m.id}` : null],
            ]
          : [];
        const commission = m.commission_percent == null ? null : Number(m.commission_percent);
        const commissionText = commission == null ? "" : tm("mrc.dash.commissionValue", {
          percent: Number.isFinite(commission) ? String(commission) : "10",
        });
        const bankText = [m.bank_name, m.account_number_masked || m.account_number, m.account_holder]
          .filter(Boolean)
          .join(" · ");
        return (
          <div key={m.id} style={{ maxWidth: 560, display: "flex", flexDirection: "column", gap: "1rem", marginBottom: "1rem" }}>
            <div className="card" style={{ background: style.bg, border: `1px solid ${style.border}`, margin: 0 }}>
              <p style={{ margin: 0, fontWeight: 800, fontSize: "1.1rem", color: style.color }}>{statusLabel}</p>
              {statusText && <p style={{ margin: "0.35rem 0 0", color: "#374151" }}>{statusText}</p>}
              {(status === "REJECTED" || status === "SUSPENDED") && m.rejection_reason && (
                <p style={{ margin: "0.5rem 0 0", color: "#374151" }}>{tm("mrc.dash.reason", { reason: m.rejection_reason })}</p>
              )}
              {(status === "PENDING" || status === "REJECTED") && (
                <p style={{ margin: "0.5rem 0 0", color: "#374151" }}>{tm("mrc.common.prepareNote")}</p>
              )}
              {suspended && (
                <p style={{ margin: "0.5rem 0 0", color: "#374151" }}>{tm("mrc.common.suspendedNote")}</p>
              )}
            </div>

            <div
              className="card"
              style={{
                margin: 0, color: "#fff", border: 0,
                background: isOpenNow
                  ? "linear-gradient(135deg,#274BA7,#1B9BFF)"
                  : "linear-gradient(135deg,#334155,#64748b)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem" }}>
                <div>
                  <p style={{ margin: 0, fontWeight: 800, fontSize: "1.5rem" }}>
                    {isOpenNow ? tm("mrc.dash.openNow") : tm("mrc.dash.closedNow")}
                  </p>
                  <p style={{ margin: "0.3rem 0 0", opacity: 0.92 }}>{alasanText}</p>
                  {/* Saklar manual menyala tapi efektif tutup (tutup
                      sementara/di luar jam/libur): jelaskan supaya
                      saklar mati di kanan tidak membingungkan. */}
                  {!!m.is_open && !isOpenNow && (
                    <p className="mrc-bugb-darknote">
                      {tm("mrc.bugB.manualOnButClosed", { reason: alasanText })}
                    </p>
                  )}
                  {m.nama && <p style={{ margin: "0.3rem 0 0", fontWeight: 700 }}>{m.nama}</p>}
                </div>
                {/* Saklar mencerminkan status EFEKTIF (bug sisa B),
                    bukan is_open mentah: tidak hijau saat tutup
                    sementara/di luar jam. Label Buka/Tutup di bawah
                    saklar + alasan di kiri. */}
                <div className="mrc-bugb-switchwrap">
                  <Switch
                    checked={isOpenNow}
                    disabled={suspended || !!busy}
                    label={tm("mrc.bugB.switchEffectiveLabel", {
                      status: isOpenNow ? tm("mrc.bugB.switchOpen") : tm("mrc.bugB.switchClosed"),
                    })}
                    onChange={() => {
                      const action = merchantSwitchAction({
                        isOpenNow, alasan, isOpen: !!m.is_open, canManageShop,
                      });
                      if (action === "close") { setCloseConfirm(m); return; }
                      if (action === "open") {
                        mutate(`switch-${m.id}`, m.id, { is_open: true }, tm("mrc.dash.switchOn"));
                        return;
                      }
                      if (action === "cancel-temp") {
                        mutate(
                          `switch-${m.id}`, m.id,
                          { is_open: true, tutup_sementara_sampai: null, tutup_sementara_alasan: null },
                          tm("mrc.dash.tempCancelled"),
                        );
                        return;
                      }
                      if (action === "temp-locked") {
                        setError(tm("mrc.bugB.tempCancelNeedsManager"));
                        return;
                      }
                      if (action === "prepare") {
                        mutate(
                          `switch-${m.id}`, m.id, { is_open: true },
                          tm("mrc.bugB.switchPrepared", { reason: alasanText }),
                        );
                        return;
                      }
                      // explain: saklar sudah menyala, tutup karena
                      // jam/libur/syarat — tidak ada yang diubah.
                      setMsg(tm("mrc.bugB.cannotOpenNow", { reason: alasanText }));
                      setError("");
                    }}
                  />
                  <span className="mrc-bugb-switchlabel">
                    {isOpenNow ? tm("mrc.bugB.switchOpen") : tm("mrc.bugB.switchClosed")}
                  </span>
                </div>
              </div>
            </div>

            {canManageShop && (
            <div className="card" style={{ margin: 0 }}>
              <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.5rem" }}>{tm("mrc.dash.tempTitle")}</h2>
              {tempActive ? (
                <>
                  <p style={{ margin: "0 0 0.35rem" }}>
                    {tm("mrc.dash.tempUntil", { time: formatDateTime(m.tutup_sementara_sampai, lang) })}
                  </p>
                  {m.tutup_sementara_alasan && (
                    <p style={{ margin: "0 0 0.75rem", color: "#5b6b8c" }}>
                      {tm("mrc.dash.tempReasonShown", { reason: m.tutup_sementara_alasan })}
                    </p>
                  )}
                  <button
                    type="button" className="btn" disabled={suspended || !!busy}
                    onClick={() =>
                      mutate(`temp-cancel-${m.id}`, m.id,
                        { tutup_sementara_sampai: null, tutup_sementara_alasan: null },
                        tm("mrc.dash.tempCancelled"))
                    }
                  >
                    {busy === `temp-cancel-${m.id}` ? tm("mrc.common.saving") : tm("mrc.dash.tempCancel")}
                  </button>
                </>
              ) : (
                <>
                  <p style={{ margin: "0 0 0.75rem", color: "#5b6b8c" }}>{tm("mrc.dash.tempText")}</p>
                  <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
                    {[["1h", tm("mrc.dash.temp1h")], ["3h", tm("mrc.dash.temp3h")], ["besok", tm("mrc.dash.tempTomorrow")]].map(([key, label]) => (
                      <button
                        key={key} type="button" disabled={suspended || !!busy}
                        className={`mrc-chip${tempChoice === key ? " mrc-chip-on" : ""}`}
                        onClick={() => setTempChoice(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="field">
                    <label>{tm("mrc.dash.tempReason")}</label>
                    <input
                      value={tempReason} disabled={suspended}
                      onChange={(e) => setTempReason(e.target.value)}
                      placeholder={tm("mrc.dash.tempReasonPh")}
                    />
                  </div>
                  <button
                    type="button" className="btn" disabled={suspended || !!busy}
                    onClick={() =>
                      mutate(`temp-${m.id}`, m.id,
                        {
                          tutup_sementara_sampai: tempUntil(tempChoice).toISOString(),
                          tutup_sementara_alasan: tempReason.trim() || null,
                        },
                        tm("mrc.dash.tempDone"))
                    }
                  >
                    {busy === `temp-${m.id}` ? tm("mrc.common.saving") : tm("mrc.dash.tempApply")}
                  </button>
                </>
              )}
            </div>
            )}

            {checklist && (
              <div className="card" style={{ margin: 0 }}>
                <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.5rem" }}>{tm("mrc.dash.checklistTitle")}</h2>
                {checklist.lengkap ? (
                  <div className="mrc-check"><span className="mrc-tick"><MrcIcon name="check" size={13} /></span><span>{tm("mrc.dash.checklistDone")}</span></div>
                ) : (
                  <>
                    <p style={{ margin: "0 0 0.5rem", color: "#5b6b8c" }}>{tm("mrc.dash.checklistText")}</p>
                    {checkItems.map(([key, label, href]) => (
                      <div key={key} className="mrc-check" style={{ justifyContent: "space-between" }}>
                        <span style={{ display: "flex", gap: 11, alignItems: "flex-start" }}>
                          <span className={`mrc-tick${checklist[key] ? "" : " mrc-tick-off"}`}>
                            {checklist[key] && <MrcIcon name="check" size={13} />}
                          </span>
                          {label}
                        </span>
                        {checklist[key] ? (
                          <span style={{ color: "#146c2e", fontWeight: 700 }}>{tm("mrc.dash.check.done")}</span>
                        ) : href ? (
                          <Link href={href} style={{ fontWeight: 700 }}>{tm("mrc.dash.check.todo")} →</Link>
                        ) : (
                          <span style={{ color: "#5b6b8c", fontWeight: 700 }}>{tm("mrc.dash.check.todo")}</span>
                        )}
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}

            <div className="card" style={{ margin: 0 }}>
              <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.5rem" }}>{tm("mrc.dash.shopTitle")}</h2>
              {m.foto_url && (
                <img
                  src={m.foto_url}
                  alt={m.nama || tm("mrc.dash.shopName")}
                  style={{ display: "block", width: "100%", borderRadius: 16, marginBottom: "0.75rem" }}
                />
              )}
              {row(tm("mrc.dash.shopName"), m.nama)}
              {row(tm("mrc.dash.shopAddress"), m.alamat)}
              {row(tm("mrc.dash.shopPhone"), m.telepon)}
              {row(tm("mrc.dash.bankAccount"), bankText)}
              {row(tm("mrc.dash.commission"), commissionText)}
              {row(tm("mrc.dash.registeredAt"), m.created_at ? formatDateTime(m.created_at, lang) : "")}
            </div>
          </div>
        );
      })}

      {closeConfirm && (
        <MerchantConfirm
          tm={tm}
          title={tm("mrc.dash.closeConfirmTitle")}
          text={tm("mrc.dash.closeConfirmText")}
          confirmLabel={tm("mrc.dash.closedNow")}
          busy={!!busy}
          onCancel={() => setCloseConfirm(null)}
          onConfirm={() =>
            mutate(`switch-${closeConfirm.id}`, closeConfirm.id, { is_open: false }, tm("mrc.dash.switchOff"))}
        />
      )}
      <p style={{ maxWidth: 560 }}>
        <button type="button" className="btn btn-ghost" onClick={logout} disabled={loggingOut} style={{ width: "100%" }}>
          {loggingOut ? tm("mrc.dash.loggingOut") : tm("mrc.dash.logout")}
        </button>
      </p>
    </>
  );
}
