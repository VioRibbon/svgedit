const ns = 'http://www.w3.org/2000/svg'
const geometry = {
  path: 'd',
  rect: 'x y width height rx ry',
  circle: 'cx cy r',
  ellipse: 'cx cy rx ry',
  line: 'x1 x2 y1 y2',
  polygon: 'points',
  polyline: 'points'
}
const paint = 'fill stroke stroke-width stroke-linecap stroke-linejoin fill-rule opacity fill-opacity stroke-opacity'
const attributes = tag => (geometry[tag] + ' ' + paint).split(' ')
const number = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i
const finite = s => number.test(s) && Math.abs(Number(s)) <= 100000
const values = s => s.trim().split(/[\s,]+/)
const invalid = () => { throw new Error('Expected a simple SVG icon or shape. No changes made.') }

function allowed (name, value) {
  switch (name) {
    case 'fill':
    case 'stroke': return /^(?:none|#[\da-f]{3}|#[\da-f]{6})$/i.test(value)
    case 'stroke-linecap': return /^(butt|round|square)$/.test(value)
    case 'stroke-linejoin': return /^(miter|round|bevel)$/.test(value)
    case 'fill-rule': return /^(evenodd|nonzero)$/.test(value)
    case 'points': {
      const pts = values(value)
      return pts.length >= 4 && pts.length % 2 === 0 && pts.every(finite)
    }
    case 'd': {
      const path = value.replace(/\s+/g, ' ').trim()
      return /^[Mm][MmLlHhVvCcSsQqTtAaZz\d., +-]+$/.test(path) &&
        path.split(/[a-z,\s+-]+/i).filter(Boolean).every(finite) &&
        (!CSS.supports('d', 'path("M0 0")') || CSS.supports('d', 'path("' + path + '")'))
    }
    default: return finite(value) && (!/^(r|rx|ry|width|height|stroke-width)$/.test(name) || +value >= 0)
  }
}

// Model markup is never adopted. Build new SVG nodes from typed values only.
function shape (node) {
  const tag = node.localName
  if (node.namespaceURI !== ns || !Object.hasOwn(geometry, tag) || node.children.length) invalid()
  const result = document.createElementNS(ns, tag)
  for (const { name, value } of node.attributes) {
    if (name === 'xmlns' || name === 'id') continue
    if (!attributes(tag).includes(name) || !allowed(name, value)) invalid()
    result.setAttribute(name, value)
  }
  for (const name of ['d', 'width', 'height', 'r', 'rx', 'ry', 'points']) {
    if (tag === 'rect' && (name === 'rx' || name === 'ry')) continue
    if (geometry[tag].split(' ').includes(name) && !result.hasAttribute(name)) invalid()
  }
  return result
}

export function selection (canvas) {
  const list = canvas.getSelectedElements().filter(Boolean)
  const el = list[0]
  if (list.length !== 1 || !Object.hasOwn(geometry, el.localName) || el.children.length) {
    throw new Error('Select one simple shape. Double-click a group to enter it.')
  }
  const copy = document.createElementNS(ns, el.localName)
  for (const name of attributes(el.localName)) {
    const value = el.getAttribute(name)
    if (value !== null && allowed(name, value)) copy.setAttribute(name, value)
  }
  return { el, markup: shape(copy).outerHTML }
}

export function parse (text, target) {
  if (typeof text !== 'string' || text.length > 24000 || /<!|<\?/.test(text)) invalid()
  const xml = text.trim().replace(/^\x60{3}(?:svg|xml)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1')
  const doc = new DOMParser().parseFromString('<svg xmlns="' + ns + '">' + xml + '</svg>', 'image/svg+xml')
  const root = doc.documentElement.firstElementChild
  if (doc.querySelector('parsererror') || doc.documentElement.childElementCount !== 1 ||
    doc.documentElement.textContent.trim() || root.namespaceURI !== ns) invalid()
  if (target) {
    if (root.localName !== target.localName) invalid()
    return shape(root)
  }
  if (root.localName !== 'svg' || !root.children.length || root.children.length > 64 ||
    [...root.attributes].some(a => !['viewBox', 'width', 'height', 'xmlns'].includes(a.name))) invalid()
  const box = values(root.getAttribute('viewBox') || '')
  if (box.length !== 4 || !box.every(finite) || +box[2] < 1 || +box[3] < 1) invalid()
  return { box: box.map(Number), shapes: Array.from(root.children, shape) }
}

export function apply (canvas, parent, target, result) {
  const { ChangeElementCommand, InsertElementCommand } = canvas.history
  const el = target || document.createElementNS(ns, 'g')
  if (target) {
    const old = {}
    for (const { name, value } of result.attributes) {
      if (el.getAttribute(name) !== value) {
        old[name] = el.getAttribute(name)
        el.setAttribute(name, value)
      }
    }
    if (!Object.keys(old).length) throw new Error('Model returned the same shape.')
    canvas.addCommandToHistory(new ChangeElementCommand(el, old, 'AI edit'))
  } else {
    const { w, h } = canvas.getResolution()
    const [x, y, width, height] = result.box
    const scale = 0.65 * Math.min(w / width, h / height)
    el.id = canvas.getNextId()
    const title = document.createElementNS(ns, 'title')
    title.textContent = 'AI icon'
    el.append(title)
    el.setAttribute('transform', 'translate(' + ((w - width * scale) / 2 - x * scale) + ' ' + ((h - height * scale) / 2 - y * scale) + ') scale(' + scale + ')')
    for (const child of result.shapes) {
      child.id = canvas.getNextId()
      el.append(child)
    }
    parent.append(el)
    canvas.addCommandToHistory(new InsertElementCommand(el, 'AI icon'))
  }
  canvas.selectOnly([el], true)
  canvas.call('changed', [el])
}
