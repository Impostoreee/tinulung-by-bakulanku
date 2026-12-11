"use client";

import { useLanguage } from "./LanguageProvider";
import { t } from "../lib/i18n";

// Bottom sheet pilih bahasa — mengikuti pola sheet yang sudah ada
// (.qo-overlay/.qo-dialog di app/globals.css; gaya .lg-* di
// app/features.css). Tanpa emoji. (i18n Tinulung, 10 Des 2026)
export function LanguageSheet({ open, onClose }) {
  const { lang, setLang } = useLanguage();

  if (!open) return null;

  const choose = (code) => {
    setLang(code);
    if (onClose) onClose();
  };

  const options = [
    { code: "id", label: "Bahasa Indonesia" },
    { code: "en", label: "English" },
  ];

  return (
    <div className="qo-overlay" onClick={onClose} role="presentation">
      <div
        className="qo-dialog lg-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Bahasa / Language"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="qo-dialog-x" onClick={onClose} aria-label={t(lang, "common.close")}>
          ✕
        </button>
        <h2 className="lg-title">Bahasa / Language</h2>
        <div className="lg-list">
          {options.map((opt) => {
            const active = lang === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                className={`lg-row${active ? " lg-row-active" : ""}`}
                aria-pressed={active}
                onClick={() => choose(opt.code)}
              >
                <span className="lg-row-label">{opt.label}</span>
                {active && (
                  <svg
                    className="lg-check"
                    viewBox="0 0 24 24"
                    width="20"
                    height="20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M20 6L9 17l-5-5" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default LanguageSheet;
