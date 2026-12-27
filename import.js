import { DatabaseSync } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'
import { openPromise } from 'yauzl'
import { SaxesParser } from 'saxes'
import { normalize } from './search.js'

// Read XML incrementally. The supplied sheet alone expands to over 900 MB.
async function parse(zip, entry, configure) {
  const parser = new SaxesParser()
  configure(parser)
  const stream = await zip.openReadStreamPromise(entry)
  stream.setEncoding('utf8')
  for await (const chunk of stream) parser.write(chunk)
  parser.close()
}

async function readWorkbook(path, consume) {
  const zip = await openPromise(path, { autoClose: false })
  try {
    const entries = new Map()
    let size = 0
    for await (const entry of zip.eachEntry()) {
      size += entry.uncompressedSize
      if (size > 4 * 1024 ** 3) throw Error('Слишком большой архив')
      entries.set(entry.fileName, entry)
    }
    const shared = []
    if (entries.has('xl/sharedStrings.xml')) {
      await parse(zip, entries.get('xl/sharedStrings.xml'), parser => {
        let value = ''
        parser.on('opentag', tag => { if (tag.name === 'si') value = '' })
        parser.on('text', text => { if (parser.tag?.name === 't') value += text })
        parser.on('closetag', tag => { if (tag.name === 'si') shared.push(value) })
      })
    }
    for (const [path, entry] of entries) {
      if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(path)) continue
      await parse(zip, entry, parser => {
        let row, column, type, value, columns
        parser.on('opentag', ({ name, attributes }) => {
          if (name === 'row') row = {}
          if (name === 'c') {
            column = attributes.r?.replace(/\d+$/, '')
            type = attributes.t
            value = ''
          }
        })
        parser.on('text', text => {
          if (parser.tag?.name === 't' || parser.tag?.name === 'v') value += text
        })
        parser.on('closetag', ({ name }) => {
          if (name === 'c') row[column] = type === 's' ? shared[Number(value)] : value.trim()
          if (name !== 'row') return
          if (!columns) {
            columns = Object.fromEntries(Object.entries(row).map(([key, title]) => [title, key]))
            if (!columns.PlaceNumber || !columns.Cemetery || !columns.Inscription || !columns.global_id)
              throw Error('Ожидаются столбцы PlaceNumber, Cemetery, Inscription и global_id.')
          } else if (row[columns.global_id] !== 'global_id') {
            const data = {}
            for (const title of Object.keys(columns)) data[title] = row[columns[title]] || ''
            consume(data)
          }
        })
      })
    }
  } finally {
    zip.close()
  }
}

function dateCode(text = '') {
  const match = text.match(/(?:^|\D)(?:(\d\d?)\.(\d\d?)\.)?(\d{4})(?!\d)/)
  if (!match) return null
  return Number(match[3]) * 10000 + Number(match[2] || 0) * 100 + Number(match[1] || 0)
}

export function inscriptions(text) {
  const people = []
  for (const line of text.split(/Inscription:|[\r\n]+/i)) {
    const [name, birth, death] = line.trim().split(',')
    const norm = normalize(name)
    if (!norm) continue
    const born = dateCode(birth)
    const died = dateCode(death)
    // The registry frequently repeats a complete inscription with the death date omitted.
    const same = people.find(p => p.norm === norm && p.born === born && (!p.died || !died || p.died === died))
    if (same) same.died ||= died
    else people.push({ name, norm, born, died })
  }
  return people
}

async function build({ file, target, filename }) {
  const db = new DatabaseSync(target)
  try {
    db.exec('PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-65536; BEGIN')
    db.exec(`CREATE TABLE plots(id INTEGER PRIMARY KEY, cemetery, number, gid TEXT, type, stone, geo, inscription);
      CREATE TABLE people(id INTEGER PRIMARY KEY, plot INTEGER, name, norm TEXT, born INTEGER, died INTEGER);
      CREATE TABLE info(filename, plots, people);`)
    const plot = db.prepare('INSERT INTO plots VALUES(NULL,?,?,?,?,?,?,?)')
    const person = db.prepare('INSERT INTO people VALUES(NULL,?,?,?,?,?)')
    let plots = 0
    let people = 0
    await readWorkbook(file, row => {
      const names = inscriptions(row.Inscription)
      if (!names.length) return
      plot.run(row.Cemetery, row.PlaceNumber, row.global_id, row.GraveType, row.HasTombstone,
        row.geodata_center || row.geoData, row.Inscription)
      plots++
      for (const p of names) {
        person.run(plots, p.name, p.norm, p.born, p.died)
        people++
      }
      if (plots % 10000 === 0) parentPort.postMessage({ plots, people })
    })
    if (!people) throw Error('В файле нет записей с надписями.')
    parentPort.postMessage({ plots, people, indexing: true })
    db.prepare('INSERT INTO info VALUES(?,?,?)').run(filename, plots, people)
    db.exec('COMMIT')
    for (const column of ['plot', 'norm', 'born', 'died'])
      db.exec('CREATE INDEX person_' + column + ' ON people(' + column + ')')
    db.exec('CREATE INDEX cemetery ON plots(cemetery); CREATE INDEX gid ON plots(gid); ANALYZE')
  } finally {
    db.close()
  }
}

if (parentPort) await build(workerData)
