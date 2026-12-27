const $ = selector => document.querySelector(selector)
const form = $('#search')
const setup = $('#setup')
const upload = $('#upload')
const message = $('#message')
const results = $('#results')
const fmt = value => value.toLocaleString('ru-RU')
let query
let current = 0
let version = 0

function dates(title, n) {
  return `<div role="group" aria-label="${title}">
    <label for="year${n}">${title}</label>
    <div class="dates">
      <input name="year${n}" id="year${n}" placeholder="Год или дата">
      <input name="year${n}_from" aria-label="${title} от" placeholder="От">
      <input name="year${n}_to" aria-label="${title} до" placeholder="До">
    </div>
  </div>`
}

for (const suffix of ['', '2']) {
  const title = suffix ? 'ФИО второго человека на том же участке' : 'ФИО'
  const input = suffix ? 'Второй человек на том же участке' : 'Фамилия, имя, отчество или их части'
  $('#persons').insertAdjacentHTML('beforeend', `
    <div class="person" role="group" aria-label="${title}">
      <label>ФИО${suffix}<input name="fio${suffix}" placeholder="${input}"></label>
      <label>Режим поиска<select name="mode${suffix}">
        <option value="1">По началу слов</option>
        <option value="2">Без фамилии</option>
        <option value="3">В середине слов</option>
      </select></label>
      ${dates('Год рождения', suffix ? 3 : 1)}
      ${dates('Год смерти', suffix ? 4 : 2)}
    </div>`)
}

$('#help').onclick = () => $('dialog').showModal()
$('#replace').onclick = () => {
  setup.hidden = false
  $('#replace').hidden = true
  upload.querySelector('input').focus()
}
$('#cancel').onclick = () => {
  setup.hidden = true
  $('#replace').hidden = false
  upload.reset()
}

async function request(path, body, headers = {}) {
  const response = await fetch(path, body ? {
    method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream', ...headers }
  } : {})
  const value = await response.json()
  if (value.error) throw Error(value.error)
  return value
}

function clearResults() {
  version++
  message.textContent = ''
  results.replaceChildren()
  $('nav').hidden = true
}

function busy(text) {
  upload.hidden = true
  $('#progress').textContent = text
  $('fieldset').disabled = true
  $('#replace').hidden = true
  setup.hidden = false
}

async function status() {
  try {
    const { info, job } = await request('/status')
    if (job && !job.error) {
      busy(job.uploading ? 'Чтение файла…' : (job.indexing ? 'Создание индексов…' : 'Импорт…') +
        ' Участков обработано: ' + fmt(job.plots))
      setTimeout(status, 1000)
      return
    }
    setup.hidden = Boolean(info && !job)
    $('#cancel').hidden = !info
    $('#warning').hidden = !info
    $('#replace').hidden = !setup.hidden
    $('fieldset').disabled = !info
    upload.hidden = false
    $('#progress').textContent = job?.error || ''
    if (info) {
      $('#stats').textContent = `Участков: ${fmt(info.plots)} · Записей в индексе: ${fmt(info.people)} · Кладбищ: ${info.cemeteries.length}`
      $('#stats').title = info.filename
      const select = $('select[name=cemetery]')
      select.replaceChildren(new Option('Все кладбища', ''))
      for (const value of info.cemeteries.sort((a,b) => a.localeCompare(b,'ru')))
        select.add(new Option(value, value))
    }
  } catch {
    $('#progress').textContent = 'Нет связи с локальным сервером. Обновите страницу.'
    setup.hidden = false
  }
}

upload.onsubmit = async event => {
  event.preventDefault()
  const file = upload.querySelector('input').files[0]
  clearResults()
  busy('Чтение файла…')
  try {
    await request('/import', file, { 'X-Filename': encodeURIComponent(file.name) })
    upload.reset()
    form.reset()
    await status()
  } catch (error) {
    await status()
    setup.hidden = false
    $('#progress').textContent = error.message
  }
}

function displayDate(code) {
  if (!code) return '—'
  const value = String(code).padStart(8,'0')
  if (value.endsWith('0000')) return value.slice(0,4)
  return [value.slice(6), value.slice(4,6), value.slice(0,4)].join('.')
}

function element(parent, tag, text) {
  const child = document.createElement(tag)
  child.textContent = text
  parent.append(child)
  return child
}

// Cemetery paths from https://epoisk.ru/burmsk/maps/ for the Moscow registry.
const cemeteryPaths = new Map([
  ['Алексеевское', 'alekseevskoe'],
  ['Борисовское', 'borisovskoe'],
  ['Бусиновское', 'businovskoe'],
  ['Ваганьковское', 'vagankovskoe'],
  ['Ваганьковское, Армянский участок', 'vagankovskoe-armyanskiy-uchastok'],
  ['Вешняковское', 'veshnyakovskoe'],
  ['Владыкинское', 'vladykinskoe'],
  ['Востряковское (Центральное)', 'vostryakovskoe-tsentralnoe'],
  ['Востряковское (Южное) иудейское', 'vostryakovskoe-yuzhnoe-iudeyskoe'],
  ['Гольяновское', 'golyanovskoe'],
  ['Долгопрудненское (Центральное)', 'dolgoprudnenskoe-tsentralnoe'],
  ['Долгопрудненское (Южное)', 'dolgoprudnenskoe-yuzhnoe'],
  ['Домодедовское', 'domodedovskoe'],
  ['Калитниковское', 'kalitnikovskoe'],
  ['Кленово', 'klenovo'],
  ['Кунцевское', 'kuntsevskoe'],
  ['Лукошкино', 'lukoshkino'],
  ['Медведковское', 'medvedkovskoe'],
  ['Новодевичье', 'novodeviche'],
  ['Передельцевское', 'peredeltsevskoe'],
  ['Рогожское', 'rogozhskoe'],
  ['Свитино', 'svitino'],
  ['Троице-Лыковское', 'troitse-lykovskoe'],
  ['Химкинское', 'himkinskoe'],
  ['Черкизовское', 'cherkizovskoe'],
  ['Щапово', 'schapovo'],
  ['Щербинское', 'scherbinskoe']
])

function plotCenter(geo) {
  // Registry geometry stores longitude before latitude, including the closing vertex.
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity
  for (const match of (geo || '').matchAll(/\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]/g)) {
    const lon = Number(match[1])
    const lat = Number(match[2])
    if (Math.abs(lon) > 180 || Math.abs(lat) > 90) return null
    west = Math.min(west, lon)
    east = Math.max(east, lon)
    south = Math.min(south, lat)
    north = Math.max(north, lat)
  }
  if (!Number.isFinite(west)) return null
  return { lon: ((west + east) / 2).toFixed(8), lat: ((south + north) / 2).toFixed(8) }
}

function mapLink(heading, letter, title, href) {
  heading.append(' ')
  const link = element(heading, 'a', letter)
  link.title = title
  link.setAttribute('aria-label', title + ' — ' + heading.firstChild.textContent)
  link.href = href
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
}

function addCopyButton(heading, text) {
  const button = element(heading, 'button', '')
  button.type = 'button'
  button.className = 'copy'
  button.title = 'Копировать сведения об участке'
  button.setAttribute('aria-label', button.title + ' ' + heading.firstChild.textContent)
  const status = element(heading, 'output', '')
  let timer
  button.onclick = async () => {
    clearTimeout(timer)
    try {
      await navigator.clipboard.writeText(text)
      status.textContent = 'Скопировано'
    } catch {
      status.textContent = 'Нет доступа к буферу обмена'
    }
    timer = setTimeout(() => { status.textContent = '' }, 3000)
  }
}

function showPlot(group, row) {
  const article = element(group, 'article', '')
  const heading = element(article, 'h3', 'Участок ' + row.number)
  if (row.gid) {
    const path = cemeteryPaths.get(row.cemetery)
    const url = path ? 'https://epoisk.ru/burmsk/cemetery/' + path + '/map/' : 'https://epoisk.ru/burmsk/'
    mapLink(heading, 'E', 'E-poisk', url + '?gid=' + encodeURIComponent(row.gid))
  }
  const center = plotCenter(row.geo)
  if (center) {
    const { lon, lat } = center
    const point = lon + ',' + lat
    mapLink(heading, 'G', 'Google Maps', 'https://www.google.com/maps/search/?api=1&query=' + lat + '%2C' + lon)
    mapLink(heading, 'Y', 'Яндекс Карты', 'https://yandex.ru/maps/?ll=' + point + '&z=20&pt=' + point + ',pm2rdm')
    mapLink(heading, 'O', 'OpenStreetMap', 'https://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lon + '#map=20/' + lat + '/' + lon)
  }
  const lines = [row.cemetery, 'Участок ' + row.number]
  for (const person of row.people) {
    const line = element(article, 'div', person.name)
    const dates = displayDate(person.born) + ' — ' + displayDate(person.died)
    element(line, 'span', dates)
    lines.push(person.name + ' (' + dates + ')')
  }
  if (center) lines.push('GPS: ' + center.lat + ', ' + center.lon)
  addCopyButton(heading, lines.join('\n'))
  const detail = element(article, 'details', '')
  element(detail, 'summary', 'Сведения об участке')
  element(detail, 'p', 'Global_id: ' + row.gid + ' · Тип захоронения: ' + (row.type || '—') +
    ' · Надмогильное сооружение: ' + (row.stone || '—'))
  if (row.geo) element(detail, 'p', row.geo)
  element(detail, 'pre', row.inscription)
}

async function find(offset) {
  clearResults()
  const id = version
  message.textContent = 'Поиск…'
  query.set('offset', offset)
  try {
    const { rows, total } = await request('/search', query.toString())
    if (id !== version) return
    current = offset
    message.textContent = total ? 'Найдено участков: ' + fmt(total) : 'Совпадений нет.'
    let group
    let cemetery
    for (const row of rows) {
      if (!group || cemetery !== row.cemetery) {
        cemetery = row.cemetery
        group = element(results, 'section', '')
        const heading = element(group, 'h2', cemetery || 'Кладбище не указано')
        element(heading, 'span', 'Участков: ' + fmt(row.cemeteryTotal))
      }
      showPlot(group, row)
    }
    $('nav').hidden = total <= 25
    $('#prev').disabled = offset === 0
    $('#next').disabled = offset + rows.length >= total
    $('#page').textContent = `${offset + 1}–${offset + rows.length} из ${fmt(total)}`
    message.scrollIntoView({ block: 'nearest' })
  } catch (error) {
    if (id === version) message.textContent = error.message
  }
}

form.onsubmit = event => {
  event.preventDefault()
  query = new URLSearchParams()
  for (const [key, value] of new FormData(form)) if (value.trim()) query.set(key, value.trim())
  find(0)
}
form.onreset = clearResults
$('#prev').onclick = () => find(current - 25)
$('#next').onclick = () => find(current + 25)
status()
