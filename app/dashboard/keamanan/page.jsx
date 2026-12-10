"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession, getAccount, GOOGLE_CLIENT_ID } from "../../lib/dashboard";
import { apiFetch, fetchMySession, formatDateTime } from "../../lib/tinulung-api";
import ServiceIcon from "../../components/ServiceIcon";
import { useLogout } from "../../components/AuthMenu";

// Halaman Keamanan akun pelanggan — meniru POLA tata letak & alur
// halaman "Keamanan akun" Gojek (kartu skor + baris perlindungan +
// riwayat masuk + akun terhubung), identitas biru Tinulung, tanpa
// merek/warna/teks/logo/aset Gojek. Skor dihitung dari data ASLI
// (GET /auth/security): nomor HP terdaftar + kata sandi terpasang +
// akun Google terhubung — selesai/3. Tidak ada janji perlindungan,
// lokasi, atau IP: datanya memang tidak ada.
// Alur ganti kata sandi DIPINDAH dari halaman Profil (reset via OTP
// WhatsApp, migrasi 007) — pemanggilan apiFetch sama persis.
// Baris "Segera" (Ganti email, keamanan 2-lapis) belum ada endpointnya
// — tidak bisa diketuk, tanpa toggle palsu. Verifikasi wajah / Face ID
// / Perangkat terpercaya sengaja TIDAK dibuat.
// Kontrak endpoint baru (dibuat paralel backend, 10 Des 2026 —
// BELUM terverifikasi live saat halaman ini ditulis):
//   GET /auth/security -> { has_password, google_linked, phone,
//     phone_verified, email_verified }
//   GET /auth/sessions -> { sessions: [{ id, device, created_at,
//     last_used_at, expires_at, revoked, is_current }] }
//   POST /auth/google/link { id_token } -> { linked: true,
//     google_email } atau error 400/409.

const RING_R = 56;
const RING_C = 2 * Math.PI * RING_R;

// Satu baris menu keamanan: ikon + label + chevron (pola Gojek).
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

// Isi kartu putih "Tambah perlindungan akun" per langkah pertama yang
// belum selesai. Prioritas: nomor HP dulu (alur ganti kata sandi butuh
// nomor HP untuk kode OTP), lalu kata sandi, lalu Google.
const NEXT_STEP = {
  phone: {
    title: "Tambah nomor HP",
    desc: "Nomor HP dipakai untuk mengirim kode keamanan lewat WhatsApp — termasuk kode saat ganti kata sandi.",
  },
  password: {
    title: "Pasang kata sandi",
    desc: "Kata sandi melindungi akunmu saat masuk dengan email.",
  },
  google: {
    title: "Hubungkan akun Google",
    desc: "Masuk lebih cepat dengan akun Google-mu.",
  },
};

export default function DashboardKeamanan() {
  const router = useRouter();
  const logout = useLogout();
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [security, setSecurity] = useState(null);
  const [securityError, setSecurityError] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [sessionsKind, setSessionsKind] = useState("loading"); // loading | ok | empty | error | soon

  // Alur ganti kata sandi (dipindah dari halaman Profil, migrasi 007).
  const [pwOpen, setPwOpen] = useState(false);
  const [pwStep, setPwStep] = useState(1);
  const [pwCode, setPwCode] = useState("");
  const [pwToken, setPwToken] = useState("");
  const [pwNew, setPwNew] = useState("");
  const [pwNewConfirm, setPwNewConfirm] = useState("");
  const [pwMsg, setPwMsg] = useState("");
  const [pwMsgErr, setPwMsgErr] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwDone, setPwDone] = useState(false);
  const pwRef = useRef(null);

  // Hubungkan akun Google (pola GSI DashboardAuth: skrip dimuat sekali,
  // tombol GIS di-render bila bisa, fallback One Tap prompt).
  const [googleMsg, setGoogleMsg] = useState("");
  const [googleMsgErr, setGoogleMsgErr] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [googleFailed, setGoogleFailed] = useState(false);
  const googleBtn = useRef(null);
  const googleInitDone = useRef(false);

  async function loadSecurity() {
    const r = await apiFetch("/auth/security");
    if (!r.ok) {
      setSecurity(null);
      setSecurityError(true);
      return;
    }
    setSecurity(r.data || {});
    setSecurityError(false);
  }

  async function loadSessions() {
    const r = await apiFetch("/auth/sessions");
    if (!r.ok) {
      // Endpoint belum tersedia (404/503): tampilkan "Segera", bukan
      // daftar kosong palsu. Gagal lain: "belum bisa dimuat".
      if (r.status === 404 || r.status === 503) setSessionsKind("soon");
      else setSessionsKind("error");
      setSessions([]);
      return;
    }
    const list = Array.isArray(r.data?.sessions) ? r.data.sessions : [];
    setSessions(list);
    setSessionsKind(list.length ? "ok" : "empty");
  }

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
    let cancelled = false;
    fetchMySession().then((u) => {
      if (cancelled || !u) return;
      setUser({
        name: u.name || acc?.name || s.name || "",
        email: u.email || s.email || "",
        phone: u.phone || acc?.hp || "",
      });
    });
    loadSecurity();
    loadSessions();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  // Callback Google bersama — dipakai tombol GIS maupun prompt fallback:
  // id_token diverifikasi server (POST /auth/google/link), lalu fakta
  // keamanan dimuat ulang supaya skor naik.
  async function handleGoogleCredential(res) {
    setGoogleMsg("Menghubungkan akun Google…");
    setGoogleMsgErr(false);
    const r = await apiFetch("/auth/google/link", {
      method: "POST",
      body: { id_token: res.credential || "" },
    });
    if (!r.ok) {
      // Pesan error server (mis. email Google berbeda / sudah tertaut
      // ke akun lain) ditampilkan apa adanya.
      setGoogleMsg(r.error || "Gagal menghubungkan akun Google.", true);
      return;
    }
    setGoogleMsg("Akun Google berhasil terhubung.");
    setGoogleMsgErr(false);
    await loadSecurity();
  }

  // Inisialisasi Google Identity Services — pola DashboardAuth: skrip
  // dimuat sekali, init diulang sampai `accounts.id` siap, tombol GIS
  // di-render ke wadah di seksi "Akun terhubung"; bila tetap tidak
  // ter-render, tampil tombol fallback yang memanggil prompt().
  useEffect(() => {
    let cancelled = false;
    let timer = null;
    function initGis() {
      if (cancelled || googleInitDone.current) return googleInitDone.current;
      const g = window.google?.accounts?.id;
      if (!g || !googleBtn.current) return false;
      try {
        g.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: handleGoogleCredential,
        });
        g.renderButton(googleBtn.current, {
          theme: "outline",
          size: "large",
          width: 320,
          text: "continue_with",
        });
        googleInitDone.current = true;
        setGoogleReady(true);
        setGoogleFailed(false);
        return true;
      } catch {
        return false;
      }
    }
    if (!document.querySelector('script[src="https://accounts.google.com/gsi/client"]')) {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.defer = true;
      document.head.appendChild(s);
    }
    const started = Date.now();
    timer = setInterval(() => {
      if (cancelled) return;
      if (initGis()) {
        clearInterval(timer);
        return;
      }
      if (Date.now() - started > 4000) {
        clearInterval(timer);
        if (!googleInitDone.current) {
          setGoogleFailed(true);
        }
      }
    }, 150);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fallback / tombol di kartu skor: buka pemilih akun Google (One Tap
  // prompt) dengan callback yang sama seperti tombol GIS.
  function connectGoogle() {
    setGoogleMsg("Membuka pilihan akun Google…");
    setGoogleMsgErr(false);
    try {
      const g = window.google?.accounts?.id;
      if (!g) {
        setGoogleMsg("Tombol Google belum bisa dimuat. Periksa koneksi lalu coba lagi.", true);
        return;
      }
      if (!googleInitDone.current) {
        g.initialize({ client_id: GOOGLE_CLIENT_ID, callback: handleGoogleCredential });
        googleInitDone.current = true;
      }
      g.prompt();
    } catch {
      setGoogleMsg("Tombol Google belum bisa dimuat. Coba lagi.", true);
    }
  }

  if (!session) return <p>Memuat keamanan akun…</p>;

  const email = user?.email || session.email || "";
  const phone = security?.phone || user?.phone || "";
  // Kode reset dikirim lewat WhatsApp ke nomor HP yang terdaftar di
  // akun ini — akun tanpa nomor HP tidak bisa reset lewat jalur ini.
  const resetIdentifier = phone || "";

  // ---- Skor keamanan (data ASLI, 3 langkah yang bisa dicek) ----
  // Urutan langkah di sini = prioritas kartu putih: HP dulu, lalu kata
  // sandi, lalu Google.
  const steps = security
    ? [
        { key: "phone", done: Boolean(security.phone) },
        { key: "password", done: Boolean(security.has_password) },
        { key: "google", done: Boolean(security.google_linked) },
      ]
    : null;
  const doneCount = steps ? steps.filter((s) => s.done).length : 0;
  const pct = Math.round((doneCount / 3) * 100);
  const scoreLine =
    doneCount === 3
      ? "Akunmu sudah aman maksimal."
      : doneCount === 2
        ? "Satu langkah lagi untuk akun aman maksimal!"
        : doneCount === 1
          ? "Dua langkah lagi untuk akun aman maksimal!"
          : "Tiga langkah lagi untuk akun aman maksimal!";
  const nextStep = steps ? steps.find((s) => !s.done) : null;

  function goPassword() {
    setPwOpen(true);
    setTimeout(() => pwRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  // ---- Alur ganti kata sandi (sama persis seperti di halaman Profil) ----
  function pwSay(msg, isErr = false) {
    setPwMsg(msg);
    setPwMsgErr(isErr);
  }

  function closePw() {
    setPwOpen(false);
    setPwStep(1);
    setPwCode("");
    setPwToken("");
    setPwNew("");
    setPwNewConfirm("");
    setPwMsg("");
    setPwDone(false);
  }

  async function requestResetCode() {
    if (!resetIdentifier) return;
    setPwBusy(true);
    pwSay("Meminta kode reset…");
    const r = await apiFetch("/auth/password-reset/request", {
      method: "POST",
      body: { identifier: resetIdentifier },
    });
    setPwBusy(false);
    if (!r.ok) {
      pwSay(r.error || "Gagal meminta kode reset. Coba lagi.", true);
      return;
    }
    setPwStep(2);
    pwSay("Kode reset dikirim lewat WhatsApp. Berlaku 5 menit.");
  }

  async function verifyResetCode(e) {
    e.preventDefault();
    if (pwCode.replace(/\D/g, "").length !== 6) {
      pwSay("Kode reset 6 digit.", true);
      return;
    }
    setPwBusy(true);
    pwSay("Memeriksa kode reset…");
    const r = await apiFetch("/auth/password-reset/verify", {
      method: "POST",
      body: { identifier: resetIdentifier, code: pwCode },
    });
    setPwBusy(false);
    if (!r.ok || !r.data?.reset_token) {
      pwSay(r.error || "Kode reset salah atau sudah kedaluwarsa.", true);
      return;
    }
    setPwToken(r.data.reset_token);
    setPwStep(3);
    pwSay("Kode benar. Masukkan kata sandi baru.");
  }

  async function confirmReset(e) {
    e.preventDefault();
    if (pwNew.length < 8) {
      pwSay("Kata sandi baru minimal 8 karakter.", true);
      return;
    }
    if (!/[A-Za-z]/.test(pwNew) || !/\d/.test(pwNew)) {
      pwSay("Kata sandi baru harus ada huruf dan angka.", true);
      return;
    }
    if (pwNew !== pwNewConfirm) {
      pwSay("Konfirmasi kata sandi tidak cocok.", true);
      return;
    }
    setPwBusy(true);
    pwSay("Mengubah kata sandi…");
    const r = await apiFetch("/auth/password-reset/confirm", {
      method: "POST",
      body: {
        reset_token: pwToken,
        password: pwNew,
        password_confirm: pwNewConfirm,
      },
    });
    setPwBusy(false);
    if (!r.ok) {
      pwSay(r.error || "Gagal mengubah kata sandi. Coba lagi.", true);
      return;
    }
    setPwDone(true);
    pwSay("Kata sandi berhasil diubah.");
  }

  // Selesai ubah kata sandi: server mencabut semua sesi lama, jadi
  // masuk lagi dengan kata sandi baru.
  function backToLogin() {
    logout();
  }

  function sessionStatus(s) {
    if (s.revoked) return "Dicabut";
    if (s.expires_at && new Date(s.expires_at).getTime() < Date.now()) return "Kedaluwarsa";
    return null;
  }

  return (
    <div className="pf-page">
      {/* Hero gradasi biru (pola header Profil), tombol kembali ke Profil. */}
      <div className="sec-hero">
        <Link href="/dashboard/profil" className="sec-back">
          <ServiceIcon name="back" size={20} />
          Profil
        </Link>
        <h1 className="pf-title">Keamanan akun</h1>
      </div>

      {/* Kartu skor — gradasi biru, ring progres dari data asli. */}
      <div className="card sec-score">
        {securityError ? (
          <p className="sec-score-error">Skor keamanan belum bisa dimuat.</p>
        ) : !security ? (
          <p className="sec-score-error">Memuat skor keamanan…</p>
        ) : (
          <>
            <div className="sec-score-row">
              <svg
                className="sec-ring"
                width="132"
                height="132"
                viewBox="0 0 132 132"
                role="img"
                aria-label={`Skor keamanan ${pct} persen`}
              >
                <circle cx="66" cy="66" r={RING_R} fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="10" />
                <circle
                  cx="66"
                  cy="66"
                  r={RING_R}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={RING_C}
                  strokeDashoffset={RING_C * (1 - pct / 100)}
                  transform="rotate(-90 66 66)"
                />
                <text x="66" y="72" textAnchor="middle">
                  {pct}%
                </text>
              </svg>
              <div className="sec-score-text">
                <strong>{scoreLine}</strong>
                <span>
                  {doneCount} dari 3 langkah selesai
                </span>
              </div>
            </div>
            {/* Kartu putih "Tambah perlindungan akun": langkah pertama
                yang belum selesai. Bila 3/3, kartu ini tidak tampil. */}
            {nextStep && (
              <div className="sec-next">
                <strong>{NEXT_STEP[nextStep.key].title}</strong>
                <p>{NEXT_STEP[nextStep.key].desc}</p>
                {nextStep.key === "phone" && (
                  <Link href="/dashboard/profil?edit=1" className="btn">
                    Tambah nomor HP
                  </Link>
                )}
                {nextStep.key === "password" && (
                  <button type="button" className="btn" onClick={goPassword}>
                    Ganti kata sandi
                  </button>
                )}
                {nextStep.key === "google" && (
                  <button type="button" className="btn" onClick={connectGoogle}>
                    Hubungkan akun Google
                  </button>
                )}
                {nextStep.key === "google" && googleMsg && (
                  <p role="alert" className={`auth-msg ${googleMsgErr ? "auth-msg-error" : "auth-msg-info"}`}>
                    {googleMsg}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </div>

      <div ref={pwRef}>
        <Section title="Perlindungan akun">
          <Row
            icon="lock"
            label="Ganti kata sandi"
            onClick={() => (pwOpen ? closePw() : setPwOpen(true))}
            expanded={pwOpen}
          />
          {pwOpen && (
            <div className="pf-inline">
              {!pwDone ? (
                <>
                  <p className="pf-inline-text">
                    Ubah kata sandi lewat kode reset yang dikirim ke WhatsApp
                    nomor HP yang terdaftar di akun ini
                    {phone ? ` (${phone})` : ""}.
                  </p>
                  {!phone && (
                    <p className="pf-note">
                      Akun ini belum punya nomor HP terdaftar, jadi kode reset
                      tidak bisa dikirim. Lengkapi nomor HP dulu lewat Profil.
                    </p>
                  )}
                  {pwStep === 1 && (
                    <button
                      type="button"
                      className="btn"
                      disabled={pwBusy || !phone}
                      onClick={requestResetCode}
                    >
                      Kirim kode reset
                    </button>
                  )}
                  {pwStep === 2 && (
                    <form onSubmit={verifyResetCode}>
                      <div className="field">
                        <label htmlFor="kb-reset-code">Kode reset (6 digit)</label>
                        <input
                          id="kb-reset-code"
                          value={pwCode}
                          onChange={(e) => setPwCode(e.target.value)}
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          placeholder="123456"
                        />
                      </div>
                      <button type="button" className="btn" disabled={pwBusy}>
                        Periksa kode
                      </button>
                    </form>
                  )}
                  {pwStep === 3 && (
                    <form onSubmit={confirmReset}>
                      <div className="field">
                        <label htmlFor="kb-new-pw">Kata sandi baru</label>
                        <input
                          id="kb-new-pw"
                          type="password"
                          value={pwNew}
                          onChange={(e) => setPwNew(e.target.value)}
                          autoComplete="new-password"
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="kb-new-pw2">Konfirmasi kata sandi baru</label>
                        <input
                          id="kb-new-pw2"
                          type="password"
                          value={pwNewConfirm}
                          onChange={(e) => setPwNewConfirm(e.target.value)}
                          autoComplete="new-password"
                        />
                      </div>
                      <p className="pf-note">Minimal 8 karakter, ada huruf dan angka.</p>
                      <button type="button" className="btn" disabled={pwBusy}>
                        Ubah kata sandi
                      </button>
                    </form>
                  )}
                  {pwMsg && (
                    <p role="alert" className={`auth-msg ${pwMsgErr ? "auth-msg-error" : "auth-msg-info"}`}>
                      {pwMsg}
                    </p>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost pf-inline-close"
                    onClick={closePw}
                  >
                    Tutup
                  </button>
                </>
              ) : (
                <>
                  {pwMsg && (
                    <p role="alert" className="auth-msg auth-msg-info">
                      {pwMsg}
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
          <Row icon="mail" label="Ganti email" soon />
          <Row icon="shield" label="Aktifkan keamanan 2-lapis" soon />
        </Section>
      </div>

      <Section title="Fitur keamanan lainnya">
        <div className="pf-row pf-row-soon" aria-disabled="true">
          <span className="pf-row-icon" aria-hidden="true">
            <ServiceIcon name="history" size={22} />
          </span>
          <span className="pf-row-label">Riwayat masuk</span>
          {sessionsKind === "soon" && <span className="badge-soon">Segera</span>}
        </div>
        {sessionsKind === "loading" && (
          <p className="sec-note">Memuat riwayat masuk…</p>
        )}
        {sessionsKind === "error" && (
          <p className="sec-note">Riwayat masuk belum bisa dimuat.</p>
        )}
        {sessionsKind === "empty" && (
          <p className="sec-note">Belum ada riwayat masuk.</p>
        )}
        {sessionsKind === "ok" &&
          sessions.map((s) => {
            const status = sessionStatus(s);
            return (
              <div className="sec-session" key={s.id || `${s.device}-${s.created_at}`}>
                <div className="sec-session-main">
                  <strong>{s.device || "Perangkat tidak diketahui"}</strong>
                  <span>Masuk {formatDateTime(s.created_at)}</span>
                  {s.last_used_at && <span>Terakhir aktif {formatDateTime(s.last_used_at)}</span>}
                </div>
                {s.is_current && <span className="badge">Sesi ini</span>}
                {status && <span className="sec-status-pill">{status}</span>}
              </div>
            );
          })}
      </Section>

      <Section title="Akun terhubung">
        <div className="sec-account">
          <div className="sec-account-head">
            <span className="pf-row-icon" aria-hidden="true">
              <ServiceIcon name="user" size={22} />
            </span>
            <span className="pf-row-label">Google</span>
            {security?.google_linked ? (
              <span className="badge">Terhubung</span>
            ) : (
              <span className="sec-status-pill">Belum terhubung</span>
            )}
          </div>
          <p className="pf-inline-text">
            {security?.google_linked
              ? `Terhubung ke ${email}.`
              : "Hubungkan akun Google-mu supaya bisa masuk dengan Google."}
          </p>
          {!security?.google_linked && (
            <>
              <div ref={googleBtn} className="sec-google-btn" />
              {!googleReady && !googleFailed && (
                <p className="pf-note">Memuat tombol Google…</p>
              )}
              {googleFailed && (
                <button type="button" className="btn btn-ghost" onClick={connectGoogle}>
                  Hubungkan akun Google
                </button>
              )}
            </>
          )}
          {googleMsg && (
            <p role="alert" className={`auth-msg ${googleMsgErr ? "auth-msg-error" : "auth-msg-info"}`}>
              {googleMsg}
            </p>
          )}
        </div>
        <div className="sec-account">
          <div className="sec-account-head">
            <span className="pf-row-icon" aria-hidden="true">
              <ServiceIcon name="smartphone" size={22} />
            </span>
            <span className="pf-row-label">Nomor HP</span>
            {phone ? (
              <span className="badge">Terdaftar</span>
            ) : (
              <span className="sec-status-pill">Belum terdaftar</span>
            )}
          </div>
          <p className="pf-inline-text">
            {phone ? phone : "Belum ada nomor HP di akun ini."}
          </p>
          {!phone && (
            <Link href="/dashboard/profil?edit=1" className="btn btn-ghost">
              Tambah di Profil
            </Link>
          )}
        </div>
      </Section>
    </div>
  );
}
