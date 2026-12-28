let googleSession

async function googleLayer(map, key, signal) {
  const host = 'https://tile.googleapis.com'
  const apiKey = encodeURIComponent(key)
  if (googleSession?.key !== key || googleSession.expiry * 1000 <= Date.now()) {
    const response = await fetch(host + '/v1/createSession?key=' + apiKey, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mapType: 'satellite', language: 'ru-RU', region: 'RU' })
    })
    if (!response.ok) throw Error('Google Maps: проверьте ключ и доступ к Map Tiles API.')
    googleSession = { ...await response.json(), key }
  }
  const auth = '?session=' + encodeURIComponent(googleSession.session) + '&key=' + apiKey
  const layer = L.tileLayer(host + '/v1/2dtiles/{z}/{x}/{y}' + auth, { maxZoom: 23 })
  // Google supplies the imagery credits and native zoom for each viewport.
  let revision = 0
  async function update() {
    const id = ++revision
    const b = map.getBounds()
    const params = new URLSearchParams({
      zoom: map.getZoom(), north: b.getNorth(), south: b.getSouth(), east: b.getEast(), west: b.getWest()
    })
    const response = await fetch(host + '/tile/v1/viewport' + auth + '&' + params, { signal })
    if (!response.ok) throw Error('Google Maps: нет данных для этой области.')
    const info = await response.json()
    if (signal.aborted || id !== revision) return
    const credits = document.createElement('span')
    credits.textContent = info.copyright
    const attribution = 'Google Maps · ' + credits.innerHTML
    const zoom = Math.max(...info.maxZoomRects.map(rect => rect.maxZoom))
    if (!Number.isFinite(zoom)) throw Error('Google Maps: нет снимков для этой области.')
    if (map.hasLayer(layer)) map.attributionControl.removeAttribution(layer.options.attribution)
    layer.options.attribution = attribution
    if (map.hasLayer(layer)) map.attributionControl.addAttribution(attribution)
    if (layer.options.maxNativeZoom !== zoom) {
      layer.options.maxNativeZoom = zoom
      if (map.hasLayer(layer)) layer.redraw()
    }
  }
  await update()
  if (!signal.aborted) {
    const refresh = () => update().catch(() => {
      if (!signal.aborted) layer.fire('tileerror')
    })
    map.on('moveend', refresh)
    signal.addEventListener('abort', () => map.off('moveend', refresh))
  }
  return layer
}

function createProviders(bar) {
  // Each form scopes its radio buttons to a single search result.
  const form = element(bar, 'form', '')
  form.className = 'providers'
  form.setAttribute('aria-label', 'Подложка карты')
  const names = { osm: 'OpenStreetMap', google: 'Google Maps', yandex: 'Яндекс Карты' }
  for (const [value, name] of Object.entries(names)) {
    const label = element(form, 'label', '')
    const radio = element(label, 'input', '')
    radio.type = 'radio'
    radio.name = 'provider'
    radio.value = value
    radio.checked = value === 'osm'
    label.append(' ' + name)
  }
  const keyBar = element(form, 'div', '')
  keyBar.className = 'map-key'
  keyBar.hidden = true
  const prompt = element(keyBar, 'output', '')
  const field = element(keyBar, 'input', '')
  field.type = 'password'
  field.autocomplete = 'off'
  field.placeholder = 'Ключ API'
  field.setAttribute('aria-label', 'Ключ API')
  element(keyBar, 'button', 'Сохранить и применить').type = 'submit'
  const forget = element(form, 'button', 'Удалить ключ')
  forget.type = 'button'
  forget.hidden = true

  return function attach(map) {
    let tiles
    let controller
    function clear() {
      controller?.abort()
      tiles?.remove()
      tiles = null
    }
    async function select(key) {
      clear()
      controller = new AbortController()
      const { signal } = controller
      const provider = form.elements.provider.value
      field.value = ''
      keyBar.hidden = true
      forget.hidden = true
      function ask(message) {
        prompt.textContent = message
        keyBar.hidden = false
      }
      if (provider === 'osm') {
        tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxNativeZoom: 19, maxZoom: 23,
          attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>'
        })
      } else {
        const params = new URLSearchParams({ provider })
        if (key !== undefined) params.set('key', key)
        try {
          const saved = await request('/config', params.toString())
          if (signal.aborted) return
          if (key === undefined) key = saved.key
          if (provider === 'google' && !key) googleSession = null
        } catch (error) {
          if (!signal.aborted) ask(error.message)
          return
        }
        if (!key) {
          ask('Ключ ' + (provider === 'google' ? 'Google Map Tiles API' : 'Яндекс Tiles API') + ' будет сохранён в .local/config.yaml.')
          return
        }
        forget.hidden = false
        if (provider === 'google') {
          try {
            const layer = await googleLayer(map, key, signal)
            if (signal.aborted) return
            tiles = layer
          } catch (error) {
            if (!signal.aborted) ask(error.message)
            return
          }
        } else {
          const url = 'https://tiles.api-maps.yandex.ru/v1/tiles/?lang=ru_RU&l=map&projection=web_mercator&x={x}&y={y}&z={z}&apikey='
          tiles = L.tileLayer(url + encodeURIComponent(key), { maxNativeZoom: 20, maxZoom: 23 })
          const logo = L.control({ position: 'bottomleft' })
          logo.onAdd = () => {
            const link = document.createElement('a')
            link.href = 'https://yandex.ru/maps/'
            link.target = '_blank'
            link.rel = 'noopener noreferrer'
            const image = element(link, 'img', '')
            image.src = '/yandex.png'
            image.alt = 'Яндекс'
            image.width = 88
            return link
          }
          logo.addTo(map)
          signal.addEventListener('abort', () => logo.remove())
        }
        tiles.on('tileerror', () => {
          if (!signal.aborted) ask(names[provider] + ': проверьте подключение и ключ API.')
        })
      }
      tiles.addTo(map)
    }
    form.onchange = event => {
      if (event.target.name === 'provider') select()
    }
    forget.onclick = () => select('')
    form.onsubmit = event => {
      event.preventDefault()
      if (field.value.trim()) select(field.value.trim())
    }
    map.once('unload', clear)
    select()
  }
}
