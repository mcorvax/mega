import { createServer } from 'node:http'
import { createWriteStream, mkdirSync, existsSync, renameSync, rmSync, readFileSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { DatabaseSync } from 'node:sqlite'
import { Worker, workerData, parentPort, isMainThread } from 'node:worker_threads'
import { join, basename } from 'node:path'
import { search } from './search.js'
import { boundaries } from './boundaries.js'
import { openConfig } from './config.js'

const dir = process.env.DATA_DIR || '.local'
const database = join(dir, 'registry.sqlite')
const staging = join(dir, 'import.sqlite')
const upload = join(dir, 'upload.tmp')
let info
let job
let config

function inspect(file) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const stats = db.prepare('SELECT * FROM info').get()
    const cemeteries = db.prepare('SELECT DISTINCT cemetery FROM plots ORDER BY cemetery').all()
    return { ...stats, cemeteries: cemeteries.map(row => row.cemetery) }
  } finally {
    db.close()
  }
}

function run(script, workerData) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(script, import.meta.url), { workerData })
    let result
    worker.on('message', value => {
      if (script === './import.js') Object.assign(job, value)
      result = value
    })
    worker.on('error', reject)
    worker.on('exit', code => code ? reject(Error('Ошибка обработки файла')) : resolve(result))
  })
}

async function build(filename) {
  try {
    await run('./import.js', { file: upload, target: staging, filename })
    const next = inspect(staging)
    renameSync(staging, database)
    info = next
    job = null
  } catch (error) {
    console.error(error.message)
    job = { error: error.message.startsWith('Ожида') ? error.message : 'Не удалось прочитать реестр. Проверьте файл XLSX или JSON и свободное место на диске.' }
  } finally {
    rmSync(upload, { force: true })
    rmSync(staging, { force: true })
  }
}

const assets = new Map([
  ['/providers.js', ['text/javascript', 'providers.js']],
  ['/yandex.png', ['image/png', 'yandex.png']],
  ['/leaflet.js', ['text/javascript', '../node_modules/leaflet/dist/leaflet.js']],
  ['/leaflet.css', ['text/css', '../node_modules/leaflet/dist/leaflet.css']],
  ['/', ['text/html', 'index.html']],
  ['/app.js', ['text/javascript', 'app.js']],
  ['/style.css', ['text/css', 'style.css']]
])

async function handle(req, res) {
  const send = (payload, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify(payload))
  }
  const host = req.headers.host
  if (host !== '127.0.0.1:' + req.socket.localPort || (req.headers.origin && req.headers.origin !== 'http://' + host))
    return send({ error: 'Недопустимый адрес' }, 403)
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org https://tiles.api-maps.yandex.ru https://tile.googleapis.com; connect-src 'self' https://tile.googleapis.com; frame-ancestors 'none'; base-uri 'none'")
  if (assets.has(req.url)) {
    const [type, file] = assets.get(req.url)
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' })
    return res.end(readFileSync(new URL('./public/' + file, import.meta.url)))
  }
  if (req.url === '/status') return send({ info, job, nameOrder: config.nameOrder })
  if (req.method !== 'POST' || req.headers['content-type'] !== 'application/octet-stream')
    return send({ error: 'Неверный запрос' }, 400)
  if (job && !job.error && req.url !== '/config') return send({ error: 'Идёт импорт.' }, 409)
  if (req.url === '/import') {
    const filename = basename(decodeURIComponent(req.headers['x-filename'] || ''))
    const limit = /\.json$/i.test(filename) ? 4 * 1024 ** 3 : 512 * 1024 ** 2
    if (!/\.(xlsx|json)$/i.test(filename) || !(Number(req.headers['content-length']) <= limit))
      return send({ error: 'Выберите файл XLSX до 512 МБ или JSON до 4 ГБ.' }, 400)
    job = { uploading: true }
    try {
      await pipeline(req, createWriteStream(upload, { mode: 0o600 }))
    } catch {
      rmSync(upload, { force: true })
      job = { error: 'Не удалось сохранить файл.' }
      return send(job, 400)
    }
    job = { plots: 0 }
    void build(filename)
    return send(job, 202)
  }
  if (req.url === '/config' || (info && (req.url === '/search' || req.url === '/boundaries'))) {
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 8192) return send({ error: 'Слишком длинный запрос.' }, 400)
      chunks.push(chunk)
    }
    const params = Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString()))
    if (req.url === '/config') {
      try {
        const value = config.update(params)
        return send(value, value.error ? 400 : 200)
      } catch {
        return send({ error: 'Не удалось записать config.yaml. Проверьте права доступа.' }, 500)
      }
    }
    if (req.url === '/search') params.nameOrder ??= config.nameOrder
    return send(await run('./server.js', { path: req.url, params }))
  }
  send({}, 404)
}

if (isMainThread) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  config = openConfig(dir)
  if (existsSync(database)) info = inspect(database)
  const server = createServer((req, res) => {
    handle(req, res).catch(error => {
      console.error(error.message)
      res.writeHead(500)
      res.end(JSON.stringify({ error: 'Ошибка обработки запроса.' }))
    })
  })
  server.listen(Number(process.env.PORT || 3030), '127.0.0.1', () => {
    // An interrupted upload or index build can leave temporary files behind.
    rmSync(upload, { force: true })
    rmSync(staging, { force: true })
    console.log('http://127.0.0.1:' + server.address().port)
  })
} else {
  const db = new DatabaseSync(database, { readOnly: true })
  try {
    const query = workerData.path === '/boundaries' ? boundaries : search
    parentPort.postMessage(query(db, workerData.params))
  } catch (error) {
    parentPort.postMessage({ error: error.message })
  } finally {
    db.close()
  }
}
