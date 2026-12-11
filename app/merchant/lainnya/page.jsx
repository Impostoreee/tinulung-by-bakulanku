"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useTm, useMerchant, MerchantNav, MerchantGate, OutletPicker,
  MerchantPushSettings, accessRole,
} from "../merchant-shared";
import { MrcIcon } from "../icons";

// Halaman Lainnya gaya pratinjau T Merchant (11 Des 2026): daftar
// baris berikon ke halaman sub — jam, promo, ulasan, laporan,
// profil, cabang, staf — menyesuaikan peran (penyembunyian hanya
// tampilan, hak ditegakkan API), plus notifikasi push dan keluar.
export default function MerchantMore() {
  const router = useRouter();
  const { tm } = useTm();
  const state = useMerchant();
  const m = state.merchant;
  const [loggingOut, setLoggingOut] = useState(false);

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

  const role = m ? accessRole(m) : "OWNER";
  const q = m ? `?m=${encodeURIComponent(m.id)}` : "";
  const rows = [
    ["jam", `/merchant/jam${q}`, tm("mrc.nav.hours"), "clock", "mrc-ic-blue", role !== "STAFF"],
    ["promo", `/merchant/promo${q}`, tm("mrc.nav.promo"), "tag", "mrc-ic-amber", role !== "STAFF"],
    ["ulasan", `/merchant/ulasan${q}`, tm("mrc.nav.reviews"), "star", "mrc-ic-amber", true],
    ["laporan", `/merchant/laporan${q}`, tm("mrc.nav.reports"), "chart", "mrc-ic-sky", role !== "STAFF"],
    ["profil", `/merchant/profil${q}`, tm("mrc.nav.profile"), "store", "mrc-ic-green", role !== "STAFF"],
    ["cabang", `/merchant/cabang${q}`, tm("mrc.nav.branches"), "store", "mrc-ic-violet", role === "OWNER"],
    ["staf", `/merchant/staf${q}`, tm("mrc.nav.staff"), "users", "mrc-ic-blue", role === "OWNER"],
  ].filter(([, , , , , show]) => show);

  return (
    <>
      <h1>{tm("mrc.more.title")}</h1>
      <p className="lead">{tm("mrc.more.lead")}</p>
      <MerchantGate tm={tm} state={state}>
        {m && (
          <>
            <OutletPicker tm={tm} merchants={state.merchants} merchant={m} />
            <div className="card" style={{ marginBottom: 12 }}>
              <div className="mrc-warung">
                <div className="mrc-avatar">
                  {m.foto_url ? (
                    <img src={m.foto_url} alt={m.nama || ""} />
                  ) : (
                    (m.nama || "?").trim().charAt(0).toUpperCase()
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ margin: 0, fontWeight: 800, fontSize: 16 }}>{m.nama || "—"}</p>
                  <p style={{ margin: "2px 0 0", color: "#667085", fontSize: 13 }}>
                    {tm("mrc.role.yours", { role: tm(`mrc.role.${role}`) })}
                  </p>
                </div>
              </div>
            </div>
            {rows.map(([key, href, label, icon, icClass]) => (
              <Link key={key} href={href} className="mrc-menurow">
                <span className={`mrc-ic ${icClass}`}>
                  <MrcIcon name={icon} size={22} />
                </span>
                {label}
                <span className="mrc-chev">
                  <MrcIcon name="chevron" size={20} />
                </span>
              </Link>
            ))}
            <div style={{ margin: "14px 0 12px" }}>
              <MerchantPushSettings tm={tm} />
            </div>
            <button type="button" className="mrc-menurow" onClick={logout} disabled={loggingOut}>
              <span className="mrc-ic mrc-ic-red">
                <MrcIcon name="logout" size={22} />
              </span>
              {loggingOut ? tm("mrc.dash.loggingOut") : tm("mrc.dash.logout")}
            </button>
            <MerchantNav tm={tm} merchantId={m.id} merchant={m} active="lainnya" />
          </>
        )}
      </MerchantGate>
    </>
  );
}
