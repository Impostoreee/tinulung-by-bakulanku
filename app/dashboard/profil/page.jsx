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
// Baris ber-badge "Segera" (Promo & voucher, Ajak teman) memang belum
// ada fiturnya — tidak bisa diketuk. Baris "Alamat tersimpan" menaut
// ke /dashboard/alamat (10 Des 2026).
// Baris "Keamanan akun" menaut ke /dashboard/keamanan (alur reset kata
// sandi pindah ke sana, 10 Des 2026).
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
    setEditOpen(true);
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
        <Row icon="shield" label="Keamanan akun" href="/dashboard/keamanan" />
        <Row icon="wallet" label="Metode pembayaran" href="/dashboard/dompet" />
        <Row icon="pin" label="Alamat tersimpan" href="/dashboard/alamat" />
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
