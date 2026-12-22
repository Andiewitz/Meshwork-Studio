import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "wouter";
import { ChevronDownIcon as ChevronDown } from "@heroicons/react/24/outline";

export const COOKIE_CONSENT_KEY = "meshwork_cookie_consent";
export const COOKIE_PREFERENCES_KEY = "meshwork_cookie_preferences";

export interface CookiePreferences {
  necessary: boolean;
  performance: boolean;
  analytics: boolean;
  personalization: boolean;
}

const DEFAULT_PREFERENCES: CookiePreferences = {
  necessary: true,
  performance: true,
  analytics: false,
  personalization: true,
};

export function CookieBanner() {
  const [show, setShow] = useState(false);
  const [isCustomizing, setIsCustomizing] = useState(false);
  const [preferences, setPreferences] =
    useState<CookiePreferences>(DEFAULT_PREFERENCES);

  useEffect(() => {
    // Check if user has already made a consent choice
    const savedConsent = localStorage.getItem(COOKIE_CONSENT_KEY);
    const savedPrefs = localStorage.getItem(COOKIE_PREFERENCES_KEY);

    if (savedPrefs) {
      try {
        setPreferences(JSON.parse(savedPrefs));
      } catch {
        setPreferences(DEFAULT_PREFERENCES);
      }
    }

    if (!savedConsent) {
      const timer = setTimeout(() => setShow(true), 800);
      return () => clearTimeout(timer);
    }
  }, []);

  // Listen for programmatic open requests (e.g. from Privacy Policy page or Footer)
  useEffect(() => {
    const handleOpenPreferences = () => {
      const savedPrefs = localStorage.getItem(COOKIE_PREFERENCES_KEY);
      if (savedPrefs) {
        try {
          setPreferences(JSON.parse(savedPrefs));
        } catch {
          // keep current
        }
      }
      setIsCustomizing(true);
      setShow(true);
    };

    window.addEventListener(
      "meshwork:open-cookie-preferences",
      handleOpenPreferences,
    );
    return () => {
      window.removeEventListener(
        "meshwork:open-cookie-preferences",
        handleOpenPreferences,
      );
    };
  }, []);

  const saveConsent = (
    status: "accepted" | "essential_only" | "customized",
    prefs: CookiePreferences,
  ) => {
    localStorage.setItem(COOKIE_CONSENT_KEY, status);
    localStorage.setItem(COOKIE_PREFERENCES_KEY, JSON.stringify(prefs));
    window.dispatchEvent(
      new CustomEvent("meshwork:consent-updated", {
        detail: { status, preferences: prefs },
      }),
    );
    setShow(false);
    setIsCustomizing(false);
  };

  const handleAcceptAll = () => {
    const allEnabled: CookiePreferences = {
      necessary: true,
      performance: true,
      analytics: true,
      personalization: true,
    };
    setPreferences(allEnabled);
    saveConsent("accepted", allEnabled);
  };

  const handleEssentialOnly = () => {
    const essentialOnly: CookiePreferences = {
      necessary: true,
      performance: false,
      analytics: false,
      personalization: false,
    };
    setPreferences(essentialOnly);
    saveConsent("essential_only", essentialOnly);
  };

  const handleSaveCustom = () => {
    saveConsent("customized", preferences);
  };

  const toggleCategory = (category: keyof CookiePreferences) => {
    if (category === "necessary") return; // cannot disable necessary
    setPreferences((prev) => ({
      ...prev,
      [category]: !prev[category],
    }));
  };

  return (
    <AnimatePresence>
      {show && (
        <motion.aside
          initial={{ opacity: 0, y: "100%" }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: "100%" }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="fixed bottom-3 left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-6xl -translate-x-1/2 pointer-events-auto"
          aria-label="Cookie and Privacy Consent Banner"
          role="dialog"
          aria-modal="false"
        >
          <div className="overflow-hidden rounded-xl border border-white/20 bg-zinc-950 text-white shadow-[0_18px_50px_rgba(0,0,0,0.48)] ring-1 ring-black/30">
            <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:gap-5 sm:px-5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-semibold tracking-tight text-white">
                    Your privacy choices
                  </span>
                  <Link
                    href="/privacy"
                    className="text-xs font-medium text-sky-300 underline decoration-sky-300/60 underline-offset-2 hover:text-sky-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                  >
                    Privacy policy
                  </Link>
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-zinc-300">
                  Essential storage keeps Meshwork secure. Optional diagnostics
                  and personalization are your choice.
                </p>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsCustomizing((prev) => !prev)}
                  aria-expanded={isCustomizing}
                  aria-controls="cookie-preferences-details"
                  className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-white/25 bg-white/5 px-3 text-xs font-medium text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                >
                  Preferences
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${
                      isCustomizing ? "rotate-180" : ""
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={handleEssentialOnly}
                  className="inline-flex min-h-9 items-center justify-center rounded-lg border border-white/30 bg-transparent px-3 text-xs font-medium text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                >
                  Essential only
                </button>
                <button
                  type="button"
                  onClick={handleAcceptAll}
                  className="inline-flex min-h-9 items-center justify-center rounded-lg bg-white px-3.5 text-xs font-semibold text-zinc-950 hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
                >
                  Accept all
                </button>
              </div>
            </div>

            <AnimatePresence>
              {isCustomizing && (
                <motion.div
                  id="cookie-preferences-details"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease: "easeInOut" }}
                  className="overflow-hidden border-t border-white/15"
                >
                  <div className="grid gap-x-6 gap-y-3 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4">
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-white">
                        Essential storage
                      </p>
                      <p className="text-xs leading-relaxed text-zinc-300">
                        Authentication, security, and local diagram saves.
                        Always on.
                      </p>
                    </div>
                    {(
                      [
                        [
                          "performance",
                          "Canvas diagnostics",
                          "Rendering performance and error reports.",
                        ],
                        [
                          "analytics",
                          "Feature analytics",
                          "Anonymous usage of tools, templates, and exports.",
                        ],
                        [
                          "personalization",
                          "Personalization",
                          "Remembers layout and canvas preferences.",
                        ],
                      ] as const
                    ).map(([category, title, description]) => (
                      <div
                        key={category}
                        className="flex items-start justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <p className="text-xs font-semibold text-white">
                            {title}
                          </p>
                          <p className="text-xs leading-relaxed text-zinc-300">
                            {description}
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={preferences[category]}
                          aria-label={`Allow ${title}`}
                          onClick={() => toggleCategory(category)}
                          className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                            preferences[category]
                              ? "border-sky-400 bg-sky-500"
                              : "border-white/30 bg-zinc-700"
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                              preferences[category]
                                ? "translate-x-[18px]"
                                : "translate-x-0.5"
                            }`}
                          />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-end border-t border-white/15 px-4 py-3 sm:px-5">
                    <button
                      type="button"
                      onClick={handleSaveCustom}
                      className="inline-flex min-h-9 items-center justify-center rounded-lg bg-sky-400 px-3.5 text-xs font-semibold text-zinc-950 hover:bg-sky-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-200"
                    >
                      Save choices
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
