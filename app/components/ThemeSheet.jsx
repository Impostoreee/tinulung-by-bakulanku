"use client";

import { useTheme } from "./ThemeProvider";
import { useLanguage } from "./LanguageProvider";

// Bottom sheet pilih tema — mengikuti pola LanguageSheet
// (.qo-overlay/.qo-dialog di app/globals.css; gaya .lg-* di
// app/features.css). Tanpa emoji. (Tema terang/malam, 11 Des 2026)
export function ThemeSheet({ open, onClose }) {
  const { theme, setTheme } = useTheme();
  const { t } = useLanguage();

  if (!open) return null;

  const choose = (value) => {
    setTheme(value);
    if (onClose) onClose();
  };

  const options = [
    { value: "light", label: t("dash.theme.light") },
    { value: "dark", label: t("dash.theme.dark") },
  ];

  return (
    <div className="qo-overlay" onClick={onClose} role="presentation">
      <div
        className="qo-dialog lg-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("dash.profile.theme")}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="qo-dialog-x" onClick={onClose} aria-label="Tutup">
          ✕
        </button>
        <h2 className="lg-title">{t("dash.profile.theme")}</h2>
        <div className="lg-list">
          {options.map((opt) => {
            const active = theme === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                className={`lg-row${active ? " lg-row-active" : ""}`}
                aria-pressed={active}
                onClick={() => choose(opt.value)}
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

export default ThemeSheet;
