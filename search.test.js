import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inscriptions, readRegistryJson } from './import.js'
import { search } from './search.js'
import { openConfig } from './config.js'
import { boundaries } from './boundaries.js'
import { Worker } from 'node:worker_threads'
import { once } from 'node:events'

const db = new DatabaseSync(':memory:')

test('local YAML preserves keys and name order across restarts and individual changes', t => {
  const dir = mkdtempSync(join(tmpdir(), 'mega-config-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'config.yaml')
  const config = openConfig(dir)
  assert.equal(config.nameOrder, 'iof')
  config.update({ provider: 'google', key: 'example: #quoted' })
  config.update({ provider: 'yandex', key: '000123' })
  config.update({ nameOrder: 'fio' })
  const restored = openConfig(dir)
  assert.equal(restored.nameOrder, 'fio')
  assert.equal(restored.update({ provider: 'google' }).key, 'example: #quoted')
  assert.equal(restored.update({ provider: 'yandex' }).key, '000123')
  assert.ok(restored.update({ nameOrder: 'wrong' }).error)
  assert.ok(restored.update({ provider: '__proto__', key: 'x' }).error)
  restored.update({ provider: 'google', key: '' })
  assert.equal(openConfig(dir).update({ provider: 'google' }).key, '')
  assert.equal(openConfig(dir).update({ provider: 'yandex' }).key, '000123')
  assert.equal(openConfig(dir).nameOrder, 'fio')
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  const malformed = 'mapKeys: [broken'
  writeFileSync(file, malformed)
  assert.throws(() => openConfig(dir), /config.yaml/)
  assert.equal(readFileSync(file, 'utf8'), malformed)
})

test('map on earlier databases filters by cemetery and viewport, including crossing edges', t => {
  const registry = new DatabaseSync(':memory:')
  t.after(() => registry.close())
  registry.exec('CREATE TABLE plots(id INTEGER PRIMARY KEY, cemetery, number, gid TEXT, geo)')
  const add = registry.prepare('INSERT INTO plots VALUES(NULL, ?, ?, ?, ?)')
  const geo = '{"type":"Polygon","coordinates":[[[37,55],[38,55],[38,56],[37,56],[37,55]]]}'
  add.run('Первое', '01', '123', geo)
  add.run('Первое', '02', '124', '{coordinates=[[[37,55],[38,55],[38,56],[37,55]]], type=Polygon}')
  add.run('Второе', '03', '125', geo)
  add.run('Первое', '04', '126', 'bad geometry')
  add.run('Первое', '05', '127', '{"type":"Point","coordinates":[37.5,55.5]}')
  const view = { plot:'1', west:37.9, south:55.2, east:38.1, north:55.4 }
  const result = boundaries(registry, view)
  assert.deepEqual(result.rows.map(p => p.number), ['01','02'])
  assert.deepEqual(result.rows[0].points[0], [37,55])
  assert.equal(boundaries(registry, { ...view, west:38.01 }).rows.length, 0)
  assert.throws(() => boundaries(registry, { ...view, west:'bad' }))
})

test('import includes uninscribed polygons on the map without changing search counts', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mega-map-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'plots.json')
  const target = join(dir, 'plots.sqlite')
  const row = {
    Cemetery:'Первое', PlaceNumber:'01', global_id:123, Inscription:[],
    geoData:{ type:'Polygon', coordinates:[[[37,55],[38,55],[38,56],[37,55]]] }
  }
  writeFileSync(file, JSON.stringify([row, { ...row, PlaceNumber:'02', global_id:124,
    Inscription:[{ Inscription:'Петров А.,1900,1980' }] }]))
  const importer = new Worker(new URL('./import.js', import.meta.url), {
    workerData: { file, target, filename:'plots.json' }
  })
  assert.deepEqual(await once(importer, 'exit'), [0])
  const registry = new DatabaseSync(target, { readOnly:true })
  t.after(() => registry.close())
  assert.equal(search(registry, { cemetery:'Первое' }).total, 1)
  const view = { plot:'1', west:37, south:55, east:38, north:56 }
  const { rows } = boundaries(registry, view)
  assert.equal(rows.length, 2)
  assert.equal(rows.find(p => p.number === '01').gid, null)
  assert.equal(rows.find(p => p.number === '02').gid, '124')
})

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

test('previous given-name-first config migrates without losing the saved keys', t => {
  const dir = mkdtempSync(join(tmpdir(), 'mega-order-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'config.yaml')
  writeFileSync(file, 'nameOrder: ifo\nmapKeys:\n  google: demo\n')
  const config = openConfig(dir)
  assert.equal(config.nameOrder, 'iof')
  assert.match(readFileSync(file, 'utf8'), /nameOrder: iof/)
  assert.equal(config.update({ provider:'google' }).key, 'demo')
})

test('a patronymic can be omitted in either name order', () => {
  db.exec('SAVEPOINT example')
  try {
    db.prepare('INSERT INTO plots VALUES(?,?,?,?)').run(3, 'Первое', '01', '101')
    fixture(3, 'Inscription:Сидоров Иван Петрович')
    for (const [nameOrder, short, full] of [
      ['iof', 'Иван Сидоров', 'Иван Петрович Сидоров'],
      ['fio', 'Сидоров Иван', 'Сидоров Иван Петрович']
    ]) {
      assert.deepEqual(ids({ nameOrder, fio:short }), [3])
      assert.deepEqual(ids({ nameOrder, fio:full }), [3])
      assert.deepEqual(ids({ nameOrder, fio:full.replace('Петрович', 'Павлович') }), [])
      assert.deepEqual(ids({ nameOrder, fio2:full }), [3])
    }
  } finally {
    db.exec('ROLLBACK TO example; RELEASE example')
  }
})

test('given name first uses the surname index for both people and each alternative', () => {
  const byName = params => ids({ nameOrder: 'iof', ...params })
  assert.deepEqual(byName({ fio:'Елена Петровна Красновская', fio2:'Е. П. Красновский' }), [1])
  assert.deepEqual(byName({ fio:'Елена Красновский' }), [1])
  assert.deepEqual(byName({ fio:'Петр "Орлов" | Елен Красновск' }), [2,1])
  assert.deepEqual(byName({ fio:'Пётр Алексеевич', mode:'2' }), [2])
  assert.deepEqual(byName({ fio:'Орлов' }), [2])
  assert.deepEqual(byName({ fio:'Пётр Орлов' }), [2])
  assert.deepEqual(byName({ fio:'Орлов Пётр', nameOrder:'fio' }), [2])
  assert.deepEqual(byName({ fio:'Пётр Орлов', nameOrder:'fio' }), [])
})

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
