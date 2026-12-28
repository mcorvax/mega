const $ = selector => document.querySelector(selector)
const form = $('#search')
let nameOrder = 'iof'
let displayed = []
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
  $('#persons').insertAdjacentHTML('beforeend', `
    <div class="person" role="group">
      <div class="name-field">
        <select class="name-order" id="name-order${suffix}" aria-label="Порядок имени для обоих людей">
          <option value="iof">Имя Отчество Фамилия</option>
          <option value="fio">Фамилия Имя Отчество</option>
        </select>
        <input name="fio${suffix}" aria-label="${suffix ? 'Второй человек на том же участке' : 'Первый человек'}">
      </div>
      <label>Режим поиска<select name="mode${suffix}">
        <option value="1">По началу слов</option>
        <option value="2">Без фамилии</option>
        <option value="3">В середине слов</option>
      </select></label>
      ${dates('Год рождения', suffix ? 3 : 1)}
      ${dates('Год смерти', suffix ? 4 : 2)}
    </div>`)
}

const orderSelectors = document.querySelectorAll('.name-order')

function applyOrder(value) {
  nameOrder = value
  const first = value === 'iof'
  $('#example').textContent = first ? 'Иван Петрович Сидоров' : 'Сидоров Иван Петрович'
  $('#short-example').textContent = first ? 'Иван Сидоров' : 'Сидоров Иван'
  for (const [index, select] of orderSelectors.entries()) {
    // Keep the saved choice when the search form is reset.
    for (const option of select.options) option.defaultSelected = option.value === value
    select.value = value
    const input = select.nextElementSibling
    input.placeholder = index ? 'Второй человек на том же участке' : $('#example').textContent
    input.closest('.person').setAttribute('aria-label', input.getAttribute('aria-label'))
  }
}

function displayName(name) {
  if (nameOrder === 'fio') return name
  return name.replace(/^(\S+)\s+(.+)$/u, '$2 $1')
}

async function changeOrder(event) {
  const value = event.target.value
  for (const select of orderSelectors) select.disabled = true
  try {
    await request('/config', new URLSearchParams({ nameOrder: value }).toString())
    applyOrder(value)
    if (displayed.length) renderRows(displayed)
  } catch (error) {
    applyOrder(nameOrder)
    message.textContent = error.message
  } finally {
    for (const select of orderSelectors) select.disabled = false
  }
}
for (const select of orderSelectors) select.onchange = changeOrder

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
  renderRows([])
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
    const { info, job, nameOrder } = await request('/status')
    applyOrder(nameOrder)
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

// Transliteration used by the E-poisk cemetery map directory.
const cyrillic = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh',
  з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'
}

function cemeteryPath(name) {
  return name.trim().toLowerCase()
    .replace(/[а-яё]/g, letter => cyrillic[letter])
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s-]+/g, '-')
    .replace(/^-|-$/g, '')
}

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

async function showPlotPopup(map, plot, position) {
  const popup = document.createElement('div')
  element(popup, 'strong', 'Участок ' + plot.number)
  const box = L.popup({ maxHeight: 180, maxWidth: 260 }).setLatLng(position).setContent(popup).openOn(map)
  if (!plot.gid) {
    element(popup, 'p', 'Нет надписей в индексе')
  } else {
    const names = element(popup, 'p', 'Загрузка…')
    try {
      const { rows } = await request('/search', new URLSearchParams({ gid: plot.gid }).toString())
      const people = rows.find(row => row.id === plot.id)?.people || []
      names.textContent = people.map(p => displayName(p.name) + ' (' + displayDate(p.born) + ' — ' + displayDate(p.died) + ')').join('\n')
    } catch (error) {
      names.textContent = error.message
    }
  }
  if (box.isOpen()) box.update()
}

function addBoundaries(article, row, center) {
  const panel = element(article, 'details', '')
  panel.className = 'boundaries'
  element(panel, 'summary', 'Карта участков')
  const bar = element(panel, 'header', '')
  const home = element(bar, 'button', 'К выбранному участку')
  home.type = 'button'
  const label = element(bar, 'label', '')
  const toggle = element(label, 'input', '')
  toggle.type = 'checkbox'
  toggle.checked = true
  label.append(' Границы участков')
  const providers = createProviders(bar)
  const status = element(bar, 'output', '')
  const container = element(panel, 'aside', '')
  container.setAttribute('aria-label', row.cemetery + ', участок ' + row.number)

  let map
  panel.ontoggle = () => {
    if (!panel.open) {
      map?.remove()
      map = null
      return
    }
    map = L.map(container, { preferCanvas: true, maxZoom: 23, minZoom: 14, scrollWheelZoom: false })
    const layer = L.layerGroup().addTo(map)
    const target = [Number(center.lat), Number(center.lon)]
    const marker = L.circleMarker(target, { color: '#b52e00', fillOpacity: 0.8, radius: 6 })
    let loaded
    let revision = 0
    async function draw() {
      if (!map || !toggle.checked) return
      if (map.getZoom() < 19) {
        revision++
        layer.clearLayers()
        layer.addLayer(marker)
        loaded = null
        status.textContent = 'Приблизьте карту, чтобы увидеть границы.'
        return
      }
      if (loaded?.contains(map.getBounds())) return
      const bounds = map.getBounds().pad(0.2)
      const id = ++revision
      status.textContent = 'Загрузка участков…'
      try {
        const params = new URLSearchParams({
          plot: row.id, west: bounds.getWest(), south: bounds.getSouth(),
          east: bounds.getEast(), north: bounds.getNorth()
        })
        const data = await request('/boundaries', params.toString())
        if (!map || id !== revision || !panel.open) return
        layer.clearLayers()
        loaded = data.limited ? null : bounds
        let selected
        for (const plot of data.rows) {
          const current = plot.id === row.id
          const polygon = L.polygon(plot.points.map(([lon, lat]) => [lat, lon]), {
            color: current ? '#b52e00' : '#24528b',
            fillColor: current ? '#ff7315' : '#568fd0',
            fillOpacity: current ? 0.65 : 0.15,
            weight: current ? 3 : 1,
            smoothFactor: 0
          })
          polygon.on('click', event => showPlotPopup(map, plot, event.latlng))
          layer.addLayer(polygon)
          if (current) selected = polygon
        }
        selected?.bringToFront()
        status.textContent = data.limited ? 'Показана часть участков. Приблизьте карту.' :
          data.rows.length ? '' : 'В этой области нет границ в реестре.'
      } catch (error) {
        if (id === revision) status.textContent = error.message
      }
    }
    toggle.onchange = () => {
      if (toggle.checked) {
        layer.addTo(map)
        draw()
      } else {
        revision++
        layer.remove()
        status.textContent = ''
      }
    }
    home.onclick = () => {
      map.closePopup()
      map.setView(target, 21)
    }
    map.on('moveend', draw)
    home.click()
    providers(map)
  }
}

function showPlot(group, row) {
  const article = element(group, 'article', '')
  const heading = element(article, 'h3', 'Участок ' + row.number)
  const center = plotCenter(row.geo)
  if (center) {
    const { lon, lat } = center
    const point = lon + ',' + lat
    mapLink(heading, 'G', 'Google Maps', 'https://www.google.com/maps/search/?api=1&query=' + lat + '%2C' + lon)
    mapLink(heading, 'Y', 'Яндекс Карты', 'https://yandex.ru/maps/?ll=' + point + '&z=20&pt=' + point + ',pm2rdm')
    mapLink(heading, 'O', 'OpenStreetMap', 'https://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lon + '#map=20/' + lat + '/' + lon)
  }
  if (row.gid) {
    const path = cemeteryPath(row.cemetery)
    const url = path ? 'https://epoisk.ru/burmsk/cemetery/' + path + '/map/' : 'https://epoisk.ru/burmsk/'
    mapLink(heading, 'E', 'E-poisk', url + '?gid=' + encodeURIComponent(row.gid))
  }
  const lines = [row.cemetery, 'Участок ' + row.number]
  for (const person of row.people) {
    const name = displayName(person.name)
    const line = element(article, 'div', name)
    const dates = displayDate(person.born) + ' — ' + displayDate(person.died)
    element(line, 'span', dates)
    lines.push(name + ' (' + dates + ')')
  }
  if (center) lines.push('GPS: ' + center.lat + ', ' + center.lon)
  addCopyButton(heading, lines.join('\n'))
  if (center) addBoundaries(article, row, center)
  const detail = element(article, 'details', '')
  element(detail, 'summary', 'Сведения об участке')
  element(detail, 'p', 'Global_id: ' + row.gid + ' · Тип захоронения: ' + (row.type || '—') +
    ' · Надмогильное сооружение: ' + (row.stone || '—'))
  if (row.geo) element(detail, 'p', row.geo)
  element(detail, 'pre', row.inscription)
}

function renderRows(rows) {
  displayed = rows
  results.querySelectorAll('.boundaries[open]').forEach(panel => panel.open = false)
  results.replaceChildren()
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
    renderRows(rows)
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
  query = new URLSearchParams({ nameOrder })
  for (const [key, value] of new FormData(form)) if (value.trim()) query.set(key, value.trim())
  find(0)
}
form.onreset = clearResults
$('#prev').onclick = () => find(current - 25)
$('#next').onclick = () => find(current + 25)
status()
