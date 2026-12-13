"use client"

import { useEffect, useId, useState } from "react"
import { motion, AnimatePresence } from "motion/react"
import { useI18n } from "@/client/lib/i18n"
import type { DiscoverFilters } from "@/client/lib/discover/types"
import { DATING_PURPOSES, type DatingPurpose } from "@/client/lib/interests/types"
import { cn } from "@/client/lib/utils"
import { getUserProfile } from "@/client/lib/user-profile"
import { getSwipeGenderPreferences } from "@/client/lib/swipe-gender-filter"

/** Who is shown when no gender filter is saved: "looking for" from the profile. */
function profileShowGender(): "male" | "female" | "all" {
  const prefs = getSwipeGenderPreferences(getUserProfile())
  if (prefs?.length === 1) return prefs[0]
  return "all"
}

type DiscoverFiltersModalProps = {
  open: boolean
  filters: DiscoverFilters
  hasLocation: boolean
  onClose: () => void
  onApply: (filters: DiscoverFilters) => void
}

export function DiscoverFiltersModal({
  open,
  filters,
  hasLocation,
  onClose,
  onApply,
}: DiscoverFiltersModalProps) {
  const { t } = useI18n()
  const [draft, setDraft] = useState<DiscoverFilters>(filters)
  const uid = useId()
  const ids = {
    title: `${uid}-title`,
    ageFrom: `${uid}-age-from`,
    ageTo: `${uid}-age-to`,
    purpose: `${uid}-purpose`,
    distance: `${uid}-distance`,
  }

  useEffect(() => {
    if (open) setDraft(filters)
  }, [open, filters])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onClose])

  /** Ages typed by hand: kept within 18–99, and "from" never above "to". */
  const normalized = (d: DiscoverFilters): DiscoverFilters => {
    const clamp = (v: number | undefined) => (v == null || !Number.isFinite(v) ? undefined : Math.min(99, Math.max(18, Math.round(v))))
    let lo = clamp(d.ageMin ?? d.minAge)
    let hi = clamp(d.ageMax ?? d.maxAge)
    if (lo != null && hi != null && lo > hi) [lo, hi] = [hi, lo]
    return { ...d, ageMin: lo, ageMax: hi, minAge: undefined, maxAge: undefined }
  }

  const purposeLabel = (p: DatingPurpose) => t(`datingPurpose_${p}` as "datingPurpose_serious")

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <button
            type="button"
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            aria-label={t("discoverFiltersClose")}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal
            aria-labelledby={ids.title}
            className="relative w-full max-w-md rounded-t-[1.5rem] sm:rounded-[1.5rem] border border-[var(--border)] bg-[var(--bg-primary)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
          >
            <h2 id={ids.title} className="text-lg font-extralight tracking-tight text-[var(--text-primary)] mb-4">
              {t("discoverFiltersTitle")}
            </h2>

            <div className="space-y-4 max-h-[min(70vh,520px)] overflow-y-auto pr-1">
              <div className="space-y-2">
                <span className="text-[13.5px] text-[var(--text-secondary)] font-light">{t("regLookingFor")}</span>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("regLookingFor")}>
                  {(
                    [
                      { value: "female", label: t("regLookingWomen") },
                      { value: "male", label: t("regLookingMen") },
                      { value: "all", label: t("regLookingAll") },
                    ] as const
                  ).map((opt) => {
                    const selected = (draft.gender ?? profileShowGender()) === opt.value
                    return (
                      <label
                        key={opt.value}
                        className={cn(
                          "inline-flex items-center gap-2 rounded-full border px-3 py-2 text-sm font-light cursor-pointer touch-manipulation transition-colors",
                          selected
                            ? "border-[var(--accent)] bg-[var(--accent-soft-bg)] text-[var(--text-primary)]"
                            : "border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--text-secondary)]"
                        )}
                      >
                        <input
                          type="radio"
                          name="discover-filter-gender"
                          value={opt.value}
                          checked={selected}
                          onChange={() =>
                            setDraft((d) => ({
                              ...d,
                              gender: opt.value,
                            }))
                          }
                          className="sr-only"
                        />
                        {opt.label}
                      </label>
                    )
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <label htmlFor={ids.ageFrom} className="block text-[13.5px] text-[var(--text-secondary)] font-light">{t("discoverFiltersAgeFrom")}</label>
                  <input
                    id={ids.ageFrom}
                    inputMode="numeric"
                    placeholder="18"
                    type="number"
                    min={18}
                    max={99}
                    value={draft.ageMin ?? draft.minAge ?? ""}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        ageMin: e.target.value ? Number(e.target.value) : undefined,
                        minAge: undefined,
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2.5 text-sm font-light"
                  />
                </div>
                <div className="space-y-2">
                  <label htmlFor={ids.ageTo} className="block text-[13.5px] text-[var(--text-secondary)] font-light">{t("discoverFiltersAgeTo")}</label>
                  <input
                    id={ids.ageTo}
                    inputMode="numeric"
                    placeholder="99"
                    type="number"
                    min={18}
                    max={99}
                    value={draft.ageMax ?? draft.maxAge ?? ""}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        ageMax: e.target.value ? Number(e.target.value) : undefined,
                        maxAge: undefined,
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2.5 text-sm font-light"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor={ids.purpose} className="block text-[13.5px] text-[var(--text-secondary)] font-light">{t("datingPurposeLabel")}</label>
                <select
                  id={ids.purpose}
                  value={draft.purpose ?? ""}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      purpose: e.target.value || undefined,
                    }))
                  }
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2.5 text-sm font-light"
                >
                  <option value="">{t("discoverFiltersAny")}</option>
                  {DATING_PURPOSES.map((p) => (
                    <option key={p} value={p}>
                      {purposeLabel(p)}
                    </option>
                  ))}
                </select>
              </div>

              <div className={cn("space-y-2", !hasLocation && "opacity-50")}>
                <div className="flex justify-between gap-2">
                  <label htmlFor={ids.distance} className="text-[13.5px] text-[var(--text-secondary)] font-light">{t("profileMaxDistance")}</label>
                  <span className="text-[13.5px] tabular-nums text-[var(--text-primary)]">
                    {draft.maxDistance ?? 50} {t("discoverFiltersKm")}
                  </span>
                </div>
                <input
                  id={ids.distance}
                  type="range"
                  min={10}
                  max={500}
                  step={10}
                  disabled={!hasLocation}
                  value={draft.maxDistance ?? 50}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, maxDistance: Number(e.target.value) }))
                  }
                  className="w-full h-11 accent-[var(--accent)]"
                />
                {!hasLocation && (
                  <p className="text-[13px] text-[var(--text-secondary)] font-light">{t("discoverFiltersNeedLocation")}</p>
                )}
              </div>
            </div>

            <div className="flex gap-2 mt-5">
              <button
                type="button"
                onClick={() => {
                  setDraft({})
                  onApply({})
                }}
                className="flex-1 rounded-full border border-[var(--border)] min-h-11 py-2.5 text-sm font-light text-[var(--text-secondary)]"
              >
                {t("discoverFiltersReset")}
              </button>
              <button
                type="button"
                onClick={() => {
                  onApply(normalized(draft))
                  onClose()
                }}
                className="flex-1 min-h-11 rounded-full py-2.5 text-sm font-light text-white"
                style={{ background: "var(--ttm-brand-gradient-sync)" }}
              >
                {t("discoverFiltersApply")}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
