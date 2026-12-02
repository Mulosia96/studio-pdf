import { registerOfflineShell } from './offline-shell.js'

function makeElement(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text) element.textContent = text
  return element
}

export function installLaunchScreen({ id, title, description, actions = [], templates = [], nameField, onResume }) {
  if (!id || !title) throw new Error('La schermata di avvio richiede un id e un titolo.')
  void registerOfflineShell()

  const overlay = makeElement('section', 'studio-launch-screen')
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-labelledby', `launch-title-${id}`)

  const card = makeElement('div', 'studio-launch-card')
  const head = makeElement('div', 'studio-launch-head')
  const brand = makeElement('span', 'studio-launch-brand', 'STUDIO')
  const heading = makeElement('h1', '', title)
  heading.id = `launch-title-${id}`
  const intro = makeElement('p', 'studio-launch-description', description || 'Scegli da dove iniziare. I tuoi file restano sul dispositivo.')
  head.append(brand, heading, intro)

  let nameInput
  if (nameField) {
    const label = makeElement('label', 'studio-launch-name')
    label.textContent = nameField.label || 'Come vuoi chiamare il tuo spazio?'
    nameInput = makeElement('input')
    nameInput.type = 'text'
    nameInput.maxLength = nameField.maxLength || 60
    nameInput.placeholder = nameField.placeholder || 'Il mio spazio'
    nameInput.autocomplete = 'organization'
    nameInput.value = nameField.value || ''
    nameInput.required = nameField.required !== false
    label.append(nameInput)
    head.append(label)
  }

  const actionGrid = makeElement('div', 'studio-launch-actions')
  const alert = makeElement('p', 'studio-launch-error')
  alert.hidden = true
  const readName = () => nameInput?.value.trim() || ''
  const complete = () => {
    try { localStorage.setItem(`studio-launch:${id}`, 'done') } catch { /* Il percorso senza storage resta utilizzabile. */ }
    overlay.hidden = true
  }

  const run = async (handler, button) => {
    if (nameInput?.required && !readName()) {
      nameInput.focus()
      alert.textContent = 'Scrivi un nome per continuare.'
      alert.hidden = false
      return
    }
    button.disabled = true
    alert.hidden = true
    try {
      const result = await handler?.({ name: readName() })
      if (result !== false) complete()
    } catch (error) {
      alert.textContent = error?.message || 'Non è stato possibile avviare questa opzione.'
      alert.hidden = false
    } finally { button.disabled = false }
  }

  actions.forEach((action) => {
    const button = makeElement('button', `studio-launch-action${action.primary ? ' is-primary' : ''}`)
    button.type = 'button'
    const icon = makeElement('span', 'studio-launch-action-icon', action.icon || '↗')
    const copy = makeElement('span', 'studio-launch-action-copy')
    copy.append(makeElement('strong', '', action.title), makeElement('small', '', action.description || ''))
    button.append(icon, copy)
    button.addEventListener('click', () => run(action.run, button))
    actionGrid.append(button)
  })

  card.append(head, actionGrid, alert)
  if (templates.length) {
    const templateSection = makeElement('section', 'studio-launch-template-section')
    const templateHeading = makeElement('div', 'studio-launch-template-heading')
    templateHeading.append(makeElement('h2', '', 'Parti da un modello'), makeElement('p', '', 'Strutture pronte da personalizzare.'))
    const templateGrid = makeElement('div', 'studio-launch-templates')
    templates.forEach((template) => {
      const button = makeElement('button', 'studio-launch-template')
      button.type = 'button'
      button.append(makeElement('span', 'studio-launch-template-icon', template.icon || '▤'))
      button.append(makeElement('strong', '', template.title), makeElement('small', '', template.description || ''))
      button.addEventListener('click', () => run(template.run, button))
      templateGrid.append(button)
    })
    templateSection.append(templateHeading, templateGrid)
    card.append(templateSection)
  }

  const footer = makeElement('div', 'studio-launch-footer')
  footer.append(makeElement('span', '', 'Puoi modificare o sostituire i tuoi contenuti in qualsiasi momento.'))
  const resume = makeElement('button', 'studio-launch-resume', 'Continua nell’app')
  resume.type = 'button'
  resume.addEventListener('click', async () => {
    try { await onResume?.({ name: readName() }) } finally { complete() }
  })
  footer.append(resume)
  card.append(footer)
  overlay.append(card)
  document.body.append(overlay)

  let completePreviously = false
  try { completePreviously = localStorage.getItem(`studio-launch:${id}`) === 'done' } catch { /* Continua comunque senza localStorage. */ }
  overlay.hidden = completePreviously

  return {
    show: () => { overlay.hidden = false; nameInput?.focus() },
    close: complete,
    get name() { return readName() }
  }
}
