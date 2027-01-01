"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession, getAccount, setSession, syncSessionFromServer, writeJSON } from "../../lib/dashboard";
import { apiFetch } from "../../lib/tinulung-api";
import ServiceIcon from "../../components/ServiceIcon";
import { useLogout } from "../../components/AuthMenu";
import { useLanguage } from "../../components/LanguageProvider";
import OtpBoxes from "../../components/OtpBoxes";
import InstallApp from "../../components/InstallApp";

// Halaman Profil pelanggan — pola tampilan Profil Gojek, identitas
// biru Tinulung (bukan kuning/hijau Gojek, bukan nama Gojek).
// Header gradasi biru + SATU kartu profil utuh (avatar + nama +
// email + HP + pensil, strip "Poin Tinulung" menempel sebagai pita
// bawah kartu — komposisi dari screenshot referensi Andrea,
// 10 Des 2026; strip poin TIDAK terpisah) + seksi baris
// (Preferensi / Aktivitas di Tinulung / Lebih banyak dari
// Tinulung / Lainnya). Satu-satunya tombol "Keluar" di seluruh situs
// ada di "Kelola akun" di halaman ini (Andrea, 10 Des 2026).
//
// Data ASLI dari sesi server (GET /auth/me) dengan fallback data
// lokal perangkat; poin dari GET /api/tinulung/points (sumber yang
// sama seperti halaman Dompet). Bila API poin belum menjawab, strip
// menampilkan "Poin belum bisa dimuat" — tidak pernah angka 0 atau
// angka contoh seolah-olah itu saldo poin.
// Baris "Promo & voucher" menaut ke /dashboard/promo (10 Des 2026)
// — halamannya berisi struktur gaya Gojek dengan isi yang jujur
// (0 voucher, keadaan kosong); sistem promo sungguhan belum ada.
// Baris ber-badge "Segera" (Ajak teman) memang belum ada fiturnya
// — tidak bisa diketuk. Baris "Alamat tersimpan" menaut
// ke /dashboard/alamat (10 Des 2026).
// Baris "Keamanan akun" menaut ke /dashboard/keamanan (alur reset kata
// sandi pindah ke sana, 10 Des 2026).
// PEN pen (ubah profil): panel ubah NAMA + HP. Tombol Simpan AKTIF
// (PATCH /api/tinulung/auth/me, 10 Des 2026): nama saja -> simpan
// langsung; nomor HP berubah -> wajib verifikasi OTP 6 digit ke nomor
// baru dulu (purpose 'PHONE_CHANGE', migrasi 015) — nomor yang belum
// terverifikasi tidak pernah tersimpan.

function initialsOf(name) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
}

// Satu baris menu profil pola referensi: ubin ikon pastel + judul
// (+ subjudul bila ada teksnya) + nilai/chevron kanan. kind "soon"
// = fitur belum ada: chip "Segera", tidak bisa diketuk. Subjudul
// baris lain menunggu kunci i18n baru di dashboard.js.
function Row({ icon, tone = "gray", label, sub, href, onClick, soon, expanded, value }) {
  const { t } = useLanguage();
  const inner = (
    <>
      <span className={`ui-tile ui-tile--${tone}`} aria-hidden="true">
        <ServiceIcon name={icon} size={22} />
      </span>
      <span className="ui-row-main">
        <span className="ui-row-title">{label}</span>
        {sub ? <span className="ui-row-sub">{sub}</span> : null}
      </span>
      {value ? (
        <span className="ui-row-right">
          <span className="ui-row-meta">{value}</span>
        </span>
      ) : null}
      {soon ? (
        <span className="ui-chip up-soon">{t("dash.common.soon")}</span>
      ) : (
        <span className="ui-row-chevron" aria-hidden="true">
          <ServiceIcon name="chevron" size={20} />
        </span>
      )}
    </>
  );
  if (soon) {
    return (
      <div className="ui-row" aria-disabled="true">
        {inner}
      </div>
    );
  }
  if (href) {
    return (
      <Link href={href} className="ui-row">
        {inner}
      </Link>
    );
  }
  return (
    <button type="button" className="ui-row" onClick={onClick} aria-expanded={expanded}>
      {inner}
    </button>
  );
}

function Section({ title, children }) {
  return (
    <section className="up-section">
      <h2 className="ui-section-title">{title}</h2>
      <div className="ui-card ui-card--flush">
        <div className="ui-list">{children}</div>
      </div>
    </section>
  );
}

// CTA pill pola referensi (label + panah lingkaran).
function Cta({ children, ...props }) {
  return (
    <button type="submit" className="ui-cta" {...props}>
      <span className="ui-cta-main">
        <span className="ui-cta-label">{children}</span>
      </span>
      <span className="ui-cta-arrow" aria-hidden="true">
        <ServiceIcon name="chevron" size={20} />
      </span>
    </button>
  );
}

export default function DashboardProfil() {
  const { lang, t } = useLanguage();
  const router = useRouter();
  const logout = useLogout();
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [points, setPoints] = useState(null);
  const [pointsLoading, setPointsLoading] = useState(true);
  const [pointsError, setPointsError] = useState(false);

  // Panel ubah profil (pensil) — Simpan aktif (PATCH /auth/me):
  // langkah 1 = form nama + HP, langkah 2 = kode OTP bila HP berubah.
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editStep, setEditStep] = useState(1);
  const [editCode, setEditCode] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [editMsg, setEditMsg] = useState("");
  const [editMsgErr, setEditMsgErr] = useState(false);
  const [editDone, setEditDone] = useState(false);

  // Panel kelola akun — satu-satunya tombol Keluar di situs.
  const [manageOpen, setManageOpen] = useState(false);

  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace("/dashboard/masuk");
      return;
    }
    setSession(s);
    const acc = getAccount();
    const initialName = acc?.name || s.name || "";
    const initialPhone = acc?.hp || "";
    setUser({
      name: initialName,
      email: s.email || "",
      phone: initialPhone,
    });
    // ?edit=1 (dari halaman Keamanan akun): buka panel ubah profil
    // otomatis — dibaca dari window.location.search, tanpa
    // useSearchParams (tanpa Suspense).
    try {
      if (new URLSearchParams(window.location.search).get("edit") === "1") {
        setEditName(initialName);
        setEditPhone(initialPhone);
        setEditOpen(true);
      }
    } catch {
      /* abaikan — panel tetap tertutup */
    }
    setPoints(null);
    setPointsLoading(true);
    setPointsError(false);
    let cancelled = false;
    // Profil dari server (sumber kebenaran); gagal -> tetap
    // pakai data lokal perangkat. Berbagi satu /auth/me dengan
    // sinkronisasi sesi AppShell (performa 12 Des 2026) — tidak
    // ada lagi permintaan duplikat di halaman Profil.
    syncSessionFromServer().then(({ user: u }) => {
      if (cancelled || !u) return;
      setUser({
        name: u.name || acc?.name || s.name || "",
        email: u.email || s.email || "",
        phone: u.phone || acc?.hp || "",
      });
    });
    apiFetch("/points").then((r) => {
      if (cancelled) return;
      setPointsLoading(false);
      if (r.ok && typeof r.data?.points_balance === "number") {
        setPoints(r.data.points_balance);
      } else {
        // Termasuk POINTS_NOT_AVAILABLE (503): poin belum bisa
        // dimuat — jangan tampilkan angka 0 seolah-olah itu saldo.
        setPointsError(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  if (!session) return <p>{t("dash.profile.loading")}</p>;

  const name = user?.name || session.name || "";
  const email = user?.email || session.email || "";
  const phone = user?.phone || "";

  function openEdit() {
    setEditName(name);
    setEditPhone(phone);
    setEditStep(1);
    setEditCode("");
    setEditMsg("");
    setEditDone(false);
    setEditOpen(true);
  }

  function editSay(msg, isErr = false) {
    setEditMsg(msg);
    setEditMsgErr(isErr);
  }

  function closeEdit() {
    setEditOpen(false);
    setEditStep(1);
    setEditCode("");
    setEditMsg("");
    setEditDone(false);
  }

  // Normalisasi nomor HP di klien (cermin longgar normalizePhone server)
  // — hanya untuk membedakan "nomor berubah" vs "nomor sama"; server
  // yang memutuskan valid tidaknya. Menerima "+62812…", "62812…",
  // "0812…" (0 dibuang), dan "812…" (tanpa 0, diawali 8/9).
  function toE164(raw) {
    let d = String(raw ?? "").replace(/[\s\-().]/g, "");
    if (d.startsWith("+62")) d = d.slice(1);
    else if (d.startsWith("62")) d = d;
    else if (d.startsWith("0")) d = "62" + d.slice(1);
    else if (/^[89]/.test(d)) d = "62" + d;
    else return null;
    if (!/^62[8-9]\d{7,12}$/.test(d)) return null;
    return `+${d}`;
  }

  // Terapkan hasil simpan ke kartu profil + cache tampilan (header)
  // supaya nama/HP baru langsung terlihat tanpa masuk ulang.
  function applyProfileUpdate(u) {
    if (!u) return;
    setUser({ name: u.name ?? "", email: u.email ?? "", phone: u.phone ?? "" });
    try {
      const s = getSession();
      if (s) setSession({ ...s, name: u.name ?? s.name });
      const acc = getAccount();
      if (acc) {
        writeJSON("tinulung-account", {
          ...acc,
          name: u.name ?? acc.name,
          hp: u.phone ?? acc.hp,
        });
      }
    } catch {
      /* cache tampilan gagal -> data server tetap benar */
    }
  }

  // Langkah 1 — Simpan: nama saja -> PATCH langsung; nomor berubah ->
  // minta kode OTP dulu ke nomor BARU, lanjut ke langkah 2.
  async function saveProfile(e) {
    e?.preventDefault?.();
    const newName = String(editName ?? "").trim();
    if (newName.length < 2) {
      editSay(t("dash.profile.edit.nameShort"), true);
      return;
    }
    const newPhone = String(editPhone ?? "").trim();
    const normalized = newPhone ? toE164(newPhone) : null;
    if (newPhone && !normalized) {
      editSay(t("dash.profile.edit.phoneInvalid"), true);
      return;
    }
    const currentPhone = toE164(phone) || phone || "";
    const phoneChanged = Boolean(normalized && normalized !== currentPhone);
    setEditBusy(true);
    if (!phoneChanged) {
      editSay(t("dash.profile.edit.saving"));
      const r = await apiFetch("/auth/me", {
        method: "PATCH",
        body: { name: newName },
      });
      setEditBusy(false);
      if (!r.ok) {
        editSay(r.error || t("dash.profile.edit.saveFailed"), true);
        return;
      }
      applyProfileUpdate(r.data?.user);
      setEditDone(true);
      editSay(t("dash.profile.edit.saved"));
      return;
    }
    editSay(t("dash.profile.edit.sendingOtp"));
    const r = await apiFetch("/auth/me/phone-otp", {
      method: "POST",
      body: { phone: normalized },
    });
    setEditBusy(false);
    if (!r.ok) {
      editSay(r.error || t("dash.profile.edit.otpFailed"), true);
      return;
    }
    setEditStep(2);
    editSay(
      t("dash.profile.edit.otpSent").replace("{phone}", r.data?.phone || "nomor barumu"),
    );
  }

  // Langkah 2 — verifikasi kode, lalu simpan nama + nomor baru.
  async function verifyAndSave(e) {
    e.preventDefault();
    if (editCode.replace(/\D/g, "").length !== 6) {
      editSay(t("dash.profile.edit.codeShort"), true);
      return;
    }
    setEditBusy(true);
    editSay(t("dash.profile.edit.checking"));
    const r = await apiFetch("/auth/me", {
      method: "PATCH",
      body: {
        name: String(editName ?? "").trim(),
        phone: toE164(editPhone),
        otp_code: editCode,
      },
    });
    setEditBusy(false);
    if (!r.ok) {
      editSay(r.error || t("dash.profile.edit.codeWrong"), true);
      return;
    }
    applyProfileUpdate(r.data?.user);
    setEditDone(true);
    editSay(t("dash.profile.edit.savedPhone"));
  }

  async function resendEditCode() {
    const normalized = toE164(editPhone);
    if (!normalized) return;
    setEditBusy(true);
    const r = await apiFetch("/auth/me/phone-otp", {
      method: "POST",
      body: { phone: normalized },
    });
    setEditBusy(false);
    if (!r.ok) {
      editSay(r.error || t("dash.profile.edit.resendFailed"), true);
      return;
    }
    editSay(t("dash.profile.edit.resent"));
  }

  return (
    <div className="pf-page">
      {/* Hero gradasi biru (pola header kuning Gojek, warna Tinulung). */}
      <div className="pf-hero">
        <h1 className="pf-title">{t("dash.profile.title")}</h1>
        <Link href="/tanya-jawab" className="pf-help">
          <ServiceIcon name="help" size={18} />
          {t("dash.common.help")}
        </Link>
      </div>

      {/* SATU kartu profil utuh (Andrea, 10 Des 2026): baris atas
          avatar + nama + email + HP + pensil, strip "Poin Tinulung"
          menempel sebagai pita bawah kartu — bukan kartu terpisah. */}
      <div className="ui-card ui-card--flush pf-profile-card">
        <div className="pf-profile-top">
          <span className="pf-avatar" aria-hidden="true">
            {initialsOf(name)}
          </span>
          <span className="pf-identity">
            <strong className="pf-name">{name || t("dash.profile.guest")}</strong>
            <span className="pf-contact">{email}</span>
            <span className="pf-contact">{phone || t("dash.profile.noPhone")}</span>
          </span>
          <button
            type="button"
            className="pf-edit"
            onClick={openEdit}
            aria-label={t("dash.profile.editAria")}
          >
            <ServiceIcon name="pencil" size={20} />
          </button>
        </div>
        {/* Strip poin — pita bawah kartu yang sama: bintang +
            "Poin Tinulung" + jumlah poin ASLI dari GET /points +
            panah bundar; gagal -> "Poin belum bisa dimuat", bukan
            angka 0 atau contoh. Tautan ke bagian Tukar Poin Dompet. */}
        <Link
          href="/dashboard/dompet#tukar-poin"
          className="up-member"
          aria-label={t("dash.profile.pointsAria")}
        >
          <span className="ui-tile ui-tile--yellow" aria-hidden="true">
            <ServiceIcon name="star" size={22} />
          </span>
          <span className="ui-row-main">
            <span className="ui-row-title">{t("dash.profile.pointsLabel")}</span>
          </span>
          <span className="ui-row-value">
            {pointsLoading
              ? t("dash.profile.pointsLoading")
              : pointsError
                ? t("dash.profile.pointsError")
                : `${points.toLocaleString(lang === "en" ? "en-US" : "id-ID")} ${t("dash.profile.pointsUnit")}`}
          </span>
          <span className="up-member-arrow" aria-hidden="true">
            <ServiceIcon name="chevron" size={20} />
          </span>
        </Link>
      </div>

      {/* Panel ubah profil — Simpan aktif (PATCH /auth/me). Nama saja ->
          simpan langsung; nomor HP berubah -> verifikasi OTP 6 digit ke
          nomor baru dulu (langkah 2). */}
      {editOpen && (
        <div className="ui-card up-panel up-form">
          <h2 className="up-panel-title">{t("dash.profile.edit.title")}</h2>
          {editDone ? (
            <>
              {editMsg && (
                <p role="alert" className="auth-msg auth-msg-info">
                  {editMsg}
                </p>
              )}
              <div className="up-actions">
                <button type="button" className="up-ghost" onClick={closeEdit}>
                  {t("dash.common.close")}
                </button>
              </div>
            </>
          ) : editStep === 1 ? (
            <form onSubmit={saveProfile}>
              <div className="field">
                <label htmlFor="pf-edit-name">{t("dash.profile.edit.name")}</label>
                <input
                  className="ui-field"
                  id="pf-edit-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  autoComplete="name"
                />
              </div>
              <div className="field">
                <label htmlFor="pf-edit-phone">{t("dash.profile.edit.phone")}</label>
                <input
                  className="ui-field"
                  id="pf-edit-phone"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="812xxxx"
                />
              </div>
              <p className="up-note">
                {t("dash.profile.edit.note")}
              </p>
              {editMsg && (
                <p
                  role="alert"
                  className={`auth-msg ${editMsgErr ? "auth-msg-error" : "auth-msg-info"}`}
                >
                  {editMsg}
                </p>
              )}
              <div className="up-actions">
                <Cta disabled={editBusy}>{t("dash.common.save")}</Cta>
                <button type="button" className="up-ghost" onClick={closeEdit}>
                  {t("dash.common.close")}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={verifyAndSave}>
              <p className="up-note">
                {t("dash.profile.edit.otpNote")}
              </p>
              <div className="field">
                <label htmlFor="pf-edit-code-0">{t("dash.profile.edit.codeLabel")}</label>
                <OtpBoxes idPrefix="pf-edit-code" value={editCode} onChange={setEditCode} disabled={editBusy} autoFocus />
              </div>
              {editMsg && (
                <p
                  role="alert"
                  className={`auth-msg ${editMsgErr ? "auth-msg-error" : "auth-msg-info"}`}
                >
                  {editMsg}
                </p>
              )}
              <div className="up-actions">
                <Cta disabled={editBusy}>{t("dash.profile.edit.verifySave")}</Cta>
                <button
                  type="button"
                  className="up-ghost"
                  disabled={editBusy}
                  onClick={resendEditCode}
                >
                  {t("dash.profile.edit.resend")}
                </button>
              </div>
              <div className="up-actions">
                <button
                  type="button"
                  className="up-ghost"
                  onClick={() => {
                    setEditStep(1);
                    setEditMsg("");
                  }}
                >
                  {t("dash.common.back")}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      <Section title={t("dash.profile.section.pref")}>
        <Row icon="shield" tone="blue" label={t("dash.profile.row.security")} sub={t("dash.profile.row.security.sub")} href="/dashboard/keamanan" />
        <Row icon="wallet" tone="sky" label={t("dash.profile.row.payment")} sub={t("dash.profile.row.payment.sub")} href="/dashboard/dompet" />
        <Row icon="pin" tone="teal" label={t("dash.profile.row.address")} sub={t("dash.profile.row.address.sub")} href="/dashboard/alamat" />
        {/* Satu pintu Pengaturan (Kelompok E, 11 Des 2026): baris
            Bahasa + Tema lama diganti tautan ini ke
            /dashboard/pengaturan (Tema Terang/Malam + Bahasa
            Indonesia/English di sana) — sama seperti pratinjau,
            tidak ada dua tempat mengubah hal yang sama. */}
        <Row icon="settings" tone="gray" label={t("dash.settings.title")} sub={t("dash.settings.sub")} href="/dashboard/pengaturan" />
        {/* Pasang aplikasi PWA (Diioskyy 1 Jan 2027): baris manual
            tetap ada selama bisa dipasang, sembunyi bila sudah
            terpasang/tidak didukung. */}
        <InstallApp variant="row" />
      </Section>

      <Section title={t("dash.profile.section.activity")}>
        <Row icon="history" tone="blue" label={t("dash.profile.row.activity")} sub={t("dash.profile.row.activity.sub")} href="/dashboard/aktivitas" />
        <Row icon="tag" tone="yellow" label={t("dash.profile.row.promo")} sub={t("dash.profile.row.promo.sub")} href="/dashboard/promo" />
      </Section>

      <Section title={t("dash.profile.section.more")}>
        <Row icon="motor" tone="blue" label={t("dash.profile.row.driver")} sub={t("dash.profile.row.driver.sub")} href="https://driver.tinulung.web.id/" />
        <Row icon="users" tone="pink" label={t("dash.profile.row.invite")} sub={t("dash.profile.row.invite.sub")} soon />
      </Section>

      <Section title={t("common.nav.info")}>
        <Row icon="grid" tone="blue" label={t("common.nav.services")} sub={t("dash.profile.row.services.sub")} href="/layanan" />
        <Row icon="receipt" tone="sky" label={t("common.nav.fareCalculator")} sub={t("dash.profile.row.fare.sub")} href="/kalkulator-tarif" />
        <Row icon="pin" tone="teal" label={t("common.nav.serviceArea")} sub={t("dash.profile.row.area.sub")} href="/wilayah-layanan" />
        <Row icon="check" tone="violet" label={t("common.nav.howToOrder")} sub={t("dash.profile.row.howto.sub")} href="/cara-pesan" />
      </Section>

      <Section title={t("dash.profile.section.other")}>
        <Row icon="help" tone="sky" label={t("dash.profile.row.help")} sub={t("dash.profile.row.help.sub")} href="/tanya-jawab" />
        <Row icon="receipt" tone="gray" label={t("dash.profile.row.terms")} sub={t("dash.profile.row.terms.sub")} href="/ketentuan-layanan" />
        <Row icon="shield" tone="violet" label={t("dash.profile.row.privacy")} sub={t("dash.profile.row.privacy.sub")} href="/kebijakan-privasi" />
        <Row
          icon="trash"
          tone="pink"
          label={t("dash.profile.row.manage")} sub={t("dash.profile.row.manage.sub")}
          onClick={() => setManageOpen(!manageOpen)}
          expanded={manageOpen}
        />
        {manageOpen && (
          <div className="up-inline">
            <p className="up-inline-text">
              {t("dash.profile.manage.text")}
            </p>
            <button type="button" className="up-logout" onClick={logout}>
              {t("dash.common.signOut")}
            </button>
            <div className="up-actions">
              <button
                type="button"
                className="up-ghost"
                onClick={() => setManageOpen(false)}
              >
                {t("dash.common.close")}
              </button>
            </div>
          </div>
        )}
      </Section>
    </div>
  );
}
