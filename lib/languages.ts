import translations from './dictionary.json'
export const native: Record<string, string> = {
  en: 'English',
  ht: 'Kreyòl ayisyen',
  es: 'Español',
  fr: 'Français',
}
const lex: Record<string, string[]> = translations
export function translate(lang: string, other: Record<string, string> = {}) {
  return (en: string, ht: string = '') =>
    lang === 'en'
      ? en
      : lang === 'ht'
        ? ht || en
        : lang === 'fr'
          ? lex[en]?.[0] || en
          : lang === 'es'
            ? lex[en]?.[1] || en
            : other[en] || en
}
export const alphabet = () => Object.keys(lex)
export const extra = [
  'am',
  'ar',
  'az',
  'be',
  'bg',
  'bn',
  'ca',
  'cs',
  'da',
  'de',
  'el',
  'et',
  'fa',
  'fi',
  'gu',
  'he',
  'hi',
  'hr',
  'hu',
  'hy',
  'id',
  'is',
  'it',
  'ja',
  'ka',
  'kk',
  'kn',
  'ko',
  'lt',
  'lv',
  'ml',
  'mr',
  'ms',
  'mt',
  'ne',
  'nl',
  'no',
  'pa',
  'pl',
  'pt',
  'ro',
  'ru',
  'sk',
  'sl',
  'sr',
  'sv',
  'sw',
  'ta',
  'te',
  'th',
  'tl',
  'tr',
  'uk',
  'ur',
  'vi',
  'zh',
  'zh-Hant',
]
export const languageName = (id: string) =>
  native[id] ?? new Intl.DisplayNames([id], { type: 'language' }).of(id) ?? id
export function nameOfDate(ts: number, lang: string, options: Intl.DateTimeFormatOptions) {
  const result = new Intl.DateTimeFormat(lang === 'ht' ? 'fr' : lang, {
    timeZone: 'America/New_York',
    ...options,
  }).format(ts)
  if (lang !== 'ht') return result
  const names: Record<string, string> = {
    lun: 'len',
    mar: 'mad',
    mer: 'mèk',
    jeu: 'jed',
    ven: 'van',
    sam: 'sam',
    dim: 'dim',
    janv: 'jan',
    févr: 'fev',
    mars: 'mas',
    avr: 'avril',
    mai: 'me',
    juin: 'jen',
    juil: 'jiy',
    août: 'out',
    sept: 'sept',
    oct: 'okt',
    nov: 'nov',
    déc: 'des',
    lundi: 'Lendi',
    mardi: 'Madi',
    mercredi: 'Mèkredi',
    jeudi: 'Jedi',
    vendredi: 'Vandredi',
    samedi: 'Samdi',
    dimanche: 'Dimanch',
    janvier: 'janvye',
    février: 'fevriye',
    avril: 'avril',
    juillet: 'jiyè',
    septembre: 'septanm',
    octobre: 'oktòb',
    novembre: 'novanm',
    décembre: 'desanm',
  }
  return result.replace(/[\p{L}]+/gu, (v) => names[v] || v)
}

export const intents = [
  'vehicle',
  'hair',
  'health',
  'plan',
  'home',
  'tech',
  'reminder',
  'booking',
  'next',
  'updates',
  'activity',
  'manage',
  'other',
] as const
export type Intent = (typeof intents)[number]
export type Understanding = { intent: Intent; model: boolean; locale: string; sector: string }
const fold = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, ' ')
export function replyLanguage(s: string, language: string) {
  const q = fold(s)
  const markers: Record<string, RegExp> = {
    ht: /\b(mwen|mwn|mwenm|machin|kawotchou|kil[eè]|ki le|cheve|asirans|eske|rapel|lopital|randevou|pwochen|rez[eè]ve|demen|tanpri|kounya|vle|medikaman|ap pare|banm|dim|garaj|li ye|li pare|kite|anile|chanje|barbye|mizajou|dokte|pou)\b/g,
    es: /\b(cuando|mi|mis|que hora|coche|auto listo|carro|neumaticos|seguro|cita|proxima|quiero|tengo|reservar|pelo|cancelar|recordatorios?|listo|peluqueria|medico|puedo|esta|manana|hay|para|noticias|historial)\b/g,
    fr: /\b(quand|ma|mes|mon|voiture|pneus?|quelle|heure|rendez|vous|chez|assurance|hopital|prochain|rappels?|coiffeur|cheveux|reserver|je|est ce|prete|puis|demain|annuler|deplacer|medecin|les|une|nouveautes)\b/g,
    en: /\b(when|is|my|the|where|ready|book|car|tires?|haircut|insurance|reminders?|appointment|doctor|next|pick|pickup|what|can|how|tomorrow|cancel|reschedule|updates?|history)\b/g,
  }
  const ranked = Object.entries(markers)
    .map(([l, re]) => ({ l, n: (q.match(re) || []).length }))
    .sort((a, b) => b.n - a.n)
  return ranked[0].n && ranked[0].n > ranked[1].n ? ranked[0].l : language
}
const types: Record<string, RegExp> = {
  auto: /\b(cars?|vehicle|tyres?|tires?|auto|voiture|machin|kawotchou|coche|carro|neumaticos?|garage|pneus?|garaj|vwati|wou|fren|oil change|alignment)\b/,
  barber: /barb|hair|coupe|cheve|corte|pelo|salon|coiff|peluq|kwaf|tres che|cut studio/,
  plan: /insuran|asiran|assurance|seguro|claim|benefit|reclamacion|reklamasyon|health plan|haven|\bplan\b/,
  hospital:
    /hospital|clinic|lopital|hopital|dokte|doctor|medecin|medico|klinik|sante|salud|westbridge|healthcare/,
  home: /plumb|plonb|plom|netwayaj|cleaning|limpieza|menage|appliance|cedar home/,
  tech: /device|tablet|telefon|phone|laptop|computer|ekran|ecran|screen|batri|battery|pantalla|circuit lab/,
}
export function sectors(s: string) {
  return Object.keys(types).filter((k) => types[k].test(fold(s)))
}
const sectorIntent: Record<string, Intent> = {
  auto: 'vehicle',
  barber: 'hair',
  hospital: 'health',
  plan: 'plan',
  home: 'home',
  tech: 'tech',
}
const caution = (s: string) =>
  /prescri|symptom|sintom|pain\b|dou(le|leu)|dosi|doz|dose|dosis|what should i take|diagnos|emergenc|urgenc|malad|traitement|treatment|tratamiento/.test(
    fold(s),
  )
export function infer(s: string): Intent {
  const q = fold(s)
  if (caution(q)) return 'other'
  if (/remind|rapel|rappel|medika|medica(tion|ment)|medicine|recordat|recuerda|f[eè] m sonje/.test(q))
    return 'reminder'
  if (
    /reschedule|rebook|move my|cancel|annul|anile|chanje|deplase|deplacer|modifier|cambiar|reprogram|change my|reporter/.test(
      q,
    )
  )
    return 'manage'
  if (/history|istorik|histori|activi|aktivite/.test(q)) return 'activity'
  if (/update|notif|mizajou|alerte?|novedad|nouveau|messag|mesaj|noticias/.test(q)) return 'updates'
  if (
    /\bbook\b|rez[eè]v|reserv(er|ar|e\b)|pran (yon )?rande|planifier|agendar|prendre (un )?rendez|schedule (a|an) |vle koupe|quiero (una )?cita|make an appointment/.test(
      q,
    )
  )
    return 'booking'
  const matched = sectors(q)
  if (matched.length === 1) return sectorIntent[matched[0]]
  if (matched.length > 1) return 'other'
  if (
    /next|schedule|appointment|bookings?|randevou|rendez|proch|cita|pwochen|proxim|reservation/.test(q)
  )
    return 'next'
  return 'other'
}
// The model only proposes an intent, never a record identifier, write or reply.
export async function understand(
  q: string,
  lang: string,
  prior?: Understanding,
): Promise<Understanding> {
  const device = typeof window === 'undefined' ? ({} as any) : (window as any)
  let prompt = q
  const locale = replyLanguage(q, lang)
  if (!native[locale] && device.Translator)
    try {
      const pair = { sourceLanguage: locale, targetLanguage: 'en' }
      if ((await device.Translator.availability(pair)) === 'available') {
        const local = await device.Translator.create(pair)
        try {
          prompt = await local.translate(q)
        } finally {
          local.destroy()
        }
      }
    } catch {}
  const matched = sectors(prompt)
  const unsafe = caution(prompt) || matched.length > 1
  let intent = unsafe ? ('other' as Intent) : infer(prompt)
  const follow =
    prior &&
    /^(and |et |y |e |what time|when|ki le|kile|kote|a quelle heure|a que hora|where|li pare|eske li|is it|what about|ou est|donde|what s the status)/.test(
      fold(prompt).trim(),
    )
  const inherit =
    !unsafe &&
    prior &&
    (intent === 'manage' || (intent === 'other' && follow)) &&
    prior.intent !== 'booking' &&
    prior.intent !== 'other'
  const sector = matched[0] || (inherit ? prior.sector : 'all')
  if (inherit && intent === 'other') intent = prior.intent
  const fallback = { intent, model: false, locale, sector }
  if (unsafe || intent !== 'other') return fallback
  if (device.LanguageModel)
    try {
      if ((await device.LanguageModel.availability()) === 'available') {
        const local = await device.LanguageModel.create()
        try {
          const answer = await local.prompt(
            'Return one category for this service request: vehicle, hair, health, plan (insurance), home (home services), tech (device repair), reminder, booking (new), next (upcoming appointment), manage (change booking), updates, activity, other. Medical advice, ambiguous and unrelated questions are other. Input: ' +
              JSON.stringify(prompt),
            { signal: AbortSignal.timeout(4000) },
          )
          const key = answer.trim().toLowerCase() as Intent
          if (intents.includes(key))
            return {
              ...fallback,
              intent: key,
              model: true,
              sector: Object.keys(sectorIntent).find((x) => sectorIntent[x] === key) || sector,
            }
        } finally {
          local.destroy()
        }
      }
    } catch {}
  return fallback
}
