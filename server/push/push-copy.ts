/**
 * Short texts for instant push notifications in the 9 app languages.
 * Message pushes never contain the message text (lock screen privacy); like pushes never name the
 * person (who liked you is a Premium feature in the app).
 */

export type PushKind = "like" | "match" | "message" | "restored" | "game"

const LANGS = ["ru", "uk", "en", "de", "es", "pl", "fr", "it", "tr"] as const
export type PushLang = (typeof LANGS)[number]

const TEXT: Record<PushLang, Record<PushKind, { title: string; body: string }>> = {
  ru: {
    like: { title: "Вам поставили лайк ❤️", body: "Кто-то заинтересовался вами. Загляните в Kairo." },
    match: { title: "Новый мэтч с {name}!", body: "У вас 24 часа, чтобы начать разговор." },
    message: { title: "{name}", body: "Новое сообщение" },
    restored: { title: "{name} вернул(а) ваш мэтч", body: "У вас снова 24 часа — продолжите разговор." },
    game: { title: "{name} зовёт вас сыграть 🎲", body: "Откройте чат — игра для двоих уже ждёт." },
  },
  uk: {
    like: { title: "Вам поставили лайк ❤️", body: "Хтось зацікавився вами. Загляньте в Kairo." },
    match: { title: "Новий метч з {name}!", body: "У вас 24 години, щоб почати розмову." },
    message: { title: "{name}", body: "Нове повідомлення" },
    restored: { title: "{name} повернув(ла) ваш метч", body: "У вас знову 24 години — продовжте розмову." },
    game: { title: "{name} кличе вас пограти 🎲", body: "Відкрийте чат — гра для двох уже чекає." },
  },
  en: {
    like: { title: "Someone liked you ❤️", body: "Someone is interested in you. Open Kairo to see more." },
    match: { title: "New match with {name}!", body: "You have 24 hours to start the conversation." },
    message: { title: "{name}", body: "New message" },
    restored: { title: "{name} brought your match back", body: "You have 24 hours again — continue the conversation." },
    game: { title: "{name} invited you to play 🎲", body: "Open the chat — a game for two is waiting." },
  },
  de: {
    like: { title: "Jemand mag dich ❤️", body: "Jemand interessiert sich für dich. Schau in Kairo vorbei." },
    match: { title: "Neues Match mit {name}!", body: "Ihr habt 24 Stunden, um das Gespräch zu beginnen." },
    message: { title: "{name}", body: "Neue Nachricht" },
    restored: { title: "{name} hat euer Match zurückgeholt", body: "Ihr habt wieder 24 Stunden – setzt das Gespräch fort." },
    game: { title: "{name} lädt dich zum Spielen ein 🎲", body: "Öffne den Chat – ein Spiel zu zweit wartet." },
  },
  es: {
    like: { title: "Le gustas a alguien ❤️", body: "Alguien está interesado en ti. Abre Kairo." },
    match: { title: "¡Nuevo match con {name}!", body: "Tenéis 24 horas para empezar a hablar." },
    message: { title: "{name}", body: "Nuevo mensaje" },
    restored: { title: "{name} ha recuperado vuestro match", body: "Volvéis a tener 24 horas: seguid hablando." },
    game: { title: "{name} te invita a jugar 🎲", body: "Abre el chat: un juego para dos te espera." },
  },
  pl: {
    like: { title: "Ktoś Cię polubił ❤️", body: "Ktoś się Tobą zainteresował. Zajrzyj do Kairo." },
    match: { title: "Nowa para z {name}!", body: "Macie 24 godziny, żeby zacząć rozmowę." },
    message: { title: "{name}", body: "Nowa wiadomość" },
    restored: { title: "{name} przywrócił(a) waszą parę", body: "Znów macie 24 godziny — kontynuujcie rozmowę." },
    game: { title: "{name} zaprasza Cię do gry 🎲", body: "Otwórz czat — gra dla dwojga już czeka." },
  },
  fr: {
    like: { title: "Quelqu'un vous a liké ❤️", body: "Quelqu'un s'intéresse à vous. Ouvrez Kairo." },
    match: { title: "Nouveau match avec {name} !", body: "Vous avez 24 heures pour lancer la conversation." },
    message: { title: "{name}", body: "Nouveau message" },
    restored: { title: "{name} a ramené votre match", body: "Vous avez de nouveau 24 heures : reprenez la conversation." },
    game: { title: "{name} vous invite à jouer 🎲", body: "Ouvrez la conversation : un jeu à deux vous attend." },
  },
  it: {
    like: { title: "Piaci a qualcuno ❤️", body: "Qualcuno è interessato a te. Apri Kairo." },
    match: { title: "Nuovo match con {name}!", body: "Avete 24 ore per iniziare a parlare." },
    message: { title: "{name}", body: "Nuovo messaggio" },
    restored: { title: "{name} ha ripristinato il vostro match", body: "Avete di nuovo 24 ore: continuate a parlare." },
    game: { title: "{name} ti invita a giocare 🎲", body: "Apri la chat: un gioco per due ti aspetta." },
  },
  tr: {
    like: { title: "Biri seni beğendi ❤️", body: "Biri seninle ilgileniyor. Kairo'yu aç." },
    match: { title: "{name} ile yeni eşleşme!", body: "Sohbete başlamak için 24 saatiniz var." },
    message: { title: "{name}", body: "Yeni mesaj" },
    restored: { title: "{name} eşleşmenizi geri getirdi", body: "Yine 24 saatiniz var — sohbete devam edin." },
    game: { title: "{name} seni oyuna davet etti 🎲", body: "Sohbeti aç — iki kişilik bir oyun seni bekliyor." },
  },
}

export function pushLang(raw: string | null | undefined): PushLang {
  const l = (raw ?? "").slice(0, 2).toLowerCase()
  return (LANGS as readonly string[]).includes(l) ? (l as PushLang) : "en"
}

export function pushText(kind: PushKind, lang: PushLang, name: string | null): { title: string; body: string } {
  const t = TEXT[lang][kind]
  const who = (name ?? "").trim().split(/\s+/)[0] || "Kairo"
  return { title: t.title.replace("{name}", who), body: t.body.replace("{name}", who) }
}
