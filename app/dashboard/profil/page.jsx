"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession, getAccount } from "../../lib/dashboard";
import { apiFetch, fetchMySession } from "../../lib/tinulung-api";
import ServiceIcon from "../../components/ServiceIcon";
import { useLogout } from "../../components/AuthMenu";

// Halaman Profil pelanggan — pola tampilan Profil Gojek, identitas
// biru Tinulung (bukan kuning/hijau Gojek, bukan nama Gojek).
// Header gradasi biru + kartu profil + strip Poin Tinulung + seksi
// baris (Preferensi / Aktivitas di Tinulung / Lebih banyak dari
// Tinulung / Lainnya). Satu-satunya tombol "Keluar" di seluruh situs
// ada di "Kelola akun" di halaman ini (Andrea, 10 Des 2026).
//
// Data ASLI dari sesi server (GET /auth/me) dengan fallback data
// lokal perangkat; poin dari GET /api/tinulung/points (sumber yang
// sama seperti halaman Dompet). Bila API poin belum menjawab, strip
// menampilkan "Poin belum bisa dimuat" — tidak pernah angka 0 atau
// angka contoh seolah-olah itu saldo poin.
// Baris ber-badge "Segera" (Alamat tersimpan, Promo & voucher, Ajak
// teman) memang belum ada fiturnya — tidak bisa diketuk.
// PEN pen (ubah profil): panel ubah NAMA + HP tampil, tapi belum ada
// endpoint ubah profil di server, jadi tombol Simpan belum aktif
// (pekerjaan lanjutan: PATCH /api/tinulung/auth/me).

function initialsOf(name) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
}

// Satu baris menu profil: ikon + label + chevron kanan (pola Gojek).
// kind "soon" = fitur belum ada: badge "Segera", tidak bisa diketuk.
function Row({ icon, label, href, onClick, soon, expanded }) {
  const inner = (
    <>
      <span className="pf-row-icon" aria-hidden="true">
        <ServiceIcon name={icon} size={22} />
      </span>
      <span className="pf-row-label">{label}</span>
      {soon ? (
        <span className="badge-soon">Segera</span>
      ) : (
        <ServiceIcon name="chevron" size={20} className="pf-row-chevron" />
      )}
    </>
  );
  if (soon) {
    return (
      <div className="pf-row pf-row-soon" aria-disabled="true">
        {inner}
      </div>
    );
  }
  if (href) {
    return (
      <Link href={href} className="pf-row">
        {inner}
      </Link>
    );
  }
  return (
    <button type="button" className="pf-row" onClick={onClick} aria-expanded={expanded}>
      {inner}
    </button>
  );
}

function Section({ title, children }) {
  return (
    <section className="pf-section-block">
      <h2 className="pf-section">{title}</h2>
      <div className="card pf-card">{children}</div>
    </section>
  );
}

export default function DashboardProfil() {
  const router = useRouter();
  const logout = useLogout();
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [points, setPoints] = useState(null);
  const [pointsLoading, setPointsLoading] = useState(true);
  const [pointsError, setPointsError] = useState(false);

  // Panel ubah profil (pensil) — tampil, tapi Simpan belum aktif:
  // belum ada endpoint ubah profil di server.
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");

  // Panel keamanan akun — alur ubah kata sandi yang sudah ada (reset
  // via OTP WhatsApp, migrasi 007), dipakai ulang dari /masuk.
  const [secOpen, setSecOpen] = useState(false);
  const [secStep, setSecStep] = useState(1);
  const [secCode, setSecCode] = useState("");
  const [secToken, setSecToken] = useState("");
  const [secNewPw, setSecNewPw] = useState("");
  const [secNewPwConfirm, setSecNewPwConfirm] = useState("");
  const [secMsg, setSecMsg] = useState("");
  const [secMsgErr, setSecMsgErr] = useState(false);
  const [secBusy, setSecBusy] = useState(false);
  const [secDone, setSecDone] = useState(false);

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
    setUser({
      name: acc?.name || s.name || "",
      email: s.email || "",
      phone: acc?.hp || "",
    });
    setPoints(null);
    setPointsLoading(true);
    setPointsError(false);
    let cancelled = false;
    // Profil dari server (sumber kebenaran); gagal -> tetap
    // pakai data lokal perangkat.
    fetchMySession().then((u) => {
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

  if (!session) return <p>Memuat profil…</p>;

  const name = user?.name || session.name || "";
  const email = user?.email || session.email || "";
  const phone = user?.phone || "";
  // Kode reset dikirim lewat WhatsApp ke nomor HP yang terdaftar di
  // akun ini — akun tanpa nomor HP tidak bisa reset lewat jalur ini.
  const resetIdentifier = phone || "";

  function openEdit() {
    setEditName(name);
    setEditPhone(phone);
    setEditOpen(true);
  }

  function secSay(msg, isErr = false) {
    setSecMsg(msg);
    setSecMsgErr(isErr);
  }

  function closeSec() {
    setSecOpen(false);
    setSecStep(1);
    setSecCode("");
    setSecToken("");
    setSecNewPw("");
    setSecNewPwConfirm("");
    setSecMsg("");
    setSecDone(false);
  }

  async function requestResetCode() {
    if (!resetIdentifier) return;
    setSecBusy(true);
    secSay("Meminta kode reset…");
    const r = await apiFetch("/auth/password-reset/request", {
      method: "POST",
      body: { identifier: resetIdentifier },
    });
    setSecBusy(false);
    if (!r.ok) {
      secSay(r.error || "Gagal meminta kode reset. Coba lagi.", true);
      return;
    }
    setSecStep(2);
    secSay("Kode reset dikirim lewat WhatsApp. Berlaku 5 menit.");
  }

  async function verifyResetCode(e) {
    e.preventDefault();
    if (secCode.replace(/\D/g, "").length !== 6) {
      secSay("Kode reset 6 digit.", true);
      return;
    }
    setSecBusy(true);
    secSay("Memeriksa kode reset…");
    const r = await apiFetch("/auth/password-reset/verify", {
      method: "POST",
      body: { identifier: resetIdentifier, code: secCode },
    });
    setSecBusy(false);
    if (!r.ok || !r.data?.reset_token) {
      secSay(r.error || "Kode reset salah atau sudah kedaluwarsa.", true);
      return;
    }
    setSecToken(r.data.reset_token);
    setSecStep(3);
    secSay("Kode benar. Masukkan kata sandi baru.");
  }

  async function confirmReset(e) {
    e.preventDefault();
    if (secNewPw.length < 8) {
      secSay("Kata sandi baru minimal 8 karakter.", true);
      return;
    }
    if (secNewPw !== secNewPwConfirm) {
      secSay("Konfirmasi kata sandi tidak cocok.", true);
      return;
    }
    setSecBusy(true);
    secSay("Mengubah kata sandi…");
    const r = await apiFetch("/auth/password-reset/confirm", {
      method: "POST",
      body: {
        reset_token: secToken,
        password: secNewPw,
        password_confirm: secNewPwConfirm,
      },
    });
    setSecBusy(false);
    if (!r.ok) {
      secSay(r.error || "Gagal mengubah kata sandi. Coba lagi.", true);
      return;
    }
    setSecDone(true);
    secSay("Kata sandi berhasil diubah.");
  }

  // Selesai ubah kata sandi: server mencabut semua sesi lama, jadi
  // masuk lagi dengan kata sandi baru.
  function backToLogin() {
    logout();
  }

  return (
    <div className="pf-page">
      {/* Hero gradasi biru (pola header kuning Gojek, warna Tinulung). */}
      <div className="pf-hero">
        <h1 className="pf-title">Profil</h1>
        <Link href="/tanya-jawab" className="pf-help">
          <ServiceIcon name="help" size={18} />
          Bantuan
        </Link>
      </div>

      {/* Kartu profil: avatar + nama + email + HP + pensil. */}
      <div className="card pf-profile-card">
        <span className="pf-avatar" aria-hidden="true">
          {initialsOf(name)}
        </span>
        <span className="pf-identity">
          <strong className="pf-name">{name || "Pelanggan Tinulung"}</strong>
          <span className="pf-contact">{email}</span>
          <span className="pf-contact">{phone || "Belum diisi"}</span>
        </span>
        <button
          type="button"
          className="pf-edit"
          onClick={openEdit}
          aria-label="Ubah nama dan nomor HP"
        >
          <ServiceIcon name="pencil" size={20} />
        </button>
      </div>

      {/* Panel ubah profil — tampil, tapi penyimpanan belum tersedia
          (belum ada endpoint ubah profil di server). */}
      {editOpen && (
        <div className="card pf-panel">
          <h2 className="pf-panel-title">Ubah profil</h2>
          <div className="field">
            <label htmlFor="pf-edit-name">Nama lengkap</label>
            <input
              id="pf-edit-name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              autoComplete="name"
            />
          </div>
          <div className="field">
            <label htmlFor="pf-edit-phone">Nomor HP</label>
            <input
              id="pf-edit-phone"
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
              inputMode="tel"
              autoComplete="tel"
              placeholder="0812xxxx"
            />
          </div>
          <p className="pf-note">
            Penyimpanan perubahan profil belum tersedia di versi ini — nama dan
            nomor HP masih mengikuti data saat kamu mendaftar/masuk.
          </p>
          <div className="pf-panel-actions">
            <button type="button" className="btn" disabled>
              Simpan
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setEditOpen(false)}
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* Strip poin — saldo poin ASLI dari GET /points; gagal ->
          "Poin belum bisa dimuat", bukan angka 0 atau contoh. */}
      <Link href="/dashboard/dompet" className="pf-member" aria-label="Poin Tinulung, tukar poin di dompet">
        <span className="pf-member-icon" aria-hidden="true">
          <ServiceIcon name="star" size={22} />
        </span>
        <span className="pf-member-label">Poin Tinulung</span>
        <span className="pf-member-value">
          {pointsLoading
            ? "Memuat poin…"
            : pointsError
              ? "Poin belum bisa dimuat"
              : `${points.toLocaleString("id-ID")} Poin`}
        </span>
        <span className="pf-member-arrow" aria-hidden="true">
          <ServiceIcon name="chevron" size={20} />
        </span>
      </Link>

      <Section title="Preferensi">
        <Row
          icon="shield"
          label="Keamanan akun"
          onClick={() => (secOpen ? closeSec() : setSecOpen(true))}
          expanded={secOpen}
        />
        {secOpen && (
          <div className="pf-inline">
            {!secDone ? (
              <>
                <p className="pf-inline-text">
                  Ubah kata sandi lewat kode reset yang dikirim ke WhatsApp
                  nomor HP yang terdaftar di akun ini
                  {phone ? ` (${phone})` : ""}.
                </p>
                {!phone && (
                  <p className="pf-note">
                    Akun ini belum punya nomor HP terdaftar, jadi kode reset
                    tidak bisa dikirim. Lengkapi nomor HP dulu saat fitur ubah
                    profil tersedia.
                  </p>
                )}
                {secStep === 1 && (
                  <button
                    type="button"
                    className="btn"
                    disabled={secBusy || !phone}
                    onClick={requestResetCode}
                  >
                    Kirim kode reset
                  </button>
                )}
                {secStep === 2 && (
                  <form onSubmit={verifyResetCode}>
                    <div className="field">
                      <label htmlFor="pf-reset-code">Kode reset (6 digit)</label>
                      <input
                        id="pf-reset-code"
                        value={secCode}
                        onChange={(e) => setSecCode(e.target.value)}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder="123456"
                      />
                    </div>
                    <button type="button" className="btn" disabled={secBusy}>
                      Periksa kode
                    </button>
                  </form>
                )}
                {secStep === 3 && (
                  <form onSubmit={confirmReset}>
                    <div className="field">
                      <label htmlFor="pf-new-pw">Kata sandi baru</label>
                      <input
                        id="pf-new-pw"
                        type="password"
                        value={secNewPw}
                        onChange={(e) => setSecNewPw(e.target.value)}
                        autoComplete="new-password"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="pf-new-pw2">Konfirmasi kata sandi baru</label>
                      <input
                        id="pf-new-pw2"
                        type="password"
                        value={secNewPwConfirm}
                        onChange={(e) => setSecNewPwConfirm(e.target.value)}
                        autoComplete="new-password"
                      />
                    </div>
                    <p className="pf-note">Minimal 8 karakter, ada huruf dan angka.</p>
                    <button type="button" className="btn" disabled={secBusy}>
                      Ubah kata sandi
                    </button>
                  </form>
                )}
                {secMsg && (
                  <p role="alert" className={`auth-msg ${secMsgErr ? "auth-msg-error" : "auth-msg-info"}`}>
                    {secMsg}
                  </p>
                )}
                <button
                  type="button"
                  className="btn btn-ghost pf-inline-close"
                  onClick={closeSec}
                >
                  Tutup
                </button>
              </>
            ) : (
              <>
                {secMsg && (
                  <p role="alert" className="auth-msg auth-msg-info">
                    {secMsg}
                  </p>
                )}
                <p className="pf-inline-text">
                  Semua sesi lama sudah dicabut. Masuk lagi dengan kata sandi
                  baru.
                </p>
                <button type="button" className="btn" onClick={backToLogin}>
                  Masuk lagi
                </button>
              </>
            )}
          </div>
        )}
        <Row icon="wallet" label="Metode pembayaran" href="/dashboard/dompet" />
        <Row icon="pin" label="Alamat tersimpan" soon />
      </Section>

      <Section title="Aktivitas di Tinulung">
        <Row icon="history" label="Aktivitas" href="/dashboard/pesanan" />
        <Row icon="tag" label="Promo & voucher" soon />
      </Section>

      <Section title="Lebih banyak dari Tinulung">
        <Row icon="motor" label="Gabung jadi Mitra Driver" href="/driver" />
        <Row icon="users" label="Ajak teman pakai Tinulung" soon />
      </Section>

      <Section title="Lainnya">
        <Row icon="help" label="Bantuan & laporan" href="/tanya-jawab" />
        <Row icon="receipt" label="Ketentuan layanan" href="/tanya-jawab" />
        <Row icon="shield" label="Kebijakan privasi" href="/tanya-jawab" />
        <Row
          icon="trash"
          label="Kelola akun"
          onClick={() => setManageOpen(!manageOpen)}
          expanded={manageOpen}
        />
        {manageOpen && (
          <div className="pf-inline">
            <p className="pf-inline-text">
              Keluar dari akun Tinulung di perangkat ini. Pesanan dan saldo
              tetap tersimpan di akunmu.
            </p>
            <button type="button" className="btn pf-logout" onClick={logout}>
              Keluar
            </button>
            <button
              type="button"
              className="btn btn-ghost pf-inline-close"
              onClick={() => setManageOpen(false)}
            >
              Tutup
            </button>
          </div>
        )}
      </Section>
    </div>
  );
}
