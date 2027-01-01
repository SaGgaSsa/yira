import assert from 'node:assert/strict'
import test from 'node:test'
import { resources } from '../renderer/src/i18n/resources'
import { normalizeBotInput } from './bots'
import { BOT_TEMPLATE_IDS, BOT_TEMPLATES } from './botTemplates'

test('the catalog has every template once, in order', () => {
  assert.deepEqual(BOT_TEMPLATES.map((template) => template.id), [...BOT_TEMPLATE_IDS])
  assert.equal(new Set(BOT_TEMPLATE_IDS).size, BOT_TEMPLATE_IDS.length)
})

test('every template is a valid bot in every language', () => {
  for (const [language, { translation }] of Object.entries(resources)) {
    for (const template of BOT_TEMPLATES) {
      const label = `${template.id} (${language})`
      const { name, description } = translation.bots.templates.items[template.id]
      const bot = normalizeBotInput({
        name,
        description,
        icon: template.icon,
        color: template.color,
        provider: template.provider,
        model: '',
        role: template.role,
        workspaces: { mode: 'all' },
      })
      assert.equal(bot.name, name, label)
      assert.equal(bot.description, description, label)
      assert.equal(bot.role, template.role, label)
    }
  }
})
