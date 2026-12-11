import type { Locale } from "@/client/lib/i18n"
import type { StoredUserProfile } from "@/client/lib/user-profile"
import type { InterestId } from "@/client/lib/interests"

/**
 * Match conversation starters — personalised by shared interests.
 * Priority:
 *   1. Shared interests → interest-specific questions (up to 2)
 *   2. Generic locale + gender fallbacks (fill to 3 total)
 */

// ── Interest → question map (keyed by InterestId) ────────────────────────
const INTEREST_QUESTIONS: Record<InterestId, Record<Locale, string>> = {
  travel: {
    ru: "Куда бы ты поехал прямо сейчас, если бы мог?",
    en: "Where would you go right now if you could?",
    uk: "Куди б ти поїхав прямо зараз, якби міг?",
    de: "Wohin würdest du jetzt sofort fahren, wenn du könntest?",
    es: "¿A dónde irías ahora mismo si pudieras?",
    pl: "Dokąd pojechał(a)byś teraz, gdybyś mógł/mogła?",
    fr: "Où partirais-tu tout de suite si tu le pouvais ?",
    it: "Dove andresti adesso, se potessi?",
    tr: "Şu an yapabilseydin nereye giderdin?",
  },
  coffee: {
    ru: "Ты за первую чашку кофе молча или с разговорами?",
    en: "Are you a silent first cup or a talking first cup person?",
    uk: "Ти за першу чашку кави мовчки чи з розмовами?",
    de: "Erste Tasse Kaffee lieber schweigend oder mit Gespräch?",
    es: "¿El primer café en silencio o charlando?",
    pl: "Pierwsza kawa w ciszy czy z rozmową?",
    fr: "Premier café en silence ou en discutant ?",
    it: "Il primo caffè in silenzio o chiacchierando?",
    tr: "İlk kahve sessizce mi, sohbetle mi?",
  },
  photography: {
    ru: "Что ты чаще всего фотографируешь — и почему именно это?",
    en: "What do you photograph most — and why that?",
    uk: "Що ти найчастіше фотографуєш — і чому саме це?",
    de: "Was fotografierst du am häufigsten – und warum gerade das?",
    es: "¿Qué es lo que más fotografías y por qué?",
    pl: "Co najczęściej fotografujesz — i dlaczego właśnie to?",
    fr: "Qu’est-ce que tu photographies le plus — et pourquoi ?",
    it: "Cosa fotografi più spesso, e perché proprio quello?",
    tr: "En çok neyin fotoğrafını çekiyorsun ve neden?",
  },
  art: {
    ru: "Последний раз когда тебя захватило что-то визуальное — что это было?",
    en: "The last time something visual genuinely stopped you — what was it?",
    uk: "Останній раз коли тебе захопило щось візуальне — що це було?",
    de: "Wann hat dich zuletzt etwas Visuelles richtig gepackt – was war das?",
    es: "¿Qué fue lo último visual que de verdad te atrapó?",
    pl: "Kiedy ostatnio coś wizualnego naprawdę cię zatrzymało — co to było?",
    fr: "La dernière fois qu’une image t’a vraiment arrêté·e — c’était quoi ?",
    it: "L’ultima volta che qualcosa di visivo ti ha davvero colpito: cos’era?",
    tr: "Seni en son gerçekten durduran görsel bir şey neydi?",
  },
  music: {
    ru: "Какая песня сейчас у тебя на повторе?",
    en: "What song is on repeat for you right now?",
    uk: "Яка пісня зараз у тебе на повторі?",
    de: "Welcher Song läuft bei dir gerade in Dauerschleife?",
    es: "¿Qué canción tienes ahora en bucle?",
    pl: "Jaka piosenka leci u ciebie teraz na okrągło?",
    fr: "Quelle chanson tourne en boucle chez toi en ce moment ?",
    it: "Quale canzone hai in loop in questo periodo?",
    tr: "Şu an hangi şarkıyı tekrar tekrar dinliyorsun?",
  },
  sports: {
    ru: "Зал по расписанию или пробежка по настроению?",
    en: "Scheduled gym or run when you feel like it?",
    uk: "Зал за розкладом чи пробіжка за настроєм?",
    de: "Fitnessstudio nach Plan oder Laufen nach Laune?",
    es: "¿Gimnasio con horario o correr cuando te apetece?",
    pl: "Siłownia według planu czy bieganie z nastroju?",
    fr: "Salle de sport planifiée ou course selon l’humeur ?",
    it: "Palestra a orario fisso o corsa quando ti va?",
    tr: "Planlı spor salonu mu, canın isteyince koşu mu?",
  },
  fitness: {
    ru: "Зал по расписанию или пробежка по настроению?",
    en: "Scheduled gym or run when you feel like it?",
    uk: "Зал за розкладом чи пробіжка за настроєм?",
    de: "Fitnessstudio nach Plan oder Laufen nach Laune?",
    es: "¿Gimnasio con horario o correr cuando te apetece?",
    pl: "Siłownia według planu czy bieganie z nastroju?",
    fr: "Salle de sport planifiée ou course selon l’humeur ?",
    it: "Palestra a orario fisso o corsa quando ti va?",
    tr: "Planlı spor salonu mu, canın isteyince koşu mu?",
  },
  yoga: {
    ru: "Ты за утреннюю практику или вечернюю?",
    en: "Morning practice or evening practice?",
    uk: "Ти за ранкову практику чи вечірню?",
    de: "Morgens üben oder abends?",
    es: "¿Práctica por la mañana o por la noche?",
    pl: "Praktyka rano czy wieczorem?",
    fr: "Pratique le matin ou le soir ?",
    it: "Pratica al mattino o alla sera?",
    tr: "Sabah pratiği mi, akşam pratiği mi?",
  },
  cooking: {
    ru: "Что ты готовишь когда хочешь произвести впечатление?",
    en: "What do you cook when you want to impress someone?",
    uk: "Що ти готуєш коли хочеш справити враження?",
    de: "Was kochst du, wenn du jemanden beeindrucken willst?",
    es: "¿Qué cocinas cuando quieres impresionar a alguien?",
    pl: "Co gotujesz, gdy chcesz komuś zaimponować?",
    fr: "Qu’est-ce que tu cuisines pour impressionner quelqu’un ?",
    it: "Cosa cucini quando vuoi fare colpo su qualcuno?",
    tr: "Birini etkilemek istediğinde ne pişirirsin?",
  },
  movies: {
    ru: "Последний фильм который тебя реально зацепил — какой?",
    en: "What's the last film that actually got to you?",
    uk: "Останній фільм який тебе справді зачепив — який?",
    de: "Welcher Film hat dich zuletzt wirklich berührt?",
    es: "¿Cuál es la última película que de verdad te llegó?",
    pl: "Jaki film ostatnio naprawdę cię poruszył?",
    fr: "Quel est le dernier film qui t’a vraiment touché·e ?",
    it: "Qual è l’ultimo film che ti ha davvero colpito?",
    tr: "Seni en son gerçekten etkileyen film hangisiydi?",
  },
  books: {
    ru: "Какая книга изменила тебя больше всего?",
    en: "What book changed you the most?",
    uk: "Яка книга змінила тебе найбільше?",
    de: "Welches Buch hat dich am meisten verändert?",
    es: "¿Qué libro te cambió más?",
    pl: "Która książka najbardziej cię zmieniła?",
    fr: "Quel livre t’a le plus changé·e ?",
    it: "Quale libro ti ha cambiato di più?",
    tr: "Seni en çok hangi kitap değiştirdi?",
  },
  nightlife: {
    ru: "Твой идеальный вечер пятницы — что это?",
    en: "What's your ideal Friday evening look like?",
    uk: "Твій ідеальний вечір п'ятниці — що це?",
    de: "Wie sieht dein perfekter Freitagabend aus?",
    es: "¿Cómo es tu viernes por la noche ideal?",
    pl: "Jak wygląda twój idealny piątkowy wieczór?",
    fr: "À quoi ressemble ton vendredi soir idéal ?",
    it: "Com’è il tuo venerdì sera ideale?",
    tr: "İdeal cuma akşamın nasıl geçer?",
  },
  nature: {
    ru: "Горы или море? И почему именно этот ответ?",
    en: "Mountains or sea? And why that one?",
    uk: "Гори чи море? І чому саме цей відповідь?",
    de: "Berge oder Meer? Und warum?",
    es: "¿Montaña o mar? ¿Y por qué?",
    pl: "Góry czy morze? I dlaczego?",
    fr: "Montagne ou mer ? Et pourquoi ?",
    it: "Montagna o mare? E perché?",
    tr: "Dağ mı deniz mi? Neden?",
  },
  design: {
    ru: "Что тебя последний раз удивило своим дизайном?",
    en: "What's the last thing that surprised you with its design?",
    uk: "Що тебе востаннє здивувало своїм дизайном?",
    de: "Was hat dich zuletzt mit seinem Design überrascht?",
    es: "¿Qué fue lo último que te sorprendió por su diseño?",
    pl: "Co ostatnio zaskoczyło cię swoim designem?",
    fr: "Quelle est la dernière chose dont le design t’a surpris·e ?",
    it: "Qual è l’ultima cosa che ti ha sorpreso per il design?",
    tr: "Tasarımıyla seni en son ne şaşırttı?",
  },
  business: {
    ru: "Что тебя сейчас больше всего заряжает в том чем ты занимаешься?",
    en: "What energises you most about what you do right now?",
    uk: "Що тебе зараз найбільше заряджає в тому чим ти займаєшся?",
    de: "Was gibt dir bei deiner Arbeit gerade die meiste Energie?",
    es: "¿Qué es lo que más te motiva ahora de lo que haces?",
    pl: "Co najbardziej napędza cię teraz w tym, co robisz?",
    fr: "Qu’est-ce qui te donne le plus d’énergie dans ce que tu fais en ce moment ?",
    it: "Cosa ti dà più energia in quello che fai adesso?",
    tr: "Şu an yaptığın işte sana en çok enerji veren ne?",
  },
  gaming: {
    ru: "Настолки или видеоигры? Или и то и другое?",
    en: "Board games or video games? Or both?",
    uk: "Настілки чи відеоігри? Чи й те й інше?",
    de: "Brettspiele oder Videospiele? Oder beides?",
    es: "¿Juegos de mesa o videojuegos? ¿O ambos?",
    pl: "Planszówki czy gry wideo? A może jedno i drugie?",
    fr: "Jeux de société ou jeux vidéo ? Ou les deux ?",
    it: "Giochi da tavolo o videogiochi? O entrambi?",
    tr: "Masa oyunları mı, video oyunları mı? Yoksa ikisi de mi?",
  },
  fashion: {
    ru: "Есть вещь которую ты надеваешь когда нужна уверенность?",
    en: "Is there something you put on when you need confidence?",
    uk: "Є річ яку ти надягаєш коли потрібна впевненість?",
    de: "Gibt es etwas, das du anziehst, wenn du Selbstvertrauen brauchst?",
    es: "¿Hay algo que te pones cuando necesitas confianza?",
    pl: "Masz coś, co zakładasz, gdy potrzebujesz pewności siebie?",
    fr: "Tu as une tenue pour quand tu as besoin de confiance ?",
    it: "C’è qualcosa che indossi quando ti serve sicurezza?",
    tr: "Kendine güvenmen gerektiğinde giydiğin bir şey var mı?",
  },
  pets: {
    ru: "Кошки или собаки? Или кто-то совсем другой?",
    en: "Cats or dogs? Or something completely different?",
    uk: "Коти чи собаки? Чи хтось зовсім інший?",
    de: "Katzen oder Hunde? Oder etwas ganz anderes?",
    es: "¿Gatos o perros? ¿O algo totalmente distinto?",
    pl: "Koty czy psy? A może coś zupełnie innego?",
    fr: "Chats ou chiens ? Ou tout autre chose ?",
    it: "Gatti o cani? O qualcosa di completamente diverso?",
    tr: "Kedi mi köpek mi? Yoksa bambaşka bir şey mi?",
  },
  wine: {
    ru: "Красное или белое? И есть ли у тебя любимое?",
    en: "Red or white? And is there a favourite?",
    uk: "Червоне чи біле? І є улюблене?",
    de: "Rot oder weiß? Und hast du einen Favoriten?",
    es: "¿Tinto o blanco? ¿Y tienes un favorito?",
    pl: "Czerwone czy białe? Masz ulubione?",
    fr: "Rouge ou blanc ? Et un préféré ?",
    it: "Rosso o bianco? E hai un preferito?",
    tr: "Kırmızı mı beyaz mı? Favorin var mı?",
  },
  dance: {
    ru: "Ты танцуешь когда никто не смотрит?",
    en: "Do you dance when no one's watching?",
    uk: "Ти танцюєш коли ніхто не дивиться?",
    de: "Tanzt du, wenn niemand zuschaut?",
    es: "¿Bailas cuando nadie te mira?",
    pl: "Tańczysz, kiedy nikt nie patrzy?",
    fr: "Tu danses quand personne ne regarde ?",
    it: "Balli quando nessuno ti guarda?",
    tr: "Kimse bakmazken dans eder misin?",
  },
}

// ── Generic fallbacks ────────────────────────────────────────────────────
const GENERIC: Record<Locale, string[]> = {
  ru: [
    "Чем запомнится тебе этот день?",
    "Что ты делаешь когда хочешь выключить голову?",
    "Расскажи мне что-нибудь — что угодно.",
  ],
  uk: [
    "Чим запам'ятається тобі цей день?",
    "Що ти робиш коли хочеш вимкнути голову?",
    "Розкажи мені щось — що завгодно.",
  ],
  en: [
    "What's something that made today memorable?",
    "What do you do when you need to switch your brain off?",
    "Tell me something — anything.",
  ],
  de: [
    "Was hat den heutigen Tag für dich besonders gemacht?",
    "Was machst du, wenn du den Kopf abschalten willst?",
    "Erzähl mir etwas – egal was.",
  ],
  es: [
    "¿Qué hizo que hoy fuera un día para recordar?",
    "¿Qué haces cuando quieres desconectar la cabeza?",
    "Cuéntame algo, lo que sea.",
  ],
  pl: [
    "Z czego zapamiętasz dzisiejszy dzień?",
    "Co robisz, kiedy chcesz wyłączyć głowę?",
    "Opowiedz mi coś — cokolwiek.",
  ],
  fr: [
    "Qu’est-ce qui rendra cette journée mémorable pour toi ?",
    "Que fais-tu quand tu as besoin de déconnecter ?",
    "Raconte-moi quelque chose — n’importe quoi.",
  ],
  it: [
    "Cosa ti ricorderai di questa giornata?",
    "Cosa fai quando vuoi spegnere la testa?",
    "Raccontami qualcosa, qualsiasi cosa.",
  ],
  tr: [
    "Bugünü sana unutulmaz kılan ne oldu?",
    "Kafanı boşaltmak istediğinde ne yaparsın?",
    "Bana bir şey anlat — ne olursa.",
  ],
}

/**
 * Returns up to 3 personalised conversation starters.
 * @param sharedInterests - InterestId values both users have in common
 */
export function getMatchConversationStarters(
  locale: Locale,
  gender?: StoredUserProfile["gender"],
  sharedInterests: InterestId[] = []
): string[] {
  const lk: Locale = locale in GENERIC ? locale : "en"
  const results: string[] = []

  // 1. Interest-specific questions (up to 2)
  for (const id of sharedInterests) {
    if (results.length >= 2) break
    const entry = INTEREST_QUESTIONS[id]
    if (entry) results.push(entry[lk])
  }

  // 2. Fill to 3 with generics
  const generics = GENERIC[lk] ?? GENERIC.en
  for (const q of generics) {
    if (results.length >= 3) break
    if (!results.includes(q)) results.push(q)
  }

  return results
}
