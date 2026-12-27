import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inscriptions, readRegistryJson } from './import.js'
import { search } from './search.js'

const db = new DatabaseSync(':memory:')

test('registry JSON decodes Cyrillic, nested geometry and inscriptions across read boundaries', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mega-json-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'registry.json')
  const row = {
    PlaceNumber: 'А/01', Cemetery: 'Первое', global_id: 2606331479,
    geoData: { type: 'Polygon', coordinates: [[[37.5,55.7],[37.6,55.8]]] },
    Inscription: [
      { Inscription: 'Иванов Иван,01.02.1900,год 1980' },
      { Inscription: 'Иванов Иван,01.02.1900' },
      { Inscription: 'Иванова "Анна" {А},год 1910' }
    ]
  }
  const json = JSON.stringify([{ ...row, Inscription: [] }, row])
  const split = Buffer.byteLength(json.slice(0, json.indexOf('\\' + '"') + 1))
  writeFileSync(file, ' '.repeat(65536 - split) + json)
  const rows = []
  await readRegistryJson(file, record => rows.push(record))
  assert.equal(rows.length, 2)
  assert.equal(rows[0].Inscription, '')
  assert.equal(rows[1].global_id, '2606331479')
  assert.deepEqual(JSON.parse(rows[1].geoData), row.geoData)
  const names = inscriptions(rows[1].Inscription)
  assert.equal(names.length, 2)
  assert.equal(names[0].born, 19000201)
  assert.equal(names[0].died, 19800000)
  assert.equal(names[1].name, 'Иванова "Анна" {А}')

  const cp1251 = Buffer.from(json.replace(/[А-я]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x410 + 0xc0)), 'latin1')
  writeFileSync(file, cp1251)
  const decoded = []
  await readRegistryJson(file, record => decoded.push(record))
  assert.deepEqual(decoded, rows)
  for (const bad of [json.slice(0,-1), json + 'extra', json.slice(0,-1) + ',]', '[{}]']) {
    writeFileSync(file, bad)
    await assert.rejects(readRegistryJson(file, () => {}))
  }
})
db.exec(`CREATE TABLE plots(id INTEGER PRIMARY KEY, cemetery, number, gid TEXT);
  CREATE TABLE people(id INTEGER PRIMARY KEY, plot, name, norm, born, died);
  INSERT INTO plots VALUES (1,'Первое','А/123','99'), (2,'Второе','Б/22','100');`)
function fixture(plot, text) {
  for (const p of inscriptions(text))
    db.prepare('INSERT INTO people VALUES(NULL,?,?,?,?,?)').run(plot, p.name, p.norm, p.born, p.died)
}
fixture(1, `Inscription:Красновская Елена Петровна,01.05.1910,год 1980
Inscription:Красновская Елена Петровна,01.05.1910
Inscription:Красновский Е. П.,год 1905,09.05.1970`)
fixture(2, 'Inscription:Орлов Пётр Алексеевич,год 1930')
const ids = params => search(db, params).rows.map(row => row.id)

test('cemetery groups count distinct matching plots across page boundaries', () => {
  db.exec('SAVEPOINT grouping')
  try {
    for (let id = 3; id <= 28; id++) {
      db.prepare('INSERT INTO plots VALUES(?,?,?,?)').run(id, id % 2 ? 'Первое' : 'Второе', String(id), String(id))
      fixture(id, 'Inscription:Орлов Иван\nInscription:Орлова Анна')
    }
    const first = search(db, { fio: 'Орлов' })
    const next = search(db, { fio: 'Орлов', offset: 25 })
    assert.equal(first.total, 27)
    assert.equal(first.rows.length, 25)
    assert.equal(next.rows.length, 2)
    const rows = first.rows.concat(next.rows)
    assert.equal(new Set(rows.map(row => row.id)).size, 27)
    assert.ok(rows.slice(0,14).every(row => row.cemetery === 'Второе' && row.cemeteryTotal === 14))
    assert.ok(rows.slice(14).every(row => row.cemetery === 'Первое' && row.cemeteryTotal === 13))
  } finally {
    db.exec('ROLLBACK TO grouping; RELEASE grouping')
  }
})

test('group inscriptions by plot and merge incomplete duplicates', () => {
  const [plot] = search(db, { gid:'99' }).rows
  assert.equal(plot.people.length, 2)
  assert.equal(plot.people[0].died, 19800000)
  assert.deepEqual(ids({ fio:'Красновский', fio2:'Красновская', year3:'1910' }), [1])
  assert.deepEqual(ids({ fio:'Орлов', fio2:'Орлов' }), [])
  assert.deepEqual(ids({ fio:'Орлов', fio2:'Красновская' }), [])
})

test('surname, initials, exact words, patterns and search modes', () => {
  assert.deepEqual(ids({ fio:'Красновский Елен' }), [1])
  assert.deepEqual(ids({ fio:'Краснов Е. П.', year1:'1910' }), [])
  assert.deepEqual(ids({ fio:'Краснов Е П', year1:'1910' }), [1])
  assert.deepEqual(ids({ fio:'"Красновский"', year1:'1910' }), [])
  assert.deepEqual(ids({ fio:'Орл?в$ | Крас*ая' }), [2,1])
  assert.deepEqual(ids({ fio:'Орло~$' }), [2])
  assert.deepEqual(ids({ fio:'Петр', mode:'2' }), [2,1])
  assert.deepEqual(ids({ fio:'аснов', mode:'3' }), [1])
})

test('exact dates, inclusive ranges and location filters', () => {
  assert.deepEqual(ids({ year1:'01.05.1910', year2_from:'1980', year2_to:'1980' }), [1])
  assert.deepEqual(ids({ year2:'09.05.1970', cemetery:'Первое', number:'а/12' }), [1])
  assert.deepEqual(ids({ year1_from:'1920', year2_to:'2000' }), [])
  assert.throws(() => ids({year1:'31.02.1920'}))
  assert.throws(() => ids({year1_from:'1940',year1_to:'1930'}))
  assert.throws(() => ids({}))
})
