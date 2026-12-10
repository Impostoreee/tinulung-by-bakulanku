"use client";
import { useEffect, useRef } from "react";
import { useLanguage } from "./LanguageProvider";

// 6 kotak digit OTP terpisah (10 Des 2026, Andrea): layar "Masukkan
// kode OTP" dulu satu kotak panjang berisi placeholder 6 titik —
// diganti 6 kotak seperti layar OTP Gojek. Ketik digit -> pindah ke
// kotak berikut; Backspace di kotak kosong -> hapus digit sebelumnya;
// tempel kode 6 digit / saran kode SMS -> terisi semua; digit tampil
// jelas (bukan titik tersembunyi). Dipakai di semua panel OTP: layar nomor HP,
// OTP login/daftar + reset di DashboardAuth, ganti nomor HP di
// Profil, reset kata sandi di Keamanan, dan masuk driver.
// `value`/`onChange` memakai string digit (maks 6) — sama seperti
// state kode yang sudah ada, jadi logika kirim/verifikasi OTP tidak
// berubah sama sekali.
export default function OtpBoxes({ value, onChange, disabled = false, autoFocus = false, idPrefix = "otp" }) {
  const { t } = useLanguage();
  const digits = (value || "").replace(/\D/g, "").slice(0, 6);
  const refs = useRef([]);

  useEffect(() => {
    if (autoFocus) refs.current[0]?.focus();
  }, [autoFocus]);

  function focusBox(i) {
    const el = refs.current[i];
    if (el) {
      el.focus();
      el.select();
    }
  }

  function handleChange(i, e) {
    const raw = e.target.value.replace(/\D/g, "");
    if (!raw) {
      // Kotak dikosongkan: hapus digit di posisi ini.
      onChange(digits.slice(0, i) + digits.slice(i + 1));
      return;
    }
    if (raw.length > 1 && raw[0] !== digits[i]) {
      // Tempel / isi otomatis (mis. saran kode SMS masuk ke kotak ini
      // sekaligus): isi mulai dari kotak ini sampai habis.
      const next = (digits.slice(0, i) + raw).slice(0, 6);
      onChange(next);
      focusBox(Math.min(i + raw.length, 5));
      return;
    }
    // Satu digit (atau ketik menimpa digit lama, yang diawali digit
    // lama): ambil digit terakhir.
    const d = raw.slice(-1);
    onChange((digits.slice(0, i) + d + digits.slice(i + 1)).slice(0, 6));
    if (i < 5) focusBox(i + 1);
  }

  function handleKeyDown(i, e) {
    if (e.key === "Backspace" && !digits[i]) {
      e.preventDefault();
      if (i > 0) {
        onChange(digits.slice(0, i - 1) + digits.slice(i));
        focusBox(i - 1);
      }
    } else if (e.key === "ArrowLeft" && i > 0) {
      e.preventDefault();
      focusBox(i - 1);
    } else if (e.key === "ArrowRight" && i < 5) {
      e.preventDefault();
      focusBox(i + 1);
    }
  }

  function handlePaste(e) {
    e.preventDefault();
    const pasted = (e.clipboardData?.getData("text") || "").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    const idx = Number(e.currentTarget.dataset.idx || 0);
    onChange((digits.slice(0, idx) + pasted).slice(0, 6));
    focusBox(Math.min(idx + pasted.length, 5));
  }

  return (
    <div className="otp-boxes" role="group" aria-label={t("auth.phone.otpLabel")}>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          id={`${idPrefix}-${i}`}
          data-idx={i}
          className={`otp-box${digits[i] ? " filled" : ""}`}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          autoCapitalize="off"
          autoCorrect="off"
          value={digits[i] || ""}
          disabled={disabled}
          aria-label={t("auth.otp.digitLabel").replace("{n}", String(i + 1))}
          onChange={(e) => handleChange(i, e)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={handlePaste}
          onFocus={(e) => e.target.select()}
        />
      ))}
    </div>
  );
}
