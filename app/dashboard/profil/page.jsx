"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession, getAccount, setSession, writeJSON } from "../../lib/dashboard";
import { apiFetch, fetchMySession } from "../../lib/tinulung-api";
import ServiceIcon from "../../components/ServiceIcon";
import { useLogout } from "../../components/AuthMenu";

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
  // yang memutuskan valid tidaknya.
  function toE164(raw) {
    let d = String(raw ?? "").replace(/[\s\-().]/g, "");
    if (d.startsWith("+62")) d = d.slice(1);
    else if (d.startsWith("62")) d = d;
    else if (d.startsWith("0")) d = "62" + d.slice(1);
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
      editSay("Nama lengkap minimal 2 karakter.", true);
      return;
    }
    const newPhone = String(editPhone ?? "").trim();
    const normalized = newPhone ? toE164(newPhone) : null;
    if (newPhone && !normalized) {
      editSay("Nomor HP tidak valid (contoh: 0812xxxx atau +62812xxxx).", true);
      return;
    }
    const currentPhone = toE164(phone) || phone || "";
    const phoneChanged = Boolean(normalized && normalized !== currentPhone);
    setEditBusy(true);
    if (!phoneChanged) {
      editSay("Menyimpan profil…");
      const r = await apiFetch("/auth/me", {
        method: "PATCH",
        body: { name: newName },
      });
      setEditBusy(false);
      if (!r.ok) {
        editSay(r.error || "Gagal menyimpan profil. Coba lagi.", true);
        return;
      }
      applyProfileUpdate(r.data?.user);
      setEditDone(true);
      editSay("Profil berhasil disimpan.");
      return;
    }
    editSay("Mengirim kode verifikasi ke nomor HP baru…");
    const r = await apiFetch("/auth/me/phone-otp", {
      method: "POST",
      body: { phone: normalized },
    });
    setEditBusy(false);
    if (!r.ok) {
      editSay(r.error || "Gagal mengirim kode verifikasi. Coba lagi.", true);
      return;
    }
    setEditStep(2);
    editSay(
      `Kode verifikasi dikirim lewat WhatsApp ke ${r.data?.phone || "nomor barumu"}. Berlaku 5 menit.`,
    );
  }

  // Langkah 2 — verifikasi kode, lalu simpan nama + nomor baru.
  async function verifyAndSave(e) {
    e.preventDefault();
    if (editCode.replace(/\D/g, "").length !== 6) {
      editSay("Kode verifikasi 6 digit.", true);
      return;
    }
    setEditBusy(true);
    editSay("Memeriksa kode dan menyimpan…");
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
      editSay(r.error || "Kode salah atau sudah kedaluwarsa.", true);
      return;
    }
    applyProfileUpdate(r.data?.user);
    setEditDone(true);
    editSay("Profil berhasil disimpan. Nomor HP baru sudah terverifikasi.");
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
      editSay(r.error || "Gagal mengirim ulang kode. Coba lagi.", true);
      return;
    }
    editSay("Kode baru dikirim lewat WhatsApp. Berlaku 5 menit.");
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

      {/* SATU kartu profil utuh (Andrea, 10 Des 2026): baris atas
          avatar + nama + email + HP + pensil, strip "Poin Tinulung"
          menempel sebagai pita bawah kartu — bukan kartu terpisah. */}
      <div className="card pf-profile-card">
        <div className="pf-profile-top">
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
        {/* Strip poin — pita bawah kartu yang sama: bintang +
            "Poin Tinulung" + jumlah poin ASLI dari GET /points +
            panah bundar; gagal -> "Poin belum bisa dimuat", bukan
            angka 0 atau contoh. Tautan ke bagian Tukar Poin Dompet. */}
        <Link
          href="/dashboard/dompet#tukar-poin"
          className="pf-member"
          aria-label="Poin Tinulung, tukar poin di dompet"
        >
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
      </div>

      {/* Panel ubah profil — Simpan aktif (PATCH /auth/me). Nama saja ->
          simpan langsung; nomor HP berubah -> verifikasi OTP 6 digit ke
          nomor baru dulu (langkah 2). */}
      {editOpen && (
        <div className="card pf-panel">
          <h2 className="pf-panel-title">Ubah profil</h2>
          {editDone ? (
            <>
              {editMsg && (
                <p role="alert" className="auth-msg auth-msg-info">
                  {editMsg}
                </p>
              )}
              <div className="pf-panel-actions">
                <button type="button" className="btn" onClick={closeEdit}>
                  Tutup
                </button>
              </div>
            </>
          ) : editStep === 1 ? (
            <form onSubmit={saveProfile}>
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
                Nama langsung tersimpan. Bila nomor HP berubah, kami kirim
                kode verifikasi 6 digit lewat WhatsApp ke nomor baru — nomor
                baru hanya tersimpan setelah kodenya benar.
              </p>
              {editMsg && (
                <p
                  role="alert"
                  className={`auth-msg ${editMsgErr ? "auth-msg-error" : "auth-msg-info"}`}
                >
                  {editMsg}
                </p>
              )}
              <div className="pf-panel-actions">
                <button type="submit" className="btn" disabled={editBusy}>
                  Simpan
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={closeEdit}
                >
                  Tutup
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={verifyAndSave}>
              <p className="pf-note">
                Masukkan kode 6 digit yang dikirim lewat WhatsApp ke nomor HP
                barumu. Nomor baru hanya tersimpan setelah kodenya benar;
                nomor lama tetap berlaku bila kode salah atau kedaluwarsa.
              </p>
              <div className="field">
                <label htmlFor="pf-edit-code">Kode verifikasi (6 digit)</label>
                <input
                  id="pf-edit-code"
                  value={editCode}
                  onChange={(e) => setEditCode(e.target.value)}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                />
              </div>
              {editMsg && (
                <p
                  role="alert"
                  className={`auth-msg ${editMsgErr ? "auth-msg-error" : "auth-msg-info"}`}
                >
                  {editMsg}
                </p>
              )}
              <div className="pf-panel-actions">
                <button type="submit" className="btn" disabled={editBusy}>
                  Verifikasi &amp; simpan
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={editBusy}
                  onClick={resendEditCode}
                >
                  Kirim ulang kode
                </button>
              </div>
              <div className="pf-panel-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setEditStep(1);
                    setEditMsg("");
                  }}
                >
                  Kembali
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      <Section title="Preferensi">
        <Row icon="shield" label="Keamanan akun" href="/dashboard/keamanan" />
        <Row icon="wallet" label="Metode pembayaran" href="/dashboard/dompet" />
        <Row icon="pin" label="Alamat tersimpan" href="/dashboard/alamat" />
      </Section>

      <Section title="Aktivitas di Tinulung">
        <Row icon="history" label="Aktivitas" href="/dashboard/aktivitas" />
        <Row icon="tag" label="Promo & voucher" href="/dashboard/promo" />
      </Section>

      <Section title="Lebih banyak dari Tinulung">
        <Row icon="motor" label="Gabung jadi Mitra Driver" href="/driver" />
        <Row icon="users" label="Ajak teman pakai Tinulung" soon />
      </Section>

      <Section title="Lainnya">
        <Row icon="help" label="Bantuan & laporan" href="/tanya-jawab" />
        <Row icon="receipt" label="Ketentuan layanan" href="/ketentuan-layanan" />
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
