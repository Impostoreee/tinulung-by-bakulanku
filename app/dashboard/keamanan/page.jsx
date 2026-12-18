"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession, getAccount, GOOGLE_CLIENT_ID } from "../../lib/dashboard";
import { apiFetch, fetchMySession, formatDateTime } from "../../lib/tinulung-api";
import ServiceIcon from "../../components/ServiceIcon";
import { useLogout } from "../../components/AuthMenu";
import { useLanguage } from "../../components/LanguageProvider";
import OtpBoxes from "../../components/OtpBoxes";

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

// Satu baris menu keamanan pola referensi: ubin ikon pastel +
// judul (+ subjudul) + chip status/chevron kanan. kind "soon" =
// fitur belum ada: chip "Segera", tidak bisa diketuk.
function Row({ icon, tone = "gray", label, sub, href, onClick, soon, expanded, status }) {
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
      {status ? <span className="ui-chip up-status">{status}</span> : null}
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

// Isi kartu putih "Tambah perlindungan akun" per langkah pertama yang
// belum selesai. Prioritas: nomor HP dulu (alur ganti kata sandi butuh
// nomor HP untuk kode OTP), lalu kata sandi, lalu Google.
const NEXT_STEP = {
  phone: { title: "dash.security.next.phone.title", desc: "dash.security.next.phone.desc" },
  password: { title: "dash.security.next.password.title", desc: "dash.security.next.password.desc" },
  google: { title: "dash.security.next.google.title", desc: "dash.security.next.google.desc" },
};

export default function DashboardKeamanan() {
  const { lang, t } = useLanguage();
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
    fetchMySession(true).then((u) => { // keamanan: cek sesi segar, bukan cache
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
    setGoogleMsg(t("dash.security.google.connecting"));
    setGoogleMsgErr(false);
    const r = await apiFetch("/auth/google/link", {
      method: "POST",
      body: { id_token: res.credential || "" },
    });
    if (!r.ok) {
      // Pesan error server (mis. email Google berbeda / sudah tertaut
      // ke akun lain) ditampilkan apa adanya.
      setGoogleMsg(r.error || t("dash.security.google.connectFailed"), true);
      return;
    }
    setGoogleMsg(t("dash.security.google.connectedOk"));
    setGoogleMsgErr(false);
    await loadSecurity();
  }

  // Inisialisasi Google Identity Services — pola DashboardAuth: skrip
  // dimuat sekali, init diulang sampai `accounts.id` siap, tombol GIS
  // di-render ke wadah di seksi "Akun terhubung"; bila tetap tidak
  // ter-render, tampil tombol fallback yang memanggil prompt().
  const securityKnown = Boolean(security) || securityError;
  const googleLinked = Boolean(security?.google_linked);
  useEffect(() => {
    if (!securityKnown || googleLinked) return undefined;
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
  }, [securityKnown, googleLinked]);

  // Fallback / tombol di kartu skor: buka pemilih akun Google (One Tap
  // prompt) dengan callback yang sama seperti tombol GIS.
  function connectGoogle() {
    setGoogleMsg(t("dash.security.google.opening"));
    setGoogleMsgErr(false);
    try {
      const g = window.google?.accounts?.id;
      if (!g) {
        setGoogleMsg(t("dash.security.google.btnUnavailable"), true);
        return;
      }
      if (!googleInitDone.current) {
        g.initialize({ client_id: GOOGLE_CLIENT_ID, callback: handleGoogleCredential });
        googleInitDone.current = true;
      }
      g.prompt();
    } catch {
      setGoogleMsg(t("dash.security.google.btnUnavailableShort"), true);
    }
  }

  if (!session) return <p>{t("dash.security.loading")}</p>;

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
      ? t("dash.security.score.max")
      : doneCount === 2
        ? t("dash.security.score.one")
        : doneCount === 1
          ? t("dash.security.score.two")
          : t("dash.security.score.three");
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
    pwSay(t("dash.security.pw.requesting"));
    const r = await apiFetch("/auth/password-reset/request", {
      method: "POST",
      body: { identifier: resetIdentifier },
    });
    setPwBusy(false);
    if (!r.ok) {
      pwSay(r.error || t("dash.security.pw.requestFailed"), true);
      return;
    }
    setPwStep(2);
    pwSay(t("dash.security.pw.codeSent"));
  }

  async function verifyResetCode(e) {
    e.preventDefault();
    if (pwCode.replace(/\D/g, "").length !== 6) {
      pwSay(t("dash.security.pw.codeShort"), true);
      return;
    }
    setPwBusy(true);
    pwSay(t("dash.security.pw.checking"));
    const r = await apiFetch("/auth/password-reset/verify", {
      method: "POST",
      body: { identifier: resetIdentifier, code: pwCode },
    });
    setPwBusy(false);
    if (!r.ok || !r.data?.reset_token) {
      pwSay(r.error || t("dash.security.pw.codeWrong"), true);
      return;
    }
    setPwToken(r.data.reset_token);
    setPwStep(3);
    pwSay(t("dash.security.pw.codeOk"));
  }

  async function confirmReset(e) {
    e.preventDefault();
    if (pwNew.length < 8) {
      pwSay(t("dash.security.pw.tooShort"), true);
      return;
    }
    if (!/[A-Za-z]/.test(pwNew) || !/\d/.test(pwNew)) {
      pwSay(t("dash.security.pw.needLetterDigit"), true);
      return;
    }
    if (pwNew !== pwNewConfirm) {
      pwSay(t("dash.security.pw.mismatch"), true);
      return;
    }
    setPwBusy(true);
    pwSay(t("dash.security.pw.changing"));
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
      pwSay(r.error || t("dash.security.pw.confirmFailed"), true);
      return;
    }
    setPwDone(true);
    pwSay(t("dash.security.pw.changed"));
  }

  // Selesai ubah kata sandi: server mencabut semua sesi lama, jadi
  // masuk lagi dengan kata sandi baru.
  function backToLogin() {
    logout();
  }

  function sessionStatus(s) {
    if (s.revoked) return t("dash.security.session.revoked");
    if (s.expires_at && new Date(s.expires_at).getTime() < Date.now()) return t("dash.security.session.expired");
    return null;
  }

  return (
    <div className="pf-page">
      {/* Kepala datar monokrom, tombol kembali ke Profil. */}
      <div className="sec-hero">
        <Link href="/dashboard/profil" className="sec-back" aria-label={t("dash.security.back")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="pf-title">{t("dash.security.title")}</h1>
      </div>

      {/* Kartu skor datar, ring progres tinta dari data asli. */}
      <div className="ui-card sec-score">
        {securityError ? (
          <p className="sec-score-error">{t("dash.security.scoreError")}</p>
        ) : !security ? (
          <p className="sec-score-error">{t("dash.security.scoreLoading")}</p>
        ) : (
          <>
            <div className="sec-score-row">
              <svg
                className="sec-ring"
                width="132"
                height="132"
                viewBox="0 0 132 132"
                role="img"
                aria-label={t("dash.security.scoreAria").replace("{pct}", String(pct))}
              >
                <circle cx="66" cy="66" r={RING_R} fill="none" stroke="rgba(127,127,127,0.35)" strokeWidth="10" />
                <circle
                  cx="66"
                  cy="66"
                  r={RING_R}
                  fill="none"
                  stroke="currentColor"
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
                  {t("dash.security.score.steps").replace("{done}", String(doneCount))}
                </span>
              </div>
            </div>
            {/* Kartu putih "Tambah perlindungan akun": langkah pertama
                yang belum selesai. Bila 3/3, kartu ini tidak tampil. */}
            {nextStep && (
              <div className="sec-next">
                <strong>{t(NEXT_STEP[nextStep.key].title)}</strong>
                <p>{t(NEXT_STEP[nextStep.key].desc)}</p>
                {nextStep.key === "phone" && (
                  <Link href="/dashboard/profil?edit=1" className="ui-cta">
                    <span className="ui-cta-main">
                      <span className="ui-cta-label">{t("dash.security.next.phone.title")}</span>
                    </span>
                    <span className="ui-cta-arrow" aria-hidden="true">
                      <ServiceIcon name="chevron" size={20} />
                    </span>
                  </Link>
                )}
                {nextStep.key === "password" && (
                  <Cta type="button" onClick={goPassword}>
                    {t("dash.security.row.changePassword")}
                  </Cta>
                )}
                {nextStep.key === "google" && (
                  <Cta type="button" onClick={connectGoogle}>
                    {t("dash.security.next.google.title")}
                  </Cta>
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
        <Section title={t("dash.security.section.protection")}>
          <Row
            icon="lock"
            tone="blue"
            label={t("dash.security.row.changePassword")}
            sub={t("dash.security.row.changePassword.sub")}
            onClick={() => (pwOpen ? closePw() : setPwOpen(true))}
            expanded={pwOpen}
          />
          {pwOpen && (
            <div className="up-inline up-form">
              {!pwDone ? (
                <>
                  <p className="up-inline-text">
                    {t("dash.security.pw.text").replace("{phone}", phone ? ` (${phone})` : "")}
                  </p>
                  {!phone && (
                    <p className="up-note">
                      {t("dash.security.pw.noPhone")}
                    </p>
                  )}
                  {pwStep === 1 && (
                    <Cta type="button" disabled={pwBusy || !phone} onClick={requestResetCode}>
                      {t("dash.security.pw.sendCode")}
                    </Cta>
                  )}
                  {pwStep === 2 && (
                    <form onSubmit={verifyResetCode}>
                      <div className="field">
                        <label htmlFor="kb-reset-code-0">{t("dash.security.pw.codeLabel")}</label>
                        <OtpBoxes idPrefix="kb-reset-code" value={pwCode} onChange={setPwCode} disabled={pwBusy} autoFocus />
                      </div>
                      <Cta disabled={pwBusy}>{t("dash.security.pw.checkCode")}</Cta>
                    </form>
                  )}
                  {pwStep === 3 && (
                    <form onSubmit={confirmReset}>
                      <div className="field">
                        <label htmlFor="kb-new-pw">{t("dash.security.pw.newLabel")}</label>
                        <input
                          className="ui-field"
                          id="kb-new-pw"
                          type="password"
                          value={pwNew}
                          onChange={(e) => setPwNew(e.target.value)}
                          autoComplete="new-password"
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="kb-new-pw2">{t("dash.security.pw.confirmLabel")}</label>
                        <input
                          className="ui-field"
                          id="kb-new-pw2"
                          type="password"
                          value={pwNewConfirm}
                          onChange={(e) => setPwNewConfirm(e.target.value)}
                          autoComplete="new-password"
                        />
                      </div>
                      <p className="up-note">{t("dash.security.pw.rule")}</p>
                      <Cta disabled={pwBusy}>{t("dash.security.pw.change")}</Cta>
                    </form>
                  )}
                  {pwMsg && (
                    <p role="alert" className={`auth-msg ${pwMsgErr ? "auth-msg-error" : "auth-msg-info"}`}>
                      {pwMsg}
                    </p>
                  )}
                  <div className="up-actions">
                    <button type="button" className="up-ghost" onClick={closePw}>
                      {t("dash.common.close")}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {pwMsg && (
                    <p role="alert" className="auth-msg auth-msg-info">
                      {pwMsg}
                    </p>
                  )}
                  <p className="up-inline-text">
                    {t("dash.security.pw.doneText")}
                  </p>
                  <Cta type="button" onClick={backToLogin}>
                    {t("dash.security.pw.signInAgain")}
                  </Cta>
                </>
              )}
            </div>
          )}
          <Row icon="mail" tone="sky" label={t("dash.security.row.changeEmail")} sub={email || undefined} soon />
          <Row icon="shield" tone="violet" label={t("dash.security.row.twoFactor")} sub={t("dash.security.row.twoFactor.sub")} soon />
        </Section>
      </div>

      <Section title={t("dash.security.section.other")}>
        <div className="ui-row up-session-row" aria-disabled={sessionsKind === "soon" || undefined}>
          <span className="ui-tile ui-tile--gray" aria-hidden="true">
            <ServiceIcon name="history" size={22} />
          </span>
          <span className="ui-row-main">
            <span className="ui-row-title">{t("dash.security.row.loginHistory")}</span>
          </span>
          {sessionsKind === "soon" && (
            <span className="ui-chip up-soon">{t("dash.common.soon")}</span>
          )}
        </div>
        {sessionsKind === "loading" && (
          <p className="sec-note">{t("dash.security.history.loading")}</p>
        )}
        {sessionsKind === "error" && (
          <p className="sec-note">{t("dash.security.history.error")}</p>
        )}
        {sessionsKind === "empty" && (
          <p className="sec-note">{t("dash.security.history.empty")}</p>
        )}
        {sessionsKind === "ok" &&
          sessions.map((s) => {
            const status = sessionStatus(s);
            return (
              <div className="ui-row up-session-row" key={s.id || `${s.device}-${s.created_at}`}>
                <span className="ui-tile ui-tile--blue" aria-hidden="true">
                  <ServiceIcon name="smartphone" size={22} />
                </span>
                <span className="ui-row-main">
                  <span className="ui-row-title">{s.device || t("dash.security.session.unknown")}</span>
                  <span className="ui-row-sub">
                    {t("dash.security.session.signedIn").replace("{time}", formatDateTime(s.created_at, lang))}
                  </span>
                  {s.last_used_at && (
                    <span className="ui-row-sub">
                      {t("dash.security.session.lastActive").replace("{time}", formatDateTime(s.last_used_at, lang))}
                    </span>
                  )}
                </span>
                {s.is_current && (
                  <span className="ui-chip up-status up-status--ok">{t("dash.security.session.current")}</span>
                )}
                {status && <span className="ui-chip up-status">{status}</span>}
              </div>
            );
          })}
      </Section>

      <Section title={t("dash.security.section.linked")}>
        <div className="ui-row up-session-row">
          <span className="ui-tile ui-tile--peach" aria-hidden="true">
            <ServiceIcon name="user" size={22} />
          </span>
          <span className="ui-row-main">
            <span className="ui-row-title">Google</span>
          </span>
          {!securityKnown ? (
            <span className="ui-chip up-status" aria-busy="true">{t("dash.security.checking")}</span>
          ) : googleLinked ? (
            <span className="ui-chip up-status up-status--ok">{t("dash.security.google.connected")}</span>
          ) : (
            <span className="ui-chip up-status">{t("dash.security.google.notConnected")}</span>
          )}
        </div>
        <div className="up-account">
          <p className="up-inline-text">
            {!securityKnown
              ? t("dash.security.loading")
              : googleLinked
                ? t("dash.security.google.connectedText").replace("{email}", email)
                : t("dash.security.google.text")}
          </p>
          {securityKnown && !googleLinked && (
            <>
              <div ref={googleBtn} className="sec-google-btn" />
              {!googleReady && !googleFailed && (
                <p className="up-note">{t("dash.security.google.loadingBtn")}</p>
              )}
              {googleFailed && (
                <button type="button" className="up-ghost" onClick={connectGoogle}>
                  {t("dash.security.next.google.title")}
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
        <div className="ui-row up-session-row">
          <span className="ui-tile ui-tile--teal" aria-hidden="true">
            <ServiceIcon name="smartphone" size={22} />
          </span>
          <span className="ui-row-main">
            <span className="ui-row-title">{t("dash.security.phone.label")}</span>
            <span className="ui-row-sub">{phone ? phone : securityKnown ? t("dash.security.phone.none") : t("dash.security.checking")}</span>
          </span>
          {phone ? (
            <span className="ui-chip up-status up-status--ok">{t("dash.security.phone.registered")}</span>
          ) : !securityKnown ? (
            <span className="ui-chip up-status" aria-busy="true">{t("dash.security.checking")}</span>
          ) : (
            <span className="ui-chip up-status">{t("dash.security.phone.notRegistered")}</span>
          )}
        </div>
        {securityKnown && !phone && (
          <div className="up-account">
            <Link href="/dashboard/profil?edit=1" className="up-ghost">
              {t("dash.security.phone.add")}
            </Link>
          </div>
        )}
      </Section>
    </div>
  );
}
