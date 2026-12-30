export function drawChart(ctx, bounds, series, { levels = [], selected, detailed = false, light = false } = {}) {
  const { x, y, width, height } = bounds
  const priceY = value => y + (90 - value) * height / 43
  const candleWidth = width / (series.length + 2)
  ctx.lineWidth = 1
  ctx.strokeStyle = light ? '#ded9e6' : '#272137'
  for (let i = 0; i <= 5; i++) {
    ctx.beginPath()
    ctx.moveTo(x, y + i * height / 5)
    ctx.lineTo(x + width, y + i * height / 5)
    ctx.stroke()
  }
  for (let i = 0; i <= 8; i++) {
    ctx.beginPath()
    ctx.moveTo(x + i * width / 8, y)
    ctx.lineTo(x + i * width / 8, y + height)
    ctx.stroke()
  }
  if (levels.length) {
    ctx.fillStyle = light ? '#6936bc25' : '#b17cfe22'
    ctx.fillRect(x, priceY(63), width, priceY(60) - priceY(63))
  }
  series.forEach((close, index) => {
    const open = index ? series[index - 1] : close - 2
    const px = x + candleWidth * (index + 1)
    const top = priceY(Math.max(open, close) + 1 + index % 3 * .5)
    const bottom = priceY(Math.min(open, close) - 1.5)
    ctx.strokeStyle = ctx.fillStyle = close >= open ? (light ? '#167965' : '#5ed9b5') : (light ? '#af473b' : '#e58b8d')
    ctx.beginPath()
    ctx.moveTo(px, top)
    ctx.lineTo(px, bottom)
    ctx.stroke()
    ctx.fillRect(px - candleWidth * .25, priceY(Math.max(open, close)), candleWidth * .5, Math.max(2, Math.abs(priceY(open) - priceY(close))))
  })
  levels.forEach(({ value, label, index }) => {
    const active = index === selected
    ctx.strokeStyle = active ? (light ? '#6936bc' : '#c5a9ff') : (light ? '#857b93' : '#766986')
    ctx.lineWidth = active ? 2 : 1
    ctx.setLineDash(active ? [] : [5, 5])
    ctx.beginPath()
    ctx.moveTo(x, priceY(value))
    ctx.lineTo(x + width, priceY(value))
    ctx.stroke()
    ctx.setLineDash([])
    if (!detailed) return
    ctx.font = '11px IBM Plex Sans Variable, sans-serif'
    ctx.fillStyle = active ? (light ? '#6936bc' : '#e3ceff') : (light ? '#52475e' : '#a9a1b7')
    ctx.fillText(label, x + width + 6, priceY(value) + 4)
  })
}
