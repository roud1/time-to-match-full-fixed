import type { Locale } from "@/client/lib/i18n"
import type { SwipeProfile } from "@/client/lib/demo-profiles"
import { PULSE_PROFILE_ID } from "@/client/lib/pulse/constants"

const COPY: Record<Locale, { name: string; bio: string }> = {
  ru: {
    name: "Kairo AI",
    bio: "AI-гид Kairo — помогу с диалогами, идеями для сообщений и настроением связи.",
  },
  uk: {
    name: "Kairo AI",
    bio: "AI-гід Kairo — допоможу з діалогами, ідеями для повідомлень і настроєм зв'язку.",
  },
  en: {
    name: "Kairo AI",
    bio: "Kairo AI guide — here for conversation ideas, tone, and connection rhythm.",
  },
  de: {
    name: "Kairo AI",
    bio: "Kairo KI-Begleiter — für Gesprächsideen und Verbindungsrhythmus.",
  },
  es: {
    name: "Kairo AI",
    bio: "Guía IA de Kairo — ideas de conversación y ritmo de conexión.",
  },
  pl: {
    name: "Kairo AI",
    bio: "AI-przewodnik Kairo — pomysły na rozmowę i rytm relacji.",
  },
  fr: {
    name: "Kairo AI",
    bio: "Guide IA Kairo — idées de messages et rythme de connexion.",
  },
  it: {
    name: "Kairo AI",
    bio: "Guida AI Kairo — idee per i messaggi e il ritmo della connessione.",
  },
  tr: {
    name: "Kairo AI",
    bio: "Kairo AI rehberi — sohbet fikirleri ve bağ ritmi.",
  },
}

export function getPulseProfile(locale: Locale): SwipeProfile {
  const copy = COPY[locale] ?? COPY.en
  return {
    id: PULSE_PROFILE_ID,
    name: copy.name,
    age: 0,
    gender: "female",
    location: "AI",
    distance: "",
    image: "/images/pulse-avatar.svg",
    images: ["/images/pulse-avatar.svg"],
    timeLeft: "—",
    bio: copy.bio,
    about: copy.bio,
    interests: [],
    lat: 0,
    lng: 0,
  }
}
