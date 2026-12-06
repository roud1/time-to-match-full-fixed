"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { motion, AnimatePresence } from "motion/react"
import { useReducedMotion } from "motion/react"
import { useI18n, type Locale, type TranslationKey } from "@/client/lib/i18n"
import { localeToBcp47 } from "@/client/lib/i18n/config"
import { CUSTOM_CITY_ID, getCityLabel, type CityId, type CitySelectValue } from "@/client/lib/cities"
import { getInterestLabel, INTERESTS, MAX_INTERESTS, MIN_INTERESTS, type InterestId } from "@/client/lib/interests"
import { fetchInterests } from "@/client/lib/discover/api"
import { interestIdsFromSlugs } from "@/client/lib/discover/interest-overlap"
import type { Interest } from "@/client/lib/interests/types"
import { MIN_VIBES, MIN_ENERGY_TAGS } from "@/client/lib/profile-identity"
import {
  EnergyTagPicker,
  CommunicationStylePicker,
  ConnectionPrefPicker,
} from "@/client/components/product/identity-product-pickers"
import { PROFILE_READY_STRENGTH } from "@/client/lib/profile-completion-hints"
import { computeProfileStrength } from "@/client/lib/profile-completion"
import { enableDemoSwipeDeck } from "@/client/lib/demo-profiles"
import { getProfilePhotos } from "@/client/lib/profile-photos"
import { ProfilePhotoGallery } from "@/client/components/profile-photo-gallery"
import { ProfilePhotoPicker } from "@/client/components/profile-photo-picker"
import {
  clearSession,
  getAgeFromBirthdate,
  getUserProfile,
  isLoggedIn,
  isPremiumActive,
  updateUserProfile,
  type StoredUserProfile,
} from "@/client/lib/user-profile"
import { logoutOnServer } from "@/client/lib/auth/client"
import { CityField } from "@/client/components/city-field"
import { InterestPicker } from "@/client/components/interest-picker"
import { Textarea } from "@/client/components/ui/textarea"
import { Label } from "@/client/components/ui/label"
import { cn } from "@/client/lib/utils"
import { ProfileTabs, type ProfileSection } from "@/client/components/profile-tabs"
import { ProfilePremiumPanel } from "@/client/components/profile-premium-panel"
import { PremiumButton } from "@/client/components/ui/premium-button"
import { FreezeWalletStrip } from "@/client/components/matches/freeze-wallet-strip"
import { LevelXpBar } from "@/client/components/gamification/level-xp-bar"
import { AchievementList } from "@/client/components/gamification/achievement-list"
import { useUser } from "@/client/hooks/use-user"
import { useAchievements } from "@/client/hooks/use-achievements"
import { ProfilePresenceCard } from "@/client/components/profile/profile-presence-card"
import { strengthHintKey } from "@/client/components/profile/profile-strength-utils"
import { getConnectionSummary } from "@/client/lib/connection-summary"
import { getProfileTimeLeft } from "@/client/lib/user-profile"
import { useLuviaUi } from "@/client/hooks/use-ttm-app"
import { AppProfileHome } from "@/client/components/profile/app-profile-home"
import { VibeCloudPicker, IntentionDeck, MoodOrbit } from "@/client/components/profile/identity-pickers"
import { OwnTrustCenter } from "@/client/components/trust/own-trust-center"
import { ConnectionsHubCard } from "@/client/components/profile/connections-hub-card"
import { ProfileLifePresence } from "@/client/components/profile/profile-life-presence"
import { ProfileExpiryPanel } from "@/client/components/profile/profile-expiry-panel"
import { ProfileDatingFields, dispatchProfileDatingSync } from "@/client/components/profile/profile-dating-fields"
import { PhotoVerificationBlock } from "@/client/components/profile/photo-verification-block"
import { useVerificationStatus } from "@/client/hooks/use-verification-status"
import { useProfileLife } from "@/client/hooks/use-profile-life"
import { useDesktopAppNav } from "@/client/hooks/use-desktop-app-nav"
import { recordProfileActivity, reviveProfilePresence } from "@/client/lib/profile-life-store"
import type { DatingPurpose } from "@/client/lib/interests/types"
import { DEFAULT_MAX_DISTANCE_KM } from "@/client/lib/interests/types"
import { trackFunnelOnce } from "@/client/lib/analytics-funnel"
import { saveProfilePhotosToServer, syncProfileFormToServer } from "@/client/lib/profile/api"
import { toast } from "sonner"

type Gender = StoredUserProfile["gender"]
type LookingFor = StoredUserProfile["lookingFor"]

type EditForm = {
  bio: string
  interests: InterestId[]
  cityId: CitySelectValue
  customCity: string
  lookingFor: LookingFor
  gender: Gender
  photoUrls: string[]
  vibeIds: string[]
  energyTagIds: string[]
  intention: string
  mood: string
  communicationStyle: string
  connectionPref: string
  promptFavorite: string
  voiceIntroRecorded: boolean
  purpose?: DatingPurpose
  maxDistance: number
  ageMin?: number | null
  ageMax?: number | null
  latitude?: number | null
  longitude?: number | null
  dbInterestIds: number[]
}

function genderLabel(t: (k: TranslationKey) => string, gender: Gender) {
  if (gender === "male") return t("regGenderMale")
  if (gender === "female") return t("regGenderFemale")
  return t("regGenderOther")
}

function lookingLabel(t: (k: TranslationKey) => string, looking: LookingFor) {
  if (looking === "men") return t("regLookingMen")
  if (looking === "women") return t("regLookingWomen")
  return t("regLookingAll")
}

function purposeLabel(t: (k: TranslationKey) => string, purpose?: DatingPurpose) {
  if (!purpose) return "—"
  return t(`datingPurpose_${purpose}` as "datingPurpose_serious")
}

function formatDiscoverAgeRange(ageMin?: number | null, ageMax?: number | null) {
  if (ageMin == null && ageMax == null) return "—"
  if (ageMin != null && ageMax != null) return `${ageMin}–${ageMax}`
  if (ageMin != null) return `${ageMin}+`
  return `≤${ageMax}`
}

function formatMemberDate(ts: number, locale: Locale) {
  return new Intl.DateTimeFormat(localeToBcp47(locale), {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(ts))
}

function profileToForm(p: StoredUserProfile): EditForm {
  return {
    bio: p.bio,
    interests: p.interests ?? [],
    cityId: p.cityId ?? (p.customCity ? CUSTOM_CITY_ID : ""),
    customCity: p.customCity ?? "",
    lookingFor: p.lookingFor,
    gender: p.gender,
    photoUrls: getProfilePhotos(p),
    vibeIds: p.vibeIds ?? [],
    energyTagIds: p.energyTagIds ?? [],
    intention: p.intention ?? "",
    mood: p.mood ?? "",
    communicationStyle: p.communicationStyle ?? "",
    connectionPref: p.connectionPref ?? "",
    promptFavorite: p.promptFavorite ?? "",
    voiceIntroRecorded: p.voiceIntroRecorded ?? false,
    purpose: p.purpose,
    maxDistance: p.maxDistance ?? DEFAULT_MAX_DISTANCE_KM,
    ageMin: p.ageMin ?? null,
    ageMax: p.ageMax ?? null,
    latitude: p.latitude,
    longitude: p.longitude,
    dbInterestIds: p.dbInterestIds ?? [],
  }
}

function formatProfileTimer(h: number, m: number, s: number) {
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
}

export function ProfileScreen() {
  const { user: meUser } = useUser()
  const { verified: photoVerified } = useVerificationStatus()
  const inApp = useLuviaUi()
  const { data: achievements = [] } = useAchievements(Boolean(meUser?.id && meUser.id !== "local"))
  const { t, locale } = useI18n()
  const router = useRouter()
  const searchParams = useSearchParams()
  const reduce = useReducedMotion()
  const tabParam = searchParams.get("tab")
  const section: ProfileSection = tabParam === "premium" ? "premium" : "profile"
  const [profile, setProfile] = useState<StoredUserProfile | null>(null)
  const [editing, setEditing] = useState(false)
  // Server interest catalog: the icon picker (local ids = slugs) is the single interests UI;
  // it is mapped to server interest ids on save, like at registration.
  const [interestCatalog, setInterestCatalog] = useState<Interest[]>([])
  const [savedFlash, setSavedFlash] = useState(false)
  const [form, setForm] = useState<EditForm | null>(null)
  const [statsTick, setStatsTick] = useState(0)
  const profileLife = useProfileLife()
  const isDesktop = useDesktopAppNav()

  useEffect(() => {
    const show = (p: StoredUserProfile) => {
      setProfile(p)
      setForm(profileToForm(p))
    }
    const stored = getUserProfile()
    if (stored && isLoggedIn()) {
      show(stored)
      return
    }
    // Nothing on this device yet (new phone, cleared storage, app reinstalled) but maybe signed in:
    // load the account from the server instead of sending the person to sign-up.
    let cancelled = false
    void import("@/client/lib/user/api").then(({ fetchMe }) =>
      fetchMe().then((me) => {
        if (cancelled) return
        const synced = me ? getUserProfile() : null
        if (synced) show(synced)
        else router.replace(stored ? "/login" : "/register")
      })
    )
    return () => {
      cancelled = true
    }
  }, [router])

  useEffect(() => {
    const sync = () => {
      const next = getUserProfile()
      if (next && !editing) {
        setProfile(next)
        setForm(profileToForm(next))
      }
    }
    window.addEventListener("ttm-user-profile-changed", sync)
    return () => window.removeEventListener("ttm-user-profile-changed", sync)
  }, [editing])

  useEffect(() => {
    const onEditRequest = () => setEditing(true)
    window.addEventListener("ttm-profile-request-edit", onEditRequest)
    return () => window.removeEventListener("ttm-profile-request-edit", onEditRequest)
  }, [])

  useEffect(() => {
    if (searchParams.get("edit") === "1") setEditing(true)
  }, [searchParams])

  useEffect(() => {
    const bump = () => setStatsTick((n) => n + 1)
    const id = window.setInterval(bump, 1000)
    window.addEventListener("ttm-user-profile-changed", bump)
    window.addEventListener("ttm-connection-updated", bump)
    return () => {
      window.clearInterval(id)
      window.removeEventListener("ttm-user-profile-changed", bump)
      window.removeEventListener("ttm-connection-updated", bump)
    }
  }, [])

  useEffect(() => {
    if (!meUser || editing) return
    const patch: Partial<StoredUserProfile> = {}
    if (meUser.purpose != null) patch.purpose = meUser.purpose as DatingPurpose
    if (meUser.maxDistance != null) patch.maxDistance = meUser.maxDistance
    if (meUser.ageMin !== undefined) patch.ageMin = meUser.ageMin
    if (meUser.ageMax !== undefined) patch.ageMax = meUser.ageMax
    if (meUser.interestIds?.length) patch.dbInterestIds = meUser.interestIds
    if (Object.keys(patch).length === 0) return
    const next = updateUserProfile(patch)
    if (next) {
      setProfile(next)
      setForm(profileToForm(next))
    }
  }, [meUser?.id, editing])

  const strength = useMemo(() => (profile ? computeProfileStrength(profile) : 0), [profile])

  const handleLogout = () => {
    void logoutOnServer()
    clearSession()
    router.push("/")
  }

  const setSection = (next: ProfileSection) => {
    const url = next === "premium" ? "/profile?tab=premium" : "/profile"
    router.replace(url, { scroll: false })
  }

  useEffect(() => {
    // The profile view shows interest names too: interests saved only on the server need the catalog.
    const needed = editing || (meUser?.interestIds?.length ?? 0) > 0
    if (needed && interestCatalog.length === 0) void fetchInterests().then(setInterestCatalog)
  }, [editing, interestCatalog.length, meUser?.interestIds?.length])

  // Interests chosen earlier only on the server (old second list) prefill the icon picker,
  // otherwise it showed 0/8 and "Save" stayed disabled.
  useEffect(() => {
    if (!editing || interestCatalog.length === 0) return
    // Opened straight in edit mode (/profile?edit=1) the form may not have the server ids yet.
    const serverIds = meUser?.interestIds ?? []
    setForm((prev) => {
      if (!prev) return prev
      const dbIds = prev.dbInterestIds.length > 0 ? prev.dbInterestIds : serverIds
      if (prev.interests.length > 0 || dbIds.length === 0) {
        return dbIds === prev.dbInterestIds ? prev : { ...prev, dbInterestIds: dbIds }
      }
      const local = new Set<string>(INTERESTS.map((i) => i.id))
      const fromServer = interestCatalog
        .filter((c) => dbIds.includes(c.id) && c.slug && local.has(c.slug))
        .map((c) => c.slug as InterestId)
        .slice(0, MAX_INTERESTS)
      return { ...prev, dbInterestIds: dbIds, interests: fromServer.length > 0 ? fromServer : prev.interests }
    })
  }, [editing, interestCatalog, meUser?.interestIds])

  /** Picker selection as server ids, keeping server-only interests the picker cannot show. */
  const resolveDbInterestIds = (selected: InterestId[], current: number[]): number[] => {
    if (interestCatalog.length === 0) return current
    const local = new Set<string>(INTERESTS.map((i) => i.id))
    const mapped = interestIdsFromSlugs(selected, interestCatalog)
    const serverOnly = current.filter((id) => {
      const item = interestCatalog.find((c) => c.id === id)
      return Boolean(item && !(item.slug && local.has(item.slug)))
    })
    return [...new Set([...mapped, ...serverOnly])]
  }

  const handleSave = () => {
    if (!profile || !form) return
    if (form.interests.length < MIN_INTERESTS) return
    if (form.vibeIds.length > 0 && form.vibeIds.length < MIN_VIBES) return
    if (form.energyTagIds.length > 0 && form.energyTagIds.length < MIN_ENERGY_TAGS) return

    const isManual = form.cityId === CUSTOM_CITY_ID
    const patch = {
      bio: form.bio.trim(),
      interests: form.interests,
      lookingFor: form.lookingFor,
      gender: form.gender,
      photoUrls: form.photoUrls,
      vibeIds: form.vibeIds,
      energyTagIds: form.energyTagIds,
      intention: form.intention.trim() || undefined,
      mood: form.mood.trim() || undefined,
      communicationStyle: form.communicationStyle.trim() || undefined,
      connectionPref: form.connectionPref.trim() || undefined,
      promptFavorite: form.promptFavorite.trim() || undefined,
      voiceIntroRecorded: form.voiceIntroRecorded,
      purpose: form.purpose,
      maxDistance: form.maxDistance,
      ageMin: form.ageMin,
      ageMax: form.ageMax,
      latitude: form.latitude,
      longitude: form.longitude,
      dbInterestIds: resolveDbInterestIds(form.interests, form.dbInterestIds),
      ...(isManual
        ? { customCity: form.customCity.trim(), cityId: undefined }
        : {
            cityId: form.cityId as Exclude<CitySelectValue, "" | typeof CUSTOM_CITY_ID>,
            customCity: undefined,
          }),
    }

    const prevStrength = computeProfileStrength(profile)
    const next = updateUserProfile(patch)
    if (next) {
      const nextStrength = computeProfileStrength(next)
      if (prevStrength < PROFILE_READY_STRENGTH && nextStrength >= PROFILE_READY_STRENGTH) {
        trackFunnelOnce("profile_complete", { strength: nextStrength })
      }
      recordProfileActivity()
      dispatchProfileDatingSync()
      void syncProfileFormToServer({
        bio: patch.bio,
        birthdate: profile.birthdate,
        dbInterestIds: patch.dbInterestIds ?? [],
        photoUrls: patch.photoUrls ?? [],
        latitude: patch.latitude,
        longitude: patch.longitude,
        // The city other people see (chats, cards): the typed one, or the chosen city's name.
        city: isManual
          ? form.customCity.trim()
          : form.cityId
            ? getCityLabel(form.cityId as CityId, locale)
            : undefined,
      })
      setProfile(next)
      setForm(profileToForm(next))
      setEditing(false)
      setSavedFlash(true)
      setTimeout(() => setSavedFlash(false), 2500)
    }
  }

  const handleCancel = () => {
    if (profile) setForm(profileToForm(profile))
    setEditing(false)
  }

  if (!profile || !form) {
    return (
      <div className="ttm-brand-glass rounded-3xl p-8 max-w-md w-full text-center">
        <p className="text-muted-foreground font-light">{t("locationLoading")}</p>
      </div>
    )
  }

  const photos = getProfilePhotos(profile)
  const age = getAgeFromBirthdate(profile.birthdate)
  const localeTag = localeToBcp47(locale)
  const hintKey = strengthHintKey(strength)
  const timer = getProfileTimeLeft(profile)
  const timerLabel = formatProfileTimer(timer.hours, timer.minutes, timer.seconds)
  const connectionsCount = getConnectionSummary().activeCount
  void statsTick
  const saveDisabled =
    form.interests.length < MIN_INTERESTS ||
    !form.bio.trim() ||
    (form.vibeIds.length > 0 && form.vibeIds.length < MIN_VIBES) ||
    (form.energyTagIds.length > 0 && form.energyTagIds.length < MIN_ENERGY_TAGS)

  const desktopLayout = isDesktop && section === "profile" && !editing

  const profileConnectionsVoice =
    !editing && section === "profile" ? (
      <div className="ttm-profile-freeze-adjacent">
        <ConnectionsHubCard className="ttm-profile-freeze-adjacent__item" />
        {/* Voice intro removed: it only drew a fake waveform, nothing was recorded or played. */}
      </div>
    ) : null

  const profileFooter = (
    <div className={cn("space-y-3", desktopLayout ? "" : "mt-5")}>
      {section === "profile" && <FreezeWalletStrip />}
      {profileConnectionsVoice}
      {section === "profile" && meUser?.level != null && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
          <LevelXpBar
            level={meUser.level ?? 1}
            xpInLevel={meUser.xpInLevel ?? 0}
            xpForNextLevel={meUser.xpForNextLevel ?? 100}
            progress={meUser.xpProgress ?? 0}
          />
        </div>
      )}
      {section === "profile" && achievements.length > 0 && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
          <h2 className="text-sm font-medium text-[var(--text-primary)] mb-3">{t("profileAchievementsTitle")}</h2>
          <AchievementList items={achievements} />
        </div>
      )}
      <div className={cn(desktopLayout && "ttm-profile-desktop__actions")}>
        <PremiumButton
          className="w-full min-h-[52px]"
          onClick={() => {
            enableDemoSwipeDeck()
            router.push("/app")
          }}
        >
          {t("profileStartSwipe")}
        </PremiumButton>
        <PremiumButton variant="ghost" className="w-full min-h-[48px]" onClick={handleLogout}>
          {t("profileLogout")}
        </PremiumButton>
      </div>
    </div>
  )

  const profilePresenceHero = !editing ? (
    <ProfilePresenceCard
      profile={profile}
      age={age}
      strength={strength}
      strengthHint={t(hintKey)}
      photoVerified={photoVerified || meUser?.photo_verified}
      timerLabel={timerLabel}
      connectionsCount={connectionsCount}
      layout={desktopLayout ? "wide" : "default"}
      className="profile-presence--own"
      onEdit={() => setEditing(true)}
    />
  ) : null

  const profileSecondaryBlocks = (
    <>
      <ProfileExpiryPanel profile={profile} onProfileUpdate={setProfile} />
      <PhotoVerificationBlock />

      {editing && (
        <div className="ttm-profile-section-card p-5">
          <Label className="text-foreground/80 font-light mb-2 block">{t("regPhoto")}</Label>
          <ProfilePhotoGallery
            photos={photos}
            name={profile.name}
            className="rounded-2xl overflow-hidden ring-1 ring-foreground/10"
          />
        </div>
      )}

      {!editing && (
        <div>
          <OwnTrustCenter profileStrength={strength} />
        </div>
      )}

      {profileLife && (
        <ProfileLifePresence
          life={profileLife}
          onRevive={() => {
            reviveProfilePresence()
          }}
        />
      )}

      {!editing && (
        <div className="ttm-profile-section-card p-5">
          <p className="text-[10px] uppercase tracking-[0.2em] text-purple-200/70 font-light mb-3">
            {t("profileSectionStory")}
          </p>
          <p className="text-sm font-light text-foreground/85 leading-relaxed">{profile.bio}</p>
          {profile.interests && profile.interests.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {profile.interests.map((id) => (
                <span
                  key={id}
                  className="px-3 py-1 rounded-full text-xs font-light bg-purple-500/10 text-purple-200 border border-purple-500/25"
                >
                  {getInterestLabel(id, locale)}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  )

  const profileAside = (
    <>
      {profilePresenceHero}
      {profileSecondaryBlocks}
    </>
  )

  const profileDetailsCard = (
    <div className="ttm-profile-section-card lv-edit__form p-6 md:p-8 shadow-[0_24px_80px_-40px_rgba(0,0,0,0.35)]">
      <div className="flex items-center justify-between mb-6 gap-3 lv-edit__head">
        <div>
          <h2 className="text-lg font-extralight tracking-tight">{t("profileDetailsTitle")}</h2>
          <p className="text-xs text-muted-foreground font-light mt-1">{t("profilePageSubtitle")}</p>
        </div>
        {!editing ? (
          <motion.button
            type="button"
            whileTap={reduce ? undefined : { scale: 0.97 }}
            onClick={() => setEditing(true)}
            className="shrink-0 px-4 py-2.5 rounded-full border border-white/15 bg-white/06 text-sm font-light text-white/85 hover:bg-white/08 transition-colors touch-manipulation"
          >
            {t("profileEdit")}
          </motion.button>
        ) : null}
      </div>

      {editing ? (
        <div className="space-y-6">
          <div className="space-y-2">
            <Label className="text-foreground/80 font-light">{t("regPhoto")}</Label>
            <ProfilePhotoPicker
              value={form.photoUrls}
              onChange={(photoUrls) => {
                setForm((prev) => (prev ? { ...prev, photoUrls } : prev))
                // Photos are saved at once — not only with "Save", which waits for the other required fields.
                updateUserProfile({ photoUrls })
                dispatchProfileDatingSync()
                void saveProfilePhotosToServer(photoUrls).then((ok) => {
                  if (!ok) toast.error(t("profilePhotoSaveFailed"))
                })
              }}
              compact
            />
          </div>

          <div className="space-y-2">
            <Label className="text-foreground/80 font-light">{t("profileBio")}</Label>
            <Textarea
              value={form.bio}
              onChange={(e) => setForm((prev) => (prev ? { ...prev, bio: e.target.value } : prev))}
              rows={4}
              className="rounded-2xl bg-foreground/5 border-foreground/10 font-light resize-none min-h-[120px]"
            />
          </div>

          <CityField
            cityId={form.cityId}
            customCity={form.customCity}
            onCityIdChange={(id) =>
              setForm((prev) =>
                prev ? { ...prev, cityId: id, customCity: id === CUSTOM_CITY_ID ? prev.customCity : "" } : prev
              )
            }
            onCustomCityChange={(value) => setForm((prev) => (prev ? { ...prev, customCity: value } : prev))}
          />

          <div className="space-y-2">
            <Label className="text-foreground/80 font-light">{t("profileInterests")}</Label>
            <InterestPicker
              value={form.interests}
              onChange={(ids) => setForm((prev) => (prev ? { ...prev, interests: ids } : prev))}
            />
          </div>

          <ProfileDatingFields
            purpose={form.purpose}
            maxDistance={form.maxDistance}
            ageMin={form.ageMin}
            ageMax={form.ageMax}
            gender={form.gender}
            latitude={form.latitude}
            longitude={form.longitude}
            dbInterestIds={form.dbInterestIds}
            showInterests={false}
            onChange={(patch) => setForm((prev) => (prev ? { ...prev, ...patch } : prev))}
          />

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-4">
            <p className="text-xs text-white/50 font-light">{t("regSoulPremiumLead")}</p>
            <div>
              <Label className="text-foreground/80 font-light mb-2 block">{t("profileSectionIdentity")}</Label>
              <VibeCloudPicker
                value={form.vibeIds}
                onChange={(ids) => setForm((prev) => (prev ? { ...prev, vibeIds: ids } : prev))}
                locale={locale}
              />
            </div>
            <div>
              <Label className="text-foreground/80 font-light mb-2 block">{t("regEnergyLabel")}</Label>
              <EnergyTagPicker
                value={form.energyTagIds}
                onChange={(ids) => setForm((prev) => (prev ? { ...prev, energyTagIds: ids } : prev))}
                locale={locale}
              />
            </div>
            <div>
              <Label className="text-foreground/80 font-light mb-2 block">{t("regIntentionLabel")}</Label>
              <IntentionDeck
                value={form.intention}
                onChange={(id) => setForm((prev) => (prev ? { ...prev, intention: id } : prev))}
                locale={locale}
              />
            </div>
            <div>
              <Label className="text-foreground/80 font-light mb-2 block">{t("regMoodLabel")}</Label>
              <MoodOrbit
                value={form.mood}
                onChange={(id) => setForm((prev) => (prev ? { ...prev, mood: id } : prev))}
                locale={locale}
              />
            </div>
            <div>
              <Label className="text-foreground/80 font-light mb-2 block">{t("regCommunicationLabel")}</Label>
              <CommunicationStylePicker
                value={form.communicationStyle}
                onChange={(id) => setForm((prev) => (prev ? { ...prev, communicationStyle: id } : prev))}
                locale={locale}
              />
            </div>
            <div>
              <Label className="text-foreground/80 font-light mb-2 block">{t("regConnectionPrefLabel")}</Label>
              <ConnectionPrefPicker
                value={form.connectionPref}
                onChange={(id) => setForm((prev) => (prev ? { ...prev, connectionPref: id } : prev))}
                locale={locale}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-foreground/80 font-light">{t("regPromptFavorite")}</Label>
              <Textarea
                value={form.promptFavorite}
                onChange={(e) => setForm((prev) => (prev ? { ...prev, promptFavorite: e.target.value } : prev))}
                rows={2}
                placeholder={t("regPromptFavoritePlaceholder")}
                className="rounded-xl bg-foreground/5 border-foreground/10 font-light resize-none"
              />
            </div>
          </div>


          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-2 sm:col-span-2">
              <Label className="text-foreground/80 font-light text-xs">{t("profileLookingFor")}</Label>
              <select
                value={form.lookingFor}
                onChange={(e) =>
                  setForm((prev) => (prev ? { ...prev, lookingFor: e.target.value as LookingFor } : prev))
                }
                className="w-full rounded-xl bg-foreground/5 border border-foreground/10 px-3 py-2 text-sm font-light"
              >
                <option value="men">{t("regLookingMen")}</option>
                <option value="women">{t("regLookingWomen")}</option>
                <option value="all">{t("regLookingAll")}</option>
              </select>
            </div>
          </div>

          <div className="lv-edit__bar">
            {saveDisabled && (
              <p className="lv-edit__need" role="status">
                {!form.bio.trim()
                  ? t("lvEditNeedBio")
                  : form.interests.length < MIN_INTERESTS
                    ? t("lvEditNeedInterests")
                    : t("lvEditNeedTags")}
              </p>
            )}
            <div className="flex gap-3 pt-2 lv-edit__actions">
            <button
              type="button"
              onClick={handleCancel}
              className="flex-1 py-3.5 rounded-2xl border border-white/12 text-foreground/85 font-light hover:bg-white/[0.04] transition-colors touch-manipulation"
            >
              {t("profileCancel")}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saveDisabled}
              className="ttm-brand-cta flex-1 py-3.5 rounded-2xl font-extralight disabled:opacity-40 touch-manipulation"
            >
              {t("profileSave")}
            </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className={cn("grid gap-3", desktopLayout ? "grid-cols-2" : "grid-cols-2")}>
            {[
              { label: t("profileEmail"), value: profile.email },
              {
                label: t("profileAge"),
                value: age != null ? `${age} ${t("profileYears")}` : "—",
              },
              { label: t("profileGender"), value: genderLabel(t, profile.gender) },
              { label: t("profileLookingFor"), value: lookingLabel(t, profile.lookingFor) },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl bg-foreground/[0.04] border border-white/10 px-3 py-3 backdrop-blur-md"
              >
                <p className="text-[10px] text-muted-foreground font-light uppercase tracking-wider mb-1">
                  {item.label}
                </p>
                <p className="text-sm font-light text-foreground/90 truncate">{item.value}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
            <p className="text-xs text-white/50 font-light">{t("profileDiscoverPrefsTitle")}</p>
            <div className={cn("grid gap-3", desktopLayout ? "grid-cols-2" : "grid-cols-2")}>
              {[
                {
                  label: t("datingPurposeLabel"),
                  value: purposeLabel(t, profile.purpose),
                },
                {
                  label: t("profileMaxDistance"),
                  value: `${profile.maxDistance ?? DEFAULT_MAX_DISTANCE_KM} ${t("discoverFiltersKm")}`,
                },
                {
                  label: `${t("discoverFiltersAgeFrom")} – ${t("discoverFiltersAgeTo")}`,
                  value: formatDiscoverAgeRange(profile.ageMin, profile.ageMax),
                },
                {
                  label: t("profileInterests"),
                  value:
                    profile.dbInterestIds && profile.dbInterestIds.length > 0
                      ? `${profile.dbInterestIds.length}`
                      : "—",
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl bg-foreground/[0.04] border border-white/10 px-3 py-3 backdrop-blur-md"
                >
                  <p className="text-[10px] text-muted-foreground font-light uppercase tracking-wider mb-1">
                    {item.label}
                  </p>
                  <p className="text-sm font-light text-foreground/90 truncate">{item.value}</p>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-muted-foreground font-light">{t("profileDiscoverAgeHint")}</p>
          </div>
        </div>
      )}
    </div>
  )

  // App: editing is its own calm screen (form only; no tabs, stats or achievements around it).
  if (inApp && section === "profile" && editing) {
    return (
      <div className="lv-edit">
        <h1 className="lv-edit__title kr-sky-display">{t("appMeEdit")}</h1>
        {profileDetailsCard}
        <PhotoVerificationBlock />
      </div>
    )
  }

  // Interests for the profile view: chosen on this device, else the ones saved on the server.
  const local = new Set<string>(INTERESTS.map((i) => i.id))
  const profileInterestLabels =
    profile.interests && profile.interests.length > 0
      ? profile.interests.map((id) => getInterestLabel(id, locale))
      : interestCatalog
          .filter((c) => (meUser?.interestIds ?? []).includes(c.id))
          .map((c) => (c.slug && local.has(c.slug) ? getInterestLabel(c.slug as InterestId, locale) : c.name))

  if (inApp && section === "profile" && !editing) {
    return (
      <AppProfileHome
        name={profile.name}
        age={profile.birthdate ? getAgeFromBirthdate(profile.birthdate) : null}
        photo={photos[0] ?? null}
        verified={Boolean(photoVerified || meUser?.photo_verified)}
        premium={isPremiumActive(profile)}
        expiresAt={meUser?.profileExpiresAt}
        city={profile.customCity?.trim() || (profile.cityId ? getCityLabel(profile.cityId, locale) : null)}
        strength={strength}
        bio={profile.bio}
        interests={profileInterestLabels}
        onEdit={() => setEditing(true)}
        onLogout={handleLogout}
      />
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        "w-full",
        isDesktop && section === "profile" && editing && "ttm-profile-screen--editing"
      )}
    >
      <AnimatePresence>
        {savedFlash && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="mb-4 rounded-2xl border border-white/16 bg-gradient-to-r from-white/08 to-white/10 px-4 py-3 text-center text-sm font-light text-white/80 shadow-[0_12px_40px_-20px_rgba(255,255,255,0.35)]"
          >
            {t("profileSaved")}
          </motion.div>
        )}
      </AnimatePresence>

      <ProfileTabs
        active={section}
        onChange={setSection}
        premiumActive={isPremiumActive(profile)}
      />

      {section === "premium" ? (
        <div className={cn(isDesktop && "ttm-profile-desktop__premium")}>
          <ProfilePremiumPanel profile={profile} onProfileUpdate={setProfile} />
        </div>
      ) : desktopLayout ? (
        <div className="ttm-profile-desktop__stack">
          {profilePresenceHero ? (
            <div className="ttm-profile-desktop__hero">{profilePresenceHero}</div>
          ) : null}
          <div className="ttm-profile-desktop__columns">
            <div className="ttm-profile-desktop__col ttm-profile-desktop__col--main">
              {profileDetailsCard}
              {profileFooter}
            </div>
            <div className="ttm-profile-desktop__col ttm-profile-desktop__col--side">
              {profileSecondaryBlocks}
            </div>
          </div>
        </div>
      ) : (
        <>
          {profileAside}
          {profileDetailsCard}
          {profileFooter}
        </>
      )}

    </motion.div>
  )
}
