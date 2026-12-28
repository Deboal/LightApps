// ui.jsx — the few pieces every panel shares.
import React from "react";

export const panel = {
  background: "var(--panel)",
  border: "1px solid var(--line)",
  borderRadius: 12,
};

export function Button({ children, onClick, tone, disabled, style, ...rest }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      {...rest}
      style={{
        ...panel,
        background: tone === "accent" ? "var(--accent)" : "var(--panel)",
        borderColor: tone === "accent" ? "var(--accent)" : "var(--line)",
        padding: "10px 14px",
        fontSize: 14,
        fontWeight: 600,
        opacity: disabled ? 0.5 : 1,
        cursor: disabled ? "default" : "pointer",
        ...style,
      }}
    >
      {children}
    </button>
  );
}

/** A dialog over the game: scrolls inside itself, closes on the backdrop. */
export function Sheet({ title, onClose, wide = 460, children }) {
  return (
    <div
      onClick={(e) => e.target === e.currentTarget && onClose()}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.7)", display: "flex", alignItems: "center", justifyContent: "center", padding: 12, zIndex: 10 }}
    >
      <div role="dialog" aria-label={title} style={{ ...panel, padding: 16, maxWidth: wide, width: "100%", maxHeight: "92dvh", overflowY: "auto", boxSizing: "border-box", colorScheme: "dark" }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18, flex: 1 }}>{title}</h2>
          <Button onClick={onClose} style={{ padding: "8px 14px", fontSize: 13 }}>Close</Button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** A row of choices where one is on. */
export function Tabs({ options, value, onChange }) {
  return (
    <div role="tablist" style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
      {options.map(([key, label]) => (
        <button
          key={key} role="tab" aria-selected={value === key} onClick={() => onChange(key)}
          style={{
            ...panel, padding: "9px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer",
            background: value === key ? "var(--accent)" : "transparent",
            borderColor: value === key ? "var(--accent)" : "var(--line)",
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
