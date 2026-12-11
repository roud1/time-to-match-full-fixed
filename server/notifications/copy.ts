import type { NotificationDeliveryContent, NotificationType } from "@/server/notifications/types"
import { discoverIdToNumeric } from "@/client/lib/discover/map-profile"
import { pushLang, type PushLang } from "@/server/push/push-copy"

/** Scheduled reminders (push + email) come in the same 9 languages as the app. */
export type NotificationLocale = PushLang

function chatHref(origin: string, peerUserId: string | null): string {
  if (!peerUserId) return `${origin}/app?tab=chat`
  return `${origin}/app?tab=chat&with=${discoverIdToNumeric(peerUserId)}`
}

type Text = { title: string; body: string }

/** {name} is the other person's first name, {h} the number of hours. */
type Templates = {
  peerFallback: string
  openProfile: string
  openChat: string
  profile12: Text
  profile6: Text
  profile1: Text
  profileHours: Text
  newMatch: Text
  liked: Text
  urgencyLastHour: Text
  urgency: Text
  expiring6: Text
  expiring1: Text
  expiringHours: Text
}

const TEMPLATES: Record<NotificationLocale, Templates> = {
  ru: {
    peerFallback: "собеседником",
    openProfile: "Открыть профиль",
    openChat: "Открыть чат",
    profile12: {
      title: "Твоя анкета скоро исчезнет — успей создать момент",
      body: "Твоя анкета тает, как утренний туман. Осталось полдня — продли, пока тебя ещё видят.",
    },
    profile6: {
      title: "Твоя анкета скоро исчезнет — успей создать момент",
      body: "Всего 6 часов, чтобы найти отклик. Время утекает — открой профиль.",
    },
    profile1: {
      title: "Последний час для твоей анкеты",
      body: "Последний час. Потом анкета исчезнет, как сон. Успей перевернуть часы.",
    },
    profileHours: {
      title: "Твоя анкета скоро исчезнет",
      body: "До конца срока анкеты осталось около {h} ч. Продли, чтобы оставаться в ленте.",
    },
    newMatch: { title: "Новый мэтч с {name}!", body: "У вас 24 часа, чтобы зажечь диалог. Напишите первым." },
    liked: {
      title: "Кто-то поставил вам лайк",
      body: "{name} заинтересован(а) в вас. Откройте раздел «Лайки», чтобы ответить взаимностью.",
    },
    urgencyLastHour: { title: "Последний час с {name}", body: "Остался час, чтобы не потерять мэтч с {name}. Ответь сейчас." },
    urgency: {
      title: "Время уходит — {name} ждёт ответа",
      body: "Прошло 12 часов без ответа. Мэтч с {name} скоро исчезнет — напиши первым.",
    },
    expiring6: { title: "Мэтч с {name} догорает", body: "Мэтч с {name} на грани. Шесть часов до темноты — загляни в чат." },
    expiring1: {
      title: "Последний час с {name}",
      body: "Остался час, чтобы не потерять {name}. Заморозь мгновение или напиши прямо сейчас.",
    },
    expiringHours: {
      title: "Мэтч с {name} догорает. Сохрани его",
      body: "Связь с {name} закончится примерно через {h} ч. Загляните в чат, пока пламя живо.",
    },
  },
  uk: {
    peerFallback: "співрозмовником",
    openProfile: "Відкрити профіль",
    openChat: "Відкрити чат",
    profile12: {
      title: "Твоя анкета скоро зникне — встигни створити момент",
      body: "Твоя анкета тане, як ранковий туман. Залишилося пів дня — продовж, поки тебе ще бачать.",
    },
    profile6: {
      title: "Твоя анкета скоро зникне — встигни створити момент",
      body: "Лише 6 годин, щоб знайти відгук. Час спливає — відкрий профіль.",
    },
    profile1: {
      title: "Остання година для твоєї анкети",
      body: "Остання година. Потім анкета зникне, як сон. Встигни перевернути годинник.",
    },
    profileHours: {
      title: "Твоя анкета скоро зникне",
      body: "До кінця терміну анкети залишилося близько {h} год. Продовж, щоб залишатися у стрічці.",
    },
    newMatch: { title: "Новий метч із {name}!", body: "У вас 24 години, щоб почати розмову. Напишіть першими." },
    liked: {
      title: "Хтось вподобав вас",
      body: "{name} цікавиться вами. Відкрийте розділ «Вподобання», щоб відповісти взаємністю.",
    },
    urgencyLastHour: { title: "Остання година з {name}", body: "Залишилася година, щоб не втратити метч із {name}. Відповідай зараз." },
    urgency: {
      title: "Час спливає — {name} чекає на відповідь",
      body: "Минуло 12 годин без відповіді. Метч із {name} скоро зникне — напиши першим.",
    },
    expiring6: { title: "Метч із {name} догорає", body: "Метч із {name} на межі. Шість годин до темряви — зазирни в чат." },
    expiring1: {
      title: "Остання година з {name}",
      body: "Залишилася година, щоб не втратити {name}. Заморозь мить або напиши просто зараз.",
    },
    expiringHours: {
      title: "Метч із {name} догорає. Збережи його",
      body: "Зв’язок із {name} завершиться приблизно за {h} год. Зазирніть у чат, поки полум’я живе.",
    },
  },
  en: {
    peerFallback: "your match",
    openProfile: "Open profile",
    openChat: "Open chat",
    profile12: {
      title: "Your profile fades soon — make the moment count",
      body: "Your profile is melting away like morning mist. Half a day left — extend it while you're still visible.",
    },
    profile6: {
      title: "Your profile fades soon — make the moment count",
      body: "Only 6 hours left to get a response. Time is slipping — open your profile.",
    },
    profile1: { title: "Last hour for your profile", body: "One hour left. Then your profile vanishes like a dream. Extend it now." },
    profileHours: {
      title: "Your profile is expiring soon",
      body: "About {h}h left on your profile. Extend it to stay in the feed.",
    },
    newMatch: { title: "New match with {name}!", body: "You have 24 hours to spark a conversation. Send the first message." },
    liked: { title: "Someone liked you", body: "{name} is interested in you. Open Likes to match back." },
    urgencyLastHour: { title: "Last hour with {name}", body: "One hour left to save your match with {name}. Reply now." },
    urgency: {
      title: "Time is running out — {name} is waiting",
      body: "12 hours without a reply. Your match with {name} is about to expire — message first.",
    },
    expiring6: { title: "Match with {name} is fading", body: "Your match with {name} is on the edge. Six hours left — open the chat." },
    expiring1: { title: "Last hour with {name}", body: "One hour left to keep {name}. Freeze the moment or message right now." },
    expiringHours: {
      title: "Save your match with {name}",
      body: "Your connection with {name} ends in about {h}h. Open chat while the spark is alive.",
    },
  },
  de: {
    peerFallback: "deinem Match",
    openProfile: "Profil öffnen",
    openChat: "Chat öffnen",
    profile12: {
      title: "Dein Profil verschwindet bald — nutze den Moment",
      body: "Dein Profil verblasst wie Morgennebel. Noch ein halber Tag — verlängere es, solange man dich sieht.",
    },
    profile6: {
      title: "Dein Profil verschwindet bald — nutze den Moment",
      body: "Nur noch 6 Stunden für eine Antwort. Die Zeit läuft — öffne dein Profil.",
    },
    profile1: {
      title: "Letzte Stunde für dein Profil",
      body: "Noch eine Stunde. Dann verschwindet dein Profil wie ein Traum. Verlängere es jetzt.",
    },
    profileHours: {
      title: "Dein Profil läuft bald ab",
      body: "Dein Profil läuft in etwa {h} Std. ab. Verlängere es, um im Feed zu bleiben.",
    },
    newMatch: { title: "Neues Match mit {name}!", body: "Ihr habt 24 Stunden für ein Gespräch. Schreib als Erste·r." },
    liked: { title: "Jemand mag dich", body: "{name} interessiert sich für dich. Öffne „Likes“, um zurückzuliken." },
    urgencyLastHour: { title: "Letzte Stunde mit {name}", body: "Noch eine Stunde, um dein Match mit {name} zu retten. Antworte jetzt." },
    urgency: {
      title: "Die Zeit läuft — {name} wartet",
      body: "12 Stunden ohne Antwort. Dein Match mit {name} läuft bald ab — schreib zuerst.",
    },
    expiring6: { title: "Das Match mit {name} verglüht", body: "Dein Match mit {name} steht auf der Kippe. Noch sechs Stunden — öffne den Chat." },
    expiring1: { title: "Letzte Stunde mit {name}", body: "Noch eine Stunde, um {name} nicht zu verlieren. Schreib jetzt." },
    expiringHours: {
      title: "Rette dein Match mit {name}",
      body: "Eure Verbindung endet in etwa {h} Std. Öffne den Chat, solange der Funke lebt.",
    },
  },
  es: {
    peerFallback: "tu match",
    openProfile: "Abrir perfil",
    openChat: "Abrir chat",
    profile12: {
      title: "Tu perfil desaparecerá pronto: aprovecha el momento",
      body: "Tu perfil se desvanece como la niebla de la mañana. Queda medio día: amplíalo mientras aún te ven.",
    },
    profile6: {
      title: "Tu perfil desaparecerá pronto: aprovecha el momento",
      body: "Solo quedan 6 horas para recibir respuesta. El tiempo vuela: abre tu perfil.",
    },
    profile1: {
      title: "Última hora para tu perfil",
      body: "Queda una hora. Después tu perfil desaparecerá como un sueño. Amplíalo ahora.",
    },
    profileHours: {
      title: "Tu perfil caduca pronto",
      body: "A tu perfil le quedan unas {h} h. Amplíalo para seguir en el inicio.",
    },
    newMatch: { title: "¡Nuevo match con {name}!", body: "Tenéis 24 horas para empezar a hablar. Escribe tú primero." },
    liked: { title: "Le gustas a alguien", body: "{name} está interesado/a en ti. Abre «Likes» para devolver el like." },
    urgencyLastHour: { title: "Última hora con {name}", body: "Queda una hora para no perder tu match con {name}. Responde ahora." },
    urgency: {
      title: "Se acaba el tiempo: {name} espera respuesta",
      body: "12 horas sin respuesta. Tu match con {name} está a punto de caducar: escribe tú primero.",
    },
    expiring6: { title: "El match con {name} se apaga", body: "Tu match con {name} está al límite. Quedan seis horas: abre el chat." },
    expiring1: { title: "Última hora con {name}", body: "Queda una hora para no perder a {name}. Escribe ahora mismo." },
    expiringHours: {
      title: "Salva tu match con {name}",
      body: "Vuestra conexión termina en unas {h} h. Abre el chat mientras la chispa sigue viva.",
    },
  },
  pl: {
    peerFallback: "twoim matchem",
    openProfile: "Otwórz profil",
    openChat: "Otwórz czat",
    profile12: {
      title: "Twój profil wkrótce zniknie — wykorzystaj chwilę",
      body: "Twój profil topnieje jak poranna mgła. Zostało pół dnia — przedłuż go, póki cię widać.",
    },
    profile6: {
      title: "Twój profil wkrótce zniknie — wykorzystaj chwilę",
      body: "Tylko 6 godzin na odpowiedź. Czas ucieka — otwórz profil.",
    },
    profile1: {
      title: "Ostatnia godzina twojego profilu",
      body: "Została godzina. Potem profil zniknie jak sen. Przedłuż go teraz.",
    },
    profileHours: {
      title: "Twój profil wkrótce wygaśnie",
      body: "Do końca ważności profilu zostało około {h} godz. Przedłuż go, aby zostać w kanale.",
    },
    newMatch: { title: "Nowy match z {name}!", body: "Macie 24 godziny, żeby zacząć rozmowę. Napisz pierwszy/pierwsza." },
    liked: { title: "Ktoś cię polubił", body: "{name} jest tobą zainteresowany/a. Otwórz „Polubienia”, aby odwzajemnić." },
    urgencyLastHour: { title: "Ostatnia godzina z {name}", body: "Została godzina, by nie stracić matcha z {name}. Odpowiedz teraz." },
    urgency: {
      title: "Czas ucieka — {name} czeka na odpowiedź",
      body: "12 godzin bez odpowiedzi. Match z {name} wkrótce wygaśnie — napisz pierwszy/pierwsza.",
    },
    expiring6: { title: "Match z {name} gaśnie", body: "Match z {name} jest na krawędzi. Zostało sześć godzin — zajrzyj do czatu." },
    expiring1: { title: "Ostatnia godzina z {name}", body: "Została godzina, by nie stracić {name}. Napisz teraz." },
    expiringHours: {
      title: "Ocal match z {name}",
      body: "Wasze połączenie skończy się za około {h} godz. Zajrzyj do czatu, póki iskra żyje.",
    },
  },
  fr: {
    peerFallback: "ton match",
    openProfile: "Ouvrir le profil",
    openChat: "Ouvrir la discussion",
    profile12: {
      title: "Ton profil va bientôt disparaître — profite du moment",
      body: "Ton profil s’efface comme la brume du matin. Il reste une demi-journée : prolonge-le tant qu’on te voit.",
    },
    profile6: {
      title: "Ton profil va bientôt disparaître — profite du moment",
      body: "Plus que 6 heures pour obtenir une réponse. Le temps file : ouvre ton profil.",
    },
    profile1: {
      title: "Dernière heure pour ton profil",
      body: "Plus qu’une heure. Ensuite ton profil disparaîtra comme un rêve. Prolonge-le maintenant.",
    },
    profileHours: {
      title: "Ton profil expire bientôt",
      body: "Il reste environ {h} h à ton profil. Prolonge-le pour rester dans le fil.",
    },
    newMatch: { title: "Nouveau match avec {name} !", body: "Vous avez 24 heures pour lancer la conversation. Écris en premier." },
    liked: { title: "Quelqu’un t’a liké", body: "{name} s’intéresse à toi. Ouvre « Likes » pour répondre." },
    urgencyLastHour: { title: "Dernière heure avec {name}", body: "Plus qu’une heure pour sauver ton match avec {name}. Réponds maintenant." },
    urgency: {
      title: "Le temps presse — {name} attend ta réponse",
      body: "12 heures sans réponse. Ton match avec {name} va bientôt expirer — écris en premier.",
    },
    expiring6: { title: "Le match avec {name} s’éteint", body: "Ton match avec {name} ne tient qu’à un fil. Plus que six heures — ouvre la discussion." },
    expiring1: { title: "Dernière heure avec {name}", body: "Plus qu’une heure pour ne pas perdre {name}. Écris tout de suite." },
    expiringHours: {
      title: "Sauve ton match avec {name}",
      body: "Votre lien se termine dans environ {h} h. Ouvre la discussion tant que l’étincelle est là.",
    },
  },
  it: {
    peerFallback: "il tuo match",
    openProfile: "Apri profilo",
    openChat: "Apri chat",
    profile12: {
      title: "Il tuo profilo sta per sparire: cogli l’attimo",
      body: "Il tuo profilo svanisce come la nebbia del mattino. Manca mezza giornata: estendilo finché ti vedono.",
    },
    profile6: {
      title: "Il tuo profilo sta per sparire: cogli l’attimo",
      body: "Solo 6 ore per ricevere una risposta. Il tempo scorre: apri il profilo.",
    },
    profile1: {
      title: "Ultima ora per il tuo profilo",
      body: "Manca un’ora. Poi il profilo sparirà come un sogno. Estendilo ora.",
    },
    profileHours: {
      title: "Il tuo profilo scade presto",
      body: "Al tuo profilo restano circa {h} ore. Estendilo per restare nel feed.",
    },
    newMatch: { title: "Nuovo match con {name}!", body: "Avete 24 ore per iniziare a parlare. Scrivi per primo/a." },
    liked: { title: "Piaci a qualcuno", body: "{name} è interessato/a a te. Apri «Like» per ricambiare." },
    urgencyLastHour: { title: "Ultima ora con {name}", body: "Manca un’ora per non perdere il match con {name}. Rispondi ora." },
    urgency: {
      title: "Il tempo stringe: {name} aspetta una risposta",
      body: "12 ore senza risposta. Il match con {name} sta per scadere: scrivi per primo/a.",
    },
    expiring6: { title: "Il match con {name} si sta spegnendo", body: "Il match con {name} è al limite. Mancano sei ore: apri la chat." },
    expiring1: { title: "Ultima ora con {name}", body: "Manca un’ora per non perdere {name}. Scrivi subito." },
    expiringHours: {
      title: "Salva il tuo match con {name}",
      body: "Il vostro legame finisce tra circa {h} ore. Apri la chat finché la scintilla è viva.",
    },
  },
  tr: {
    peerFallback: "eşleşmen",
    openProfile: "Profili aç",
    openChat: "Sohbeti aç",
    profile12: {
      title: "Profilin yakında kaybolacak — anı yakala",
      body: "Profilin sabah sisi gibi eriyor. Yarım gün kaldı — hâlâ görünürken uzat.",
    },
    profile6: {
      title: "Profilin yakında kaybolacak — anı yakala",
      body: "Yanıt almak için yalnızca 6 saat kaldı. Zaman akıyor — profilini aç.",
    },
    profile1: { title: "Profilin için son saat", body: "Bir saat kaldı. Sonra profilin bir rüya gibi kaybolacak. Şimdi uzat." },
    profileHours: {
      title: "Profilinin süresi yakında doluyor",
      body: "Profilinin süresinin dolmasına yaklaşık {h} saat var. Akışta kalmak için uzat.",
    },
    newMatch: { title: "{name} ile yeni eşleşme!", body: "Sohbet başlatmak için 24 saatiniz var. İlk mesajı sen gönder." },
    liked: { title: "Biri seni beğendi", body: "{name} seninle ilgileniyor. Karşılık vermek için Beğeniler'i aç." },
    urgencyLastHour: { title: "{name} ile son saat", body: "{name} ile eşleşmeni kaybetmemek için bir saat kaldı. Şimdi yanıtla." },
    urgency: {
      title: "Zaman daralıyor — {name} yanıt bekliyor",
      body: "12 saattir yanıt yok. {name} ile eşleşmen yakında sona erecek — ilk sen yaz.",
    },
    expiring6: { title: "{name} ile eşleşme sönüyor", body: "{name} ile eşleşmen pamuk ipliğine bağlı. Altı saat kaldı — sohbeti aç." },
    expiring1: { title: "{name} ile son saat", body: "{name} kişisini kaybetmemek için bir saat kaldı. Hemen yaz." },
    expiringHours: {
      title: "{name} ile eşleşmeni kurtar",
      body: "Bağlantınız yaklaşık {h} saat içinde bitiyor. Kıvılcım sönmeden sohbeti aç.",
    },
  },
}

function fill(text: Text, name: string, hours: number): Text {
  const apply = (s: string) => s.replaceAll("{name}", name).replaceAll("{h}", String(hours))
  return { title: apply(text.title), body: apply(text.body) }
}

const COPY: Record<
  NotificationLocale,
  {
    profileExpiring: (leadHours: number) => Text
    newMatch: (name: string) => Text
    someoneLikedYou: (name: string) => Text
    matchUrgency: (name: string, leadHours: number) => Text
    matchExpiring: (name: string, leadHours: number) => Text
    peerFallback: string
    openProfile: string
    openChat: string
  }
> = Object.fromEntries(
  Object.entries(TEMPLATES).map(([locale, t]) => [
    locale,
    {
      peerFallback: t.peerFallback,
      openProfile: t.openProfile,
      openChat: t.openChat,
      profileExpiring: (h: number) =>
        fill(h === 12 ? t.profile12 : h === 6 ? t.profile6 : h === 1 ? t.profile1 : t.profileHours, "", h),
      newMatch: (name: string) => fill(t.newMatch, name, 0),
      someoneLikedYou: (name: string) => fill(t.liked, name, 0),
      matchUrgency: (name: string, h: number) => fill(h <= 1 ? t.urgencyLastHour : t.urgency, name, h),
      matchExpiring: (name: string, h: number) =>
        fill(h === 6 ? t.expiring6 : h === 1 ? t.expiring1 : t.expiringHours, name, h),
    },
  ])
) as typeof COPY

/** Fallback when the person never told us their language (no push subscription or app device). */
export function resolveNotificationLocale(saved?: string | null): NotificationLocale {
  if (saved) return pushLang(saved)
  const raw = process.env.NOTIFICATION_LOCALE ?? process.env.NEXT_PUBLIC_DEFAULT_LOCALE ?? "ru"
  return pushLang(raw)
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c)
}

/** Email body: the text (which may hold a user-chosen name) escaped, plus one link. */
function emailHtml(body: string, href: string, label: string): string {
  return `<p>${escapeHtml(body)}</p><p><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></p>`
}

export function buildNotificationContent(input: {
  type: NotificationType
  leadHours: number
  peerName: string | null
  referenceId: string | null
  appOrigin: string
  locale?: NotificationLocale
}): NotificationDeliveryContent {
  const { type, leadHours, peerName, referenceId, appOrigin } = input
  const locale = input.locale ?? resolveNotificationLocale()
  const strings = COPY[locale]
  const origin = appOrigin.replace(/\/$/, "")

  if (type === "profile_expiring") {
    const href = `${origin}/profile`
    const { title, body } = strings.profileExpiring(leadHours)
    return {
      title,
      body,
      href,
      tag: `profile-expiry-${leadHours}`,
      html: emailHtml(body, href, strings.openProfile),
    }
  }

  const name = peerName ?? strings.peerFallback
  const href = chatHref(origin, referenceId)

  if (type === "new_match") {
    const { title, body } = strings.newMatch(name)
    return {
      title,
      body,
      href,
      tag: `new-match-${referenceId ?? "unknown"}`,
      html: emailHtml(body, href, strings.openChat),
    }
  }

  if (type === "someone_liked_you") {
    const likesHref = `${origin}/app?tab=likes`
    const { title, body } = strings.someoneLikedYou(name)
    return {
      title,
      body,
      href: likesHref,
      tag: `liked-you-${referenceId ?? "unknown"}`,
      html: emailHtml(body, likesHref, strings.openChat),
    }
  }

  if (type === "match_urgency_warning") {
    const { title, body } = strings.matchUrgency(name, leadHours)
    return {
      title,
      body,
      href,
      tag: `match-urgency-${referenceId ?? "unknown"}-${leadHours}`,
      html: emailHtml(body, href, strings.openChat),
    }
  }

  const { title, body } = strings.matchExpiring(name, leadHours)
  return {
    title,
    body,
    href,
    tag: `match-expiry-${referenceId ?? "unknown"}-${leadHours}`,
    html: emailHtml(body, href, strings.openChat),
  }
}
