import { useEffect, useState } from "react";
import { APP_NAME } from "../config";
import "./theme.css";

// Media queries are fixed for the lifetime of each component.
export function useMediaQuery(query) {
  const [media] = useState(() => window.matchMedia(query));
  const [matches, setMatches] = useState(media.matches);
  useEffect(() => {
    const sync = () => setMatches(media.matches);
    media.addEventListener("change", sync);
    sync();
    return () => media.removeEventListener("change", sync);
  }, [media]);
  return matches;
}

export function V3Surface({ theme, children }) {
  const dark = useMediaQuery("(prefers-color-scheme: dark)");
  return (
    <div className="v3" data-theme={theme ?? (dark ? "dark" : "light")}>
      {children}
    </div>
  );
}

export function Brand() {
  return (
    <div className="v3-brand">
      <svg aria-hidden="true" viewBox="0 0 50 29" fill="currentColor">
        <path d="M10 8Q16 -2 28 2T50 2Q45 11 32 8T10 8M5 18Q11 8 24 12T46 12Q40 21 28 18T5 18M0 28Q6 18 20 22T42 22Q36 31 24 28T0 28" />
      </svg>
      {APP_NAME}
    </div>
  );
}

function Icon({ children }) {
  return (
    <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

export function ArrowUpRight() {
  return <Icon><path d="M7 7h10v10" /><path d="M7 17 17 7" /></Icon>;
}

export function Fingerprint() {
  return (
    <Icon>
      <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
      <path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
      <path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
      <path d="M2 12a10 10 0 0 1 18-6" />
      <path d="M2 16h.01" />
      <path d="M21.8 16c.2-2 .131-5.354 0-6" />
      <path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" />
      <path d="M8.65 22c.21-.66.45-1.32.57-2" />
      <path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
    </Icon>
  );
}

export function Button({ variant = "primary", children, ...props }) {
  return <button type="button" className={`v3-button v3-${variant}`} {...props}>{children}</button>;
}
