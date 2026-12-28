// JSON exports contain GeoJSON. XLSX exports use "{coordinates=[...], type=Polygon}".
function ring(geo) {
  if (!geo) return
  let points
  if (geo.includes('type=Polygon')) {
    points = Array.from(geo.matchAll(/\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]/g),
      match => [Number(match[1]), Number(match[2])])
  } else {
    try {
      const shape = JSON.parse(geo)
      if (shape?.type === 'Polygon') points = shape.coordinates?.[0]
    } catch {
      return
    }
  }
  if (!Array.isArray(points) || points.length < 3) return
  if (points.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Math.abs(p[0]) <= 180 &&
      Number.isFinite(p[1]) && Math.abs(p[1]) <= 90)) return points
}

export function boundaries(db, params) {
  const [west, south, east, north] = [params.west, params.south, params.east, params.north].map(Number)
  if (![west, south, east, north].every(Number.isFinite) || west >= east || south >= north)
    throw Error('Неверные границы карты.')
  const origin = db.prepare('SELECT cemetery FROM plots WHERE id=?').get(params.plot)
  if (!origin) throw Error('Участок не найден.')

  // Older registries contain only plots with searchable inscriptions.
  let sql = 'SELECT id, number, gid, geo FROM plots WHERE cemetery=$cemetery'
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='unindexed'").get())
    sql += ' UNION ALL SELECT -rowid, number, NULL, geo FROM unindexed WHERE cemetery=$cemetery'
  const rows = []
  for (const row of db.prepare(sql).iterate({ cemetery: origin.cemetery })) {
    const points = ring(row.geo)
    if (!points) continue
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity
    for (const [lon, lat] of points) {
      left = Math.min(left, lon)
      right = Math.max(right, lon)
      bottom = Math.min(bottom, lat)
      top = Math.max(top, lat)
    }
    if (right < west || left > east || top < south || bottom > north) continue
    if (rows.length === 4000) return { rows, limited: true }
    rows.push({ id: row.id, number: row.number, gid: row.gid, points })
  }
  return { rows, limited: false }
}
