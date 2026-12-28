import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse, stringify } from 'yaml'

export function openConfig(dir) {
  const file = join(dir, 'config.yaml')
  let settings = { nameOrder: 'iof', mapKeys: {} }
  const exists = existsSync(file)
  let migrate = false
  if (exists) {
    try {
      const data = parse(readFileSync(file, 'utf8'), { maxAliasCount: 0 }) ?? {}
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error()
      settings = { ...settings, ...data }
      migrate = settings.nameOrder === 'ifo'
      if (migrate) settings.nameOrder = 'iof'
      if (!['iof', 'fio'].includes(settings.nameOrder) || !settings.mapKeys ||
          typeof settings.mapKeys !== 'object' || Array.isArray(settings.mapKeys)) throw Error()
    } catch {
      // YAML diagnostics can include the source line containing a key.
      throw Error('Проверьте формат файла ' + file + ' (nameOrder: iof или fio, mapKeys: словарь).')
    }
  }

  function save(next) {
    const temp = file + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temp, stringify(next), { mode: 0o600, flag: 'wx' })
      renameSync(temp, file)
      settings = next
    } finally {
      rmSync(temp, { force: true })
    }
  }
  if (!exists || migrate) save(settings)

  return {
    get nameOrder() { return settings.nameOrder },
    update({ nameOrder, provider, key }) {
      if (nameOrder !== undefined) {
        if (!['iof', 'fio'].includes(nameOrder)) return { error: 'Проверьте порядок имени.' }
        save({ ...settings, nameOrder })
        return { nameOrder }
      }
      if (!['google', 'yandex'].includes(provider)) return { error: 'Выберите сервис карт.' }
      if (key === undefined) return { key: settings.mapKeys[provider] || '' }
      const mapKeys = { ...settings.mapKeys }
      if (key.trim()) mapKeys[provider] = key.trim()
      else delete mapKeys[provider]
      save({ ...settings, mapKeys })
      return { saved: Boolean(mapKeys[provider]) }
    }
  }
}
