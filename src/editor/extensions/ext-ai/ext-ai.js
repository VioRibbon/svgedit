import { apply, parse, selection } from './shapes.js'

const rules = 'Return SVG markup only. No Markdown, style, transform, CSS, IDs, links, text or groups. Use only path, circle, rect, ellipse, polygon, polyline and line with plain decimal coordinates and explicit hex colors or none on each shape. No scientific notation.'

async function request (url, key, model, prompt, markup) {
  const task = markup
    ? 'Return only the same type of element. For a color edit copy the geometry exactly. For a shape edit make the difference clear at icon size while preserving the attachment edge, position and unrelated attributes. Shape: ' + markup
    : 'Return one <svg viewBox="0 0 256 256"> with no other root attributes or background. Design a distinctive vector mark readable at 32px. Start with the recognizable silhouette and natural proportions. Use smooth continuous curves, deliberate negative space and a limited palette unless asked otherwise. Each distinct appendage must be a single separately editable path, not duplicated in the body or shading. Use precise shared edges or slight overlap at joins. Center the artwork with a small clear margin.'
  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(60000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: rules + ' ' + task }, { role: 'user', content: prompt }]
      })
    })
  } catch {
    throw new Error('Connection failed. Check the endpoint, network and browser CORS policy.')
  }
  if (!response.ok) throw new Error('Provider returned HTTP ' + response.status)
  const data = await response.json().catch(() => null)
  return data?.choices?.[0]?.message?.content
}

function panel (editor) {
  const { svgCanvas: canvas, configObj } = editor
  const host = document.createElement('aside')
  host.id = 'ext-ai'
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = `
    <style>
      :host{position:fixed;right:52px;top:68px;z-index:20;font:13px/1.45 system-ui;color:#192536}
      details{background:white;border:1px solid #c8ced5;border-radius:10px;box-shadow:0 5px 20px #14253a22}
      summary{cursor:pointer;padding:10px 14px;font-weight:650}
      section{padding:0 14px 14px;width:min(224px,65vw);max-height:65vh;overflow:auto}
      label{display:block;margin:0 0 9px}
      input,textarea{box-sizing:border-box;width:100%;padding:7px;border:1px solid #adb9c6;border-radius:5px;font:inherit;color:inherit;margin-top:3px}
      textarea{resize:vertical;display:block}
      button{font:inherit;font-weight:600;background:#145cb8;color:white;border:0;border-radius:5px;padding:8px;cursor:pointer}
      button+button{background:#e3edfc;color:#154780}
      button:disabled{opacity:.6;cursor:wait}
      output,small{display:block;font-size:12px;color:#516174;overflow-wrap:anywhere}
      output:not(:empty){margin-top:9px;color:#174a84}
      small{margin-bottom:10px}
    </style>
    <details open>
      <summary>AI icon</summary>
      <section>
        <label>API base URL<input id="base" type="url" placeholder="https://…/v1"></label>
        <label>Model<input id="model" autocomplete="off"></label>
        <label>API key · this tab only<input type="password" id="key" autocomplete="off"></label>
        <label>Prompt<textarea id="prompt" rows="4" maxlength="2000"></textarea></label>
        <small>Generate sends your prompt. Edit also sends the selected shape’s geometry and colors to this endpoint. Charges may apply.</small>
        <button id="generate">Generate</button>
        <button id="edit">Edit selection</button>
        <output role="status"></output>
      </section>
    </details>`
  const field = id => root.getElementById(id)
  const status = root.querySelector('output')
  const base = field('base')
  const key = field('key')
  const model = field('model')
  const { forceStorage, noStorageOnLoad } = configObj.curConfig
  if (editor.storage && (forceStorage || (!noStorageOnLoad && /(?:^|;\s*)svgeditstore=(prefsOnly|prefsAndContent)/.test(document.cookie)))) {
    base.value = editor.storage.getItem('svg-edit-aiBase') || ''
    model.value = editor.storage.getItem('svg-edit-aiModel') || ''
  }
  base.oninput = () => { key.value = '' }
  host.addEventListener('keydown', event => event.stopPropagation())
  const parent = () => canvas.getCurrentGroup() || canvas.getCurrentDrawing().getCurrentLayer()
  async function run (edit) {
    const prompt = field('prompt').value.trim()
    const layer = parent()
    const controls = root.querySelectorAll('input, textarea, button')
    try {
      if (!key.value.trim()) throw new Error('Enter an API key.')
      if (!model.value.trim() || !prompt) throw new Error('Enter a model and a prompt.')
      const url = URL.parse(base.value.trim())
      if (!url || url.username || url.password || url.search || url.hash ||
        !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
        throw new Error('Use an HTTPS or localhost API base URL without credentials or query parameters.')
      }
      url.pathname = url.pathname.replace(/\/$/, '') + '/chat/completions'
      const { el, markup } = edit ? selection(canvas) : {}
      configObj.pref('aiBase', base.value.trim())
      configObj.pref('aiModel', model.value.trim())
      const original = el?.outerHTML
      controls.forEach(control => { control.disabled = true })
      status.textContent = 'Waiting for ' + url.host + '…'
      const text = await request(url, key.value.trim(), model.value.trim(), prompt, markup)
      if (!layer.isConnected || parent() !== layer || (el && (!el.isConnected || el.outerHTML !== original || selection(canvas).el !== el))) {
        throw new Error('Selection or drawing changed. Try again.')
      }
      apply(canvas, layer, el, parse(text, el))
      status.textContent = edit ? 'Shape updated.' : 'Icon added. Double-click to enter the group, then select a shape.'
    } catch (error) {
      status.textContent = error.message
    } finally {
      controls.forEach(control => { control.disabled = false })
    }
  }
  field('generate').onclick = () => run(false)
  field('edit').onclick = () => run(true)
  document.body.append(host)
}

export default {
  name: 'ai',
  init () {
    return { name: 'AI icon', callback: () => panel(this) }
  }
}
