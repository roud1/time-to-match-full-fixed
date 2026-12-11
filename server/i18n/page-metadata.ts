import type { Metadata } from "next"
import { headers } from "next/headers"
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/client/lib/i18n/config"

/**
 * Browser-tab / task-switcher titles in the visitor's language.
 * The root layout adds " · Kairo" through its title template, so titles here are bare.
 */
export type PageKey =
  | "site"
  | "login"
  | "register"
  | "forgotPassword"
  | "resetPassword"
  | "welcome"
  | "feed"
  | "profile"
  | "blindDate"

type Entry = { title: string; description: string }

const PAGES: Record<PageKey, Record<Locale, Entry>> = {
  site: {
    ru: { title: "Kairo — мэтч живёт 24 часа", description: "Знакомства, где у каждого мэтча есть 24 часа, чтобы начать разговор." },
    uk: { title: "Kairo — метч живе 24 години", description: "Знайомства, де кожен метч має 24 години, щоб почати розмову." },
    en: { title: "Kairo — every match lives 24 hours", description: "Dating where every match has 24 hours to start a conversation." },
    de: { title: "Kairo — jedes Match lebt 24 Stunden", description: "Dating, bei dem jedes Match 24 Stunden hat, um ein Gespräch zu beginnen." },
    es: { title: "Kairo — cada match dura 24 horas", description: "Citas donde cada match tiene 24 horas para empezar a hablar." },
    pl: { title: "Kairo — każdy match żyje 24 godziny", description: "Randki, w których każdy match ma 24 godziny na rozpoczęcie rozmowy." },
    fr: { title: "Kairo — chaque match dure 24 heures", description: "Des rencontres où chaque match a 24 heures pour lancer la conversation." },
    it: { title: "Kairo — ogni match dura 24 ore", description: "Incontri in cui ogni match ha 24 ore per iniziare a parlare." },
    tr: { title: "Kairo — her eşleşme 24 saat yaşar", description: "Her eşleşmenin sohbet başlatmak için 24 saati olduğu tanışma uygulaması." },
  },
  login: {
    ru: { title: "Вход", description: "Войдите в аккаунт и продолжите знакомства." },
    uk: { title: "Вхід", description: "Увійдіть в акаунт і продовжуйте знайомства." },
    en: { title: "Log in", description: "Log in to your account and keep meeting people." },
    de: { title: "Anmelden", description: "Melde dich an und lerne weiter Menschen kennen." },
    es: { title: "Iniciar sesión", description: "Inicia sesión y sigue conociendo gente." },
    pl: { title: "Logowanie", description: "Zaloguj się i poznawaj kolejne osoby." },
    fr: { title: "Connexion", description: "Connecte-toi et continue à faire des rencontres." },
    it: { title: "Accedi", description: "Accedi e continua a conoscere persone." },
    tr: { title: "Giriş", description: "Hesabına giriş yap ve yeni insanlarla tanışmaya devam et." },
  },
  register: {
    ru: { title: "Регистрация", description: "Создайте профиль — у каждого мэтча будет 24 часа." },
    uk: { title: "Реєстрація", description: "Створіть профіль — кожен метч матиме 24 години." },
    en: { title: "Sign up", description: "Create a profile — every match gets 24 hours." },
    de: { title: "Registrieren", description: "Erstelle ein Profil — jedes Match bekommt 24 Stunden." },
    es: { title: "Registro", description: "Crea un perfil: cada match tiene 24 horas." },
    pl: { title: "Rejestracja", description: "Utwórz profil — każdy match dostaje 24 godziny." },
    fr: { title: "Inscription", description: "Crée ton profil : chaque match a 24 heures." },
    it: { title: "Registrati", description: "Crea un profilo: ogni match ha 24 ore." },
    tr: { title: "Kayıt ol", description: "Profil oluştur — her eşleşmenin 24 saati var." },
  },
  forgotPassword: {
    ru: { title: "Сброс пароля", description: "Получите ссылку для сброса пароля." },
    uk: { title: "Скидання пароля", description: "Отримайте посилання для скидання пароля." },
    en: { title: "Reset password", description: "Get a link to reset your password." },
    de: { title: "Passwort zurücksetzen", description: "Erhalte einen Link zum Zurücksetzen deines Passworts." },
    es: { title: "Restablecer contraseña", description: "Recibe un enlace para restablecer tu contraseña." },
    pl: { title: "Reset hasła", description: "Otrzymaj link do zresetowania hasła." },
    fr: { title: "Réinitialiser le mot de passe", description: "Reçois un lien pour réinitialiser ton mot de passe." },
    it: { title: "Reimposta password", description: "Ricevi un link per reimpostare la password." },
    tr: { title: "Şifre sıfırlama", description: "Şifreni sıfırlamak için bir bağlantı al." },
  },
  resetPassword: {
    ru: { title: "Новый пароль", description: "Задайте новый пароль." },
    uk: { title: "Новий пароль", description: "Задайте новий пароль." },
    en: { title: "New password", description: "Set a new password." },
    de: { title: "Neues Passwort", description: "Lege ein neues Passwort fest." },
    es: { title: "Nueva contraseña", description: "Establece una nueva contraseña." },
    pl: { title: "Nowe hasło", description: "Ustaw nowe hasło." },
    fr: { title: "Nouveau mot de passe", description: "Choisis un nouveau mot de passe." },
    it: { title: "Nuova password", description: "Imposta una nuova password." },
    tr: { title: "Yeni şifre", description: "Yeni bir şifre belirle." },
  },
  welcome: {
    ru: { title: "Добро пожаловать", description: "Профиль готов. У каждого мэтча — 24 часа, чтобы начать разговор." },
    uk: { title: "Ласкаво просимо", description: "Профіль готовий. Кожен метч має 24 години, щоб почати розмову." },
    en: { title: "Welcome", description: "Your profile is ready. Every match has 24 hours to start talking." },
    de: { title: "Willkommen", description: "Dein Profil ist fertig. Jedes Match hat 24 Stunden für den ersten Schritt." },
    es: { title: "Bienvenida", description: "Tu perfil está listo. Cada match tiene 24 horas para empezar a hablar." },
    pl: { title: "Witamy", description: "Profil gotowy. Każdy match ma 24 godziny na rozmowę." },
    fr: { title: "Bienvenue", description: "Ton profil est prêt. Chaque match a 24 heures pour lancer la conversation." },
    it: { title: "Benvenuto", description: "Il profilo è pronto. Ogni match ha 24 ore per iniziare a parlare." },
    tr: { title: "Hoş geldin", description: "Profilin hazır. Her eşleşmenin sohbet için 24 saati var." },
  },
  feed: {
    ru: { title: "Лента", description: "Подборка дня, лайки, чаты и карта людей рядом." },
    uk: { title: "Стрічка", description: "Добірка дня, вподобання, чати й мапа людей поруч." },
    en: { title: "Feed", description: "Today’s picks, likes, chats and a map of people nearby." },
    de: { title: "Feed", description: "Auswahl des Tages, Likes, Chats und eine Karte mit Menschen in der Nähe." },
    es: { title: "Inicio", description: "Selección del día, likes, chats y un mapa de gente cerca." },
    pl: { title: "Kanał", description: "Wybór dnia, polubienia, czaty i mapa osób w pobliżu." },
    fr: { title: "Fil", description: "Sélection du jour, likes, discussions et carte des personnes à proximité." },
    it: { title: "Feed", description: "Selezione del giorno, like, chat e mappa delle persone vicine." },
    tr: { title: "Akış", description: "Günün seçkisi, beğeniler, sohbetler ve yakındaki insanların haritası." },
  },
  profile: {
    ru: { title: "Мой профиль", description: "Фото, интересы и настройки профиля." },
    uk: { title: "Мій профіль", description: "Фото, інтереси та налаштування профілю." },
    en: { title: "My profile", description: "Photos, interests and profile settings." },
    de: { title: "Mein Profil", description: "Fotos, Interessen und Profileinstellungen." },
    es: { title: "Mi perfil", description: "Fotos, intereses y ajustes del perfil." },
    pl: { title: "Mój profil", description: "Zdjęcia, zainteresowania i ustawienia profilu." },
    fr: { title: "Mon profil", description: "Photos, centres d’intérêt et réglages du profil." },
    it: { title: "Il mio profilo", description: "Foto, interessi e impostazioni del profilo." },
    tr: { title: "Profilim", description: "Fotoğraflar, ilgi alanları ve profil ayarları." },
  },
  blindDate: {
    ru: { title: "Свидание вслепую", description: "Сначала разговор, потом фото." },
    uk: { title: "Побачення наосліп", description: "Спершу розмова, потім фото." },
    en: { title: "Blind date", description: "Talk first, see later." },
    de: { title: "Blind Date", description: "Erst reden, dann sehen." },
    es: { title: "Cita a ciegas", description: "Primero hablar, después ver." },
    pl: { title: "Randka w ciemno", description: "Najpierw rozmowa, potem zdjęcia." },
    fr: { title: "Rendez-vous à l’aveugle", description: "D’abord parler, ensuite se voir." },
    it: { title: "Appuntamento al buio", description: "Prima parlare, poi vedersi." },
    tr: { title: "Kör randevu", description: "Önce konuş, sonra gör." },
  },
}

export function pageMetadataFor(key: PageKey, locale: Locale): Entry {
  return PAGES[key][locale] ?? PAGES[key][DEFAULT_LOCALE]
}

/** Locale forwarded by the middleware (from the ttm-locale cookie or Accept-Language). */
export async function requestLocale(): Promise<Locale> {
  const value = (await headers()).get("x-locale")
  return value && isLocale(value) ? value : DEFAULT_LOCALE
}

export async function localizedPageMetadata(key: PageKey): Promise<Metadata> {
  const { title, description } = pageMetadataFor(key, await requestLocale())
  return { title, description }
}
