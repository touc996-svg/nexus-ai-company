import { test } from 'node:test'
import assert from 'node:assert/strict'
import { understand, infer, translate, type Intent } from '../lib/languages.ts'
import { partners, texts, stages, lines } from '../lib/hub.ts'
import { labels } from '../lib/engine.ts'

const pairs: Record<string, Array<[string, Intent, string]>> = {
  ht: [
    ['Ki lè machin mwen an ap pare?', 'vehicle', 'auto'],
    ['Lè pou m pran kawotchou yo', 'vehicle', 'auto'],
    ['mwn vle pran yon randevou pou koupe chevem', 'booking', 'barber'],
    ['Ki lè randevou lopital mwen an ye?', 'health', 'hospital'],
    ['Rapèl mwen yo', 'reminder', 'all'],
    ['Mwen bezwen chanje randevou lopital la', 'manage', 'hospital'],
    ['Pwochen randevou mwen', 'next', 'all'],
  ],
  en: [
    ['When is my car ready?', 'vehicle', 'auto'],
    ['Show my bookings', 'next', 'all'],
    ['When is my health plan review?', 'plan', 'plan'],
    ['Book a haircut', 'booking', 'barber'],
    ['Any updates on my car?', 'updates', 'auto'],
    ['Cancel my appointment', 'manage', 'all'],
    ['Can I pick up my laptop?', 'tech', 'tech'],
  ],
  es: [
    ['¿Cuándo estará listo mi coche?', 'vehicle', 'auto'],
    ['¿Cuándo es mi cita con el médico?', 'health', 'hospital'],
    ['Quiero reservar un corte de pelo', 'booking', 'barber'],
    ['Mi próxima cita con el seguro', 'plan', 'plan'],
    ['Mis recordatorios', 'reminder', 'all'],
  ],
  fr: [
    ['Quand ma voiture sera-t-elle prête ?', 'vehicle', 'auto'],
    ['Quelle est la date de mon rendez-vous avec le médecin ?', 'health', 'hospital'],
    ['Je veux réserver une coupe de cheveux', 'booking', 'barber'],
    ['Mon assurance', 'plan', 'plan'],
    ['Mes rappels de médicaments', 'reminder', 'all'],
  ],
}
for (const [locale, examples] of Object.entries(pairs))
  test('answer language, action and provider category in ' + locale, async () => {
    for (const [q, intent, sector] of examples) {
      const r = await understand(q, locale === 'en' ? 'ht' : 'en')
      assert.deepEqual([r.locale, r.intent, r.sector], [locale, intent, sector], q)
    }
  })
test('follow-up can change language and keep the current subject', async () => {
  const first = await understand('When is my hospital appointment?', 'en')
  const second = await understand('E ki lè li ye?', 'en', first)
  assert.equal(second.locale, 'ht')
  assert.equal(second.intent, 'health')
  const third = await understand('Je veux le déplacer', 'en', second)
  assert.equal(third.sector, 'hospital')
  assert.equal(third.intent, 'manage')
  assert.equal(third.locale, 'fr')
})
test('do not infer a booking from unrelated, ambiguous or clinical questions', async () => {
  for (const q of [
    'What is my dose?',
    'Ki dòz medikaman pou mwen pran?',
    'Douleur après le traitement',
    'What is the weather?',
    'When will my car and laptop be ready?',
    '¿Qué dosis de medicamento?',
  ]) {
    assert.equal(infer(q), 'other')
    assert.equal((await understand(q, 'en')).intent, 'other')
  }
})
test('service and state labels are available in each bundled language', () => {
  for (const locale of ['fr', 'es', 'ht', 'en']) {
    const t = translate(locale)
    for (const pair of [
      ...partners.flatMap((b) => b.services.concat(Object.values(stages(b)))),
      ...Object.values(lines),
      ...texts,
      ...labels,
    ])
      assert.ok(t(...pair).length > 0)
  }
})
