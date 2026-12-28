export function normalize(value) {
  return value.toLowerCase().replaceAll('ё', 'е').replace(/[^\p{L}\d]+/gu, ' ').trim()
}

function namePattern(query, mode, order) {
  const alternatives = query.toLowerCase().replaceAll('ё', 'е').split('|').map(part => {
    const tokens = []
    for (const match of part.matchAll(/"([^"]+)"|«([^»]+)»|([\p{L}\d?~*]+)([$.]?)/gu)) {
      const quoted = match[1] || match[2]
      for (const token of quoted ? normalize(quoted).split(' ') : [match[3]]) {
        const exact = Boolean(quoted) || match[4] === '$' || (match[4] === '.' && token.length === 1)
        if (!token || (token.match(/[?~*]/g) || []).length > 6) throw Error('Проверьте шаблон имени.')
        tokens.push({ token, exact, quoted })
      }
    }
    if (!tokens.length) throw Error('Введите имя для поиска.')
    // Move the surname to the indexed position for each alternative before
    // building the prefix filter. Without a surname, keep the supplied order.
    if (order === 'iof' && mode !== '2' && tokens.length > 1) tokens.unshift(tokens.pop())
    const words = tokens.map(({ token, exact, quoted }, index) => {
      if (!exact && index === 0 && mode !== '2')
        token = token.replace(/(ск|цк)(ий|ая)$/, '$1').replace(/(ов|ев|ин)а$/, '$1')
      const pattern = token.replaceAll('*', '.*').replaceAll('?', '.').replaceAll('~', '.?')
      return {
        prefix: token.split(/[?~*]/)[0],
        re: new RegExp((mode === '3' && !quoted ? '' : '^') + pattern + (exact ? '$' : ''), 'u')
      }
    })
    return words
  })
  return {
    prefixes: mode === '1' ? alternatives.map(words => words[0].prefix) : [],
    test(value) {
      const parts = value.split(' ')
      return alternatives.some(words => {
        let start = mode === '2' ? 1 : 0
        for (const [i, word] of words.entries()) {
          if (!i && mode === '1' && !word.re.test(parts[0])) return false
          while (start < parts.length && !word.re.test(parts[start])) start++
          if (start === parts.length) return false
          start++
        }
        return true
      }) ? 1 : 0
    }
  }
}

function date(text, end = false) {
  if (/^\d{4}$/.test(text)) return Number(text) * 10000 + (end ? 1231 : 0)
  const match = text.match(/^(\d\d?)\.(\d\d?)\.(\d{4})$/)
  if (match) {
    const [, d, m, y] = match.map(Number)
    const value = new Date(Date.UTC(y, m - 1, d))
    if (value.getUTCMonth() === m - 1 && value.getUTCDate() === d)
      return y * 10000 + m * 100 + d
  }
  throw Error('Введите год или дату в формате ДД.ММ.ГГГГ.')
}

export function search(db, params) {
  const where = []
  const args = []
  function add(sql, ...values) {
    where.push(sql)
    args.push(...values)
  }
  function person(alias, suffix, first) {
    if (params['fio' + suffix]) {
      const name = namePattern(params['fio' + suffix], params['mode' + suffix] || '1', params.nameOrder)
      db.function('matches' + alias, name.test)
      if (name.prefixes.length && name.prefixes.every(Boolean))
        add('(' + name.prefixes.map(() => alias + '.norm GLOB ?').join(' OR ') + ')',
          ...name.prefixes.map(prefix => prefix + '*'))
      add('matches' + alias + '(' + alias + '.norm)')
    }
    for (const [index, column] of [[first, 'born'], [first + 1, 'died']]) {
      const key = 'year' + index
      const field = alias + '.' + column
      if (params[key]) add(field + ' BETWEEN ? AND ?', date(params[key]), date(params[key], true))
      const from = params[key + '_from']
      const to = params[key + '_to']
      if (from && to && date(from) > date(to, true)) throw Error('Проверьте границы диапазона.')
      if (from) add(field + ' >= ?', date(from))
      if (to) add(field + ' <= ?', date(to, true))
    }
  }

  if (params.gid) add('g.gid = ?', params.gid)
  if (params.cemetery) add('g.cemetery = ?', params.cemetery)
  if (params.number) add('instr(upper_number(g.number), ?) > 0', params.number.toUpperCase())
  db.function('upper_number', value => value.toUpperCase())
  let joins = ''
  const plotFilters = where.length
  person('p', '', 1)
  if (where.length > plotFilters)
    joins += ' JOIN people p ON p.plot=g.id'
  const second = where.length
  person('q', '2', 3)
  if (where.length > second) {
    joins += ' JOIN people q ON q.plot=g.id'
    if (second > plotFilters) add('q.id != p.id')
  }
  if (!where.length) throw Error('Укажите хотя бы один параметр поиска.')

  const offset = Number(params.offset || 0)
  if (!Number.isSafeInteger(offset) || offset < 0) throw Error('Проверьте номер страницы.')
  // Count each plot once even when several inscriptions match the same query.
  const rows = db.prepare(`
    WITH matches AS (
      SELECT DISTINCT g.id, g.cemetery FROM plots g ${joins}
      WHERE ${where.join(' AND ')}
    )
    SELECT id, count(*) OVER () AS total,
           count(*) OVER (PARTITION BY cemetery) AS cemeteryTotal
    FROM matches
    ORDER BY cemetery, id LIMIT 25 OFFSET ?
  `).all(...args, offset)
  const total = rows[0]?.total ?? 0
  const people = db.prepare('SELECT name,born,died FROM people WHERE plot=?')
  const plot = db.prepare('SELECT * FROM plots WHERE id=?')
  for (const row of rows) Object.assign(row, plot.get(row.id), { people: people.all(row.id) })
  return { total, rows, offset }
}
