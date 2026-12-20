"use client";

import { createContext, useContext, useEffect, useId, useState } from "react";
import { motion, useReducedMotion } from "motion/react";

type Theme = "dark" | "light";

const ThemeContext = createContext<{
  theme: Theme;
  toggleTheme: () => void;
}>({
  theme: "dark",
  toggleTheme: () => {},
});

const STORAGE_KEY = "nekotunnel-theme";

const RAY_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315] as const;

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>("dark");

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    const initial: Theme =
      saved === "light" || saved === "dark"
        ? saved
        : window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    setTheme(initial);
    document.documentElement.classList.toggle("dark", initial === "dark");
  }, []);

  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem(STORAGE_KEY, next);
    document.documentElement.classList.toggle("dark", next === "dark");
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function ThemeToggle({
  compact = true,
  className = "",
}: {
  compact?: boolean;
  className?: string;
}) {
  const { theme, toggleTheme } = useContext(ThemeContext);
  const maskId = useId();
  const reduce = useReducedMotion() ?? false;
  const isDark = theme === "dark";

  const spring = reduce
    ? { duration: 0 }
    : ({ type: "spring", stiffness: 260, damping: 20, mass: 0.7 } as const);

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
      className={`group inline-flex h-9 min-w-9 cursor-pointer items-center justify-center gap-2 rounded-full border-0 bg-transparent p-0 text-sm font-medium outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring/60 active:scale-90 ${className}`}
      style={{ color: isDark ? "#fbbf24" : "#3f3f46" }}
    >
      <motion.svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        initial={false}
        animate={{ rotate: isDark ? 0 : -12 }}
        transition={spring}
        className="overflow-visible"
      >
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="24" height="24" fill="white" />
            <motion.circle
              initial={false}
              animate={{
                cx: isDark ? 26 : 16.5,
                cy: isDark ? -2 : 8,
                r: isDark ? 4.5 : 6.8,
              }}
              transition={spring}
              fill="black"
              stroke="none"
            />
          </mask>
        </defs>

        {/* Sun core / Moon crescent */}
        <motion.circle
          cx="12"
          cy="12"
          initial={false}
          animate={{ r: isDark ? 4.8 : 8.2 }}
          transition={spring}
          fill="currentColor"
          stroke="none"
          mask={`url(#${maskId})`}
        />

        {/* Static rotated <g> wrappers prevent motion CSS transforms from clobbering SVG rotate() */}
        {RAY_ANGLES.map((angle, idx) => (
          <g key={angle} transform={`rotate(${angle} 12 12)`}>
            <motion.line
              x1="12"
              x2="12"
              initial={false}
              animate={{
                y1: isDark ? 2.1 : 5.4,
                y2: isDark ? 4.5 : 5.4,
                opacity: isDark ? 1 : 0,
              }}
              transition={
                reduce
                  ? { duration: 0 }
                  : {
                      type: "spring",
                      stiffness: 320,
                      damping: 22,
                      delay: isDark ? idx * 0.015 : 0,
                    }
              }
            />
          </g>
        ))}
      </motion.svg>

      {!compact && (
        <span className="text-xs font-medium text-muted-foreground group-hover:text-foreground">
          {isDark ? "Light" : "Dark"}
        </span>
      )}
    </button>
  );
}
