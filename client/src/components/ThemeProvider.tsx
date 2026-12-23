import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { MoonIcon, SunIcon } from "@heroicons/react/24/outline";
import { useLocation } from "wouter";
import {
  THEME_STORAGE_KEY,
  applyTheme,
  readInitialTheme,
  type Theme,
} from "@/lib/sketch/theme";

const ThemeContext = createContext<{
  theme: Theme;
  toggleTheme: (source?: HTMLElement) => void;
} | null>(null);

function readTheme(): Theme {
  return readInitialTheme();
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useLayoutEffect(() => {
    applyTheme(theme);
  }, [theme]);
  useEffect(() => {
    const syncTheme = (event: StorageEvent) => {
      if (
        event.key === THEME_STORAGE_KEY &&
        (event.newValue === "light" || event.newValue === "dark")
      ) {
        setTheme(event.newValue);
      }
    };
    window.addEventListener("storage", syncTheme);
    return () => window.removeEventListener("storage", syncTheme);
  }, []);

  const toggleTheme = (source?: HTMLElement) => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    const bounds = source?.getBoundingClientRect();
    const originX = bounds ? bounds.left + bounds.width / 2 : innerWidth / 2;
    const originY = bounds ? bounds.top + bounds.height / 2 : innerHeight / 2;
    document.documentElement.style.setProperty(
      "--theme-transition-origin",
      `${originX}px ${originY}px`,
    );
    const updateTheme = () => {
      flushSync(() => {
        setTheme(nextTheme);
        applyTheme(nextTheme);
      });
    };

    const documentWithTransitions = document as Document & {
      startViewTransition?: (callback: () => void) => unknown;
    };
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    if (!documentWithTransitions.startViewTransition || reduceMotion) {
      updateTheme();
      return;
    }

    documentWithTransitions.startViewTransition(updateTheme);
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used within ThemeProvider");
  return value;
}

export function GlobalThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const [location] = useLocation();
  if (location.startsWith("/workspace/")) return null;
  const label =
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button
      type="button"
      className="global-theme-toggle"
      onClick={(event) => toggleTheme(event.currentTarget)}
      aria-label={label}
      title={label}
    >
      {theme === "dark" ? (
        <SunIcon aria-hidden="true" />
      ) : (
        <MoonIcon aria-hidden="true" />
      )}
    </button>
  );
}
