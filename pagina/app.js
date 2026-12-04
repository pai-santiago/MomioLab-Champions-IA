// Presentación del proyecto: el servidor Python calcula modelos y entrega datos al navegador.
const $ = (selector) => document.querySelector(selector)
const $$ = (selector) => Array.from(document.querySelectorAll(selector))
const MODEL_LABELS = { naiveBayes: 'Naive Bayes', randomForest: 'Random Forest', monteCarlo: 'Monte Carlo' }
const MODEL_KEYS = ['naiveBayes', 'randomForest', 'monteCarlo']
const RESULT_LABELS = ['Local', 'Empate', 'Visitante']
const FEATURE_SHORT_LABELS = [
  'Puntos del local', 'Puntos del visitante', 'Goles a favor · local', 'Goles en contra · local',
  'Goles a favor · visitante', 'Goles en contra · visitante', 'Diferencia de goles · local',
  'Diferencia de goles · visitante', 'Victorias · local', 'Victorias · visitante',
  'Balance de puntos directos', 'Balance de goles directos',
]
const PRESENTATION_SLIDES = [
  {
    kicker: '01 · OBJETIVO', title: 'Un cruce, tres resultados posibles',
    body: 'MomioLab toma un partido de Champions y estima las probabilidades de victoria local, empate o victoria visitante. Compara tres modelos y deja ver las señales que sostienen cada lectura.',
    points: ['Solo Champions League y Copa de Europa', 'Dos equipos seleccionados por quien presenta', 'La salida se expresa como probabilidades 1X2'], visual: 'route',
  },
  {
    kicker: '02 · DATOS', title: 'Primero se construye el historial',
    body: 'El CSV reúne resultados históricos. Para entrenar, cada partido se convierte en un ejemplo usando únicamente partidos anteriores de los dos clubes.',
    points: ['Los encuentros del mismo día no se filtran entre sí', 'Se requieren al menos 3 partidos previos por equipo', 'La API del calendario no se mezcla con el entrenamiento local'], visual: 'history',
  },
  {
    kicker: '03 · VARIABLES', title: 'Doce señales, cinco familias',
    body: 'Las variables resumen forma, goles y duelos directos. El mismo conjunto se entrega a Naive Bayes y a Random Forest para comparar sus estimaciones.',
    points: ['La ventana reciente toma hasta 5 partidos previos', 'Los duelos directos se calculan desde la perspectiva del local actual', 'Abre “Ver variables” para consultar fórmula, unidad y valor de cada fila'], visual: 'features',
  },
  {
    kicker: '04 · LECTURA', title: 'Cada cifra tiene una unidad',
    body: 'Un valor no se interpreta solo: hay que leer qué mide, cómo se calcula y en qué unidad está expresado. La tabla muestra la entrada exacta del cruce.',
    points: ['Puntos y goles: promedio por partido', 'Victorias: proporción de 0 a 1', 'Duelos: diferencia promedio local menos visitante'], visual: 'example',
  },
  {
    kicker: '05 · MODELO 1', title: 'Naive Bayes compara distribuciones',
    body: 'Para cada resultado posible aprende medias y varianzas de las 12 variables. Después calcula qué tan probable sería observar estos valores bajo Local, Empate o Visitante.',
    points: ['Incluye la frecuencia previa de cada resultado', 'Usa densidades gaussianas para puntuar las variables', 'Normaliza los puntajes y entrega tres probabilidades'], visual: 'bayes',
  },
  {
    kicker: '06 · MODELO 2', title: 'Random Forest combina árboles',
    body: 'El bosque entrena árboles con muestras aleatorias del historial y subconjuntos de variables. Cada árbol vota; el sistema promedia sus probabilidades.',
    points: ['17 árboles con muestras bootstrap', 'Cada división explora 4 de las 12 variables', 'La profundidad se limita para controlar el crecimiento'], visual: 'forest',
  },
  {
    kicker: '07 · MODELO 3', title: 'Monte Carlo simula el partido',
    body: 'Estima la fuerza de ataque y defensa de cada equipo, ponderando más los partidos recientes, y simula el marcador miles de veces con una distribución de Poisson. Entrega el 1X2 y los marcadores exactos más probables.',
    points: ['Peso por recencia: los resultados del último año pesan mucho más', 'Goles esperados (λ) por equipo con base en su forma actual', '10,000 simulaciones por cruce para estimar probabilidades'], visual: 'montecarlo',
  },
  {
    kicker: '08 · EVALUACIÓN', title: 'La prueba respeta el tiempo',
    body: 'Se entrena con el bloque inicial y se evalúa en partidos posteriores. Así se aproxima mejor la pregunta real: ¿cómo habría respondido el modelo ante resultados que todavía no conocía?',
    points: ['Separación cronológica aproximada: 80% / 20%', 'Acierto mide la clase elegida correctamente', 'Log loss y Brier miden la calidad de las probabilidades'], visual: 'metrics',
  },
  {
    kicker: '09 · RESULTADO', title: 'La probabilidad no es certeza',
    body: 'MomioLab presenta las tres probabilidades y calcula el inverso de la mayor como momio teórico. Es una conversión educativa del modelo, no una cuota de mercado.',
    points: ['1 / probabilidad = momio justo teórico', 'No incluye margen de una casa ni garantiza resultados', 'No incorpora alineaciones, lesiones ni cuotas externas'], visual: 'output',
  },
]
const number = new Intl.NumberFormat('es-MX')
const pct = (value) => (Number(value) * 100).toFixed(1) + '%'
const average = (values) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0

const state = {
  matches: [],
  metrics: [],
  featureDetails: [],
  predictions: {},
  selectedModel: 'naiveBayes',
  fixtureFeed: null,
  fixtureFilter: 'all',
  fixturesLoading: false,
  fixturePolling: false,
  lastFixtureFetch: null,
  datasetCutoff: '',
  presentationIndex: 0,
}

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function formatDate(value, options = { dateStyle: 'medium' }) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('es-MX', { ...options, timeZone: 'America/Cancun' }).format(date)
}

function formatFeatureValue(value) {
  return Number.isFinite(Number(value)) ? Number(value).toFixed(2) : '—'
}

function setIndicator(elementId, type) {
  const node = $('#' + elementId)
  if (!node) return
  node.classList.remove('is-connected', 'is-warning', 'is-error')
  if (type === 'connected') node.classList.add('is-connected')
  else if (type === 'error') node.classList.add('is-error')
  else node.classList.add('is-warning')
}

function setApiStatus(feed) {
  const isConnected = feed?.state === 'connected' || feed?.state === 'stale'
  const stateLabel = isConnected ? (feed.state === 'stale' ? 'API con última copia' : 'API conectada') : feed?.state === 'not_configured' ? 'API sin token' : 'API no disponible'
  const statusType = feed?.state === 'connected' ? 'connected' : feed?.state === 'stale' || feed?.state === 'not_configured' ? 'warning' : 'error'
  $('#source-state').textContent = stateLabel
  $('#api-label').textContent = stateLabel
  $('#hero-api-label').textContent = isConnected ? 'Fuente activa · ' + (feed.provider || 'football-data.org') : 'Historial local listo · calendario no disponible'
  for (const id of ['source-indicator', 'api-indicator', 'hero-api-indicator']) setIndicator(id, statusType)
  $('#source-dialog-state').textContent = feed?.message || (isConnected ? 'Calendario y marcadores recibidos desde football-data.org.' : 'El historial local funciona; revisa el estado del token para actualizar el calendario.')
  $('#source-cutoff').textContent = state.datasetCutoff || '—'
}

function setCurrentDate() {
  const now = new Date()
  $('#current-date').textContent = new Intl.DateTimeFormat('es-MX', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Cancun',
  }).format(now)
}

function renderOverview(matches) {
  const teams = new Set()
  const wins = new Map()
  let homeWins = 0; let draws = 0; let awayWins = 0; let goals = 0
  for (const match of matches) {
    teams.add(match.home_team); teams.add(match.away_team)
    goals += match.home_goals + match.away_goals
    if (match.home_goals > match.away_goals) {
      homeWins += 1
      wins.set(match.home_team, (wins.get(match.home_team) ?? 0) + 1)
    } else if (match.home_goals < match.away_goals) {
      awayWins += 1
      wins.set(match.away_team, (wins.get(match.away_team) ?? 0) + 1)
    } else draws += 1
  }

  const seasons = [...new Set(matches.map((match) => match.season))].sort()
  const first = matches[0]?.date ?? '—'
  const last = matches.at(-1)?.date ?? '—'
  state.datasetCutoff = last
  const stats = [
    [number.format(matches.length), 'partidos históricos'],
    [number.format(teams.size), 'clubes distintos'],
    [number.format(seasons.length), 'temporadas'],
    [average(matches.map((match) => match.home_goals + match.away_goals)).toFixed(2), 'goles por partido'],
  ]
  const statBox = $('#overview-stats')
  statBox.replaceChildren()
  for (const [value, label] of stats) {
    const item = element('div', 'stat-item')
    item.append(element('strong', '', value), element('span', '', label))
    statBox.append(item)
  }

  const outcomes = [
    ['Victoria local', homeWins], ['Empate', draws], ['Victoria visitante', awayWins],
  ]
  const outcomeList = $('#historical-outcomes')
  outcomeList.replaceChildren()
  for (const [label, value] of outcomes) {
    const row = element('div', 'outcome-row')
    const track = element('div', 'outcome-track')
    const fill = element('div', 'outcome-fill')
    const share = value / matches.length
    fill.style.width = (share * 100) + '%'
    track.append(fill)
    row.append(element('span', 'outcome-label', label), track, element('span', 'outcome-value', number.format(value) + ' · ' + pct(share)))
    outcomeList.append(row)
  }

  const topList = $('#top-clubs')
  topList.replaceChildren()
  const top = [...wins.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)
  for (const [team, count] of top) {
    const li = element('li')
    li.append(element('span', '', team), element('strong', '', number.format(count)))
    topList.append(li)
  }

  $('#history-count-short').textContent = number.format(matches.length) + ' partidos históricos'
  $('#data-source-note').textContent = 'Historial de ' + seasons[0] + ' a ' + seasons.at(-1) + ' (' + first + ' a ' + last + '). El calendario vigente se consulta por separado; no modifica el archivo que entrena los modelos.'
  setApiStatus(state.fixtureFeed)
}

function fillTeamSelectors(matches) {
  const teams = [...new Set(matches.flatMap((match) => [match.home_team, match.away_team]))].sort((a, b) => a.localeCompare(b, 'es'))
  for (const selector of [$('#home-team'), $('#away-team')]) {
    selector.replaceChildren()
    for (const team of teams) {
      const option = element('option', '', team)
      option.value = team
      selector.append(option)
    }
  }
  const findTeam = (text) => teams.find((team) => team.toLowerCase().includes(text.toLowerCase()))
  $('#home-team').value = findTeam('real madrid') ?? teams[0]
  $('#away-team').value = findTeam('bayern') ?? teams.find((team) => team !== $('#home-team').value) ?? teams[1]
}

async function requestPrediction(modelKey, homeName, awayName) {
  const response = await fetch('/api/predict', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ home: homeName, away: awayName, model: modelKey }),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'No se pudo calcular la predicción.')
  return result
}

async function analyzeMatch(options = {}) {
  const homeName = $('#home-team').value
  const awayName = $('#away-team').value
  const button = $('#analyze-button')
  const status = $('#prediction-status')
  const error = $('#prediction-error')
  if (!homeName || !awayName || homeName === awayName) {
    error.textContent = 'Elige dos equipos distintos para analizar el cruce.'
    error.hidden = false
    status.hidden = true
    return
  }

  error.hidden = true
  status.hidden = false
  status.textContent = 'Python está evaluando el mismo cruce con Naive Bayes, Random Forest y Monte Carlo…'
  button.disabled = true
  button.querySelector('span').textContent = 'Calculando…'
  try {
    const entries = await Promise.all(MODEL_KEYS.map((key) => requestPrediction(key, homeName, awayName)))
    state.predictions = Object.fromEntries(MODEL_KEYS.map((key, index) => [key, entries[index]]))
    if (!state.predictions[state.selectedModel]) state.selectedModel = 'naiveBayes'
    renderPredictionResults(homeName, awayName)
    renderScorelines()
    renderTeamHistory(homeName, awayName)
    if (!$('#variable-details').hidden) renderVariableTable()
    if (!$('#signals-panel').hidden) renderSignals()
    renderPresentation()
    status.textContent = 'Comparación lista para ' + homeName + ' vs ' + awayName + '.'
    if (options.scroll) $('#match-analysis').scrollIntoView({ behavior: 'smooth', block: 'start' })
  } catch (problem) {
    error.textContent = problem.message
    error.hidden = false
    status.hidden = true
  } finally {
    button.disabled = false
    button.querySelector('span').textContent = 'Analizar cruce'
  }
}

function renderPredictionResults(homeName, awayName) {
  const container = $('#prediction-results')
  container.replaceChildren()
  for (const modelKey of MODEL_KEYS) {
    const result = state.predictions[modelKey]
    if (!result) continue
    const row = element('article', 'model-result' + (modelKey === state.selectedModel ? ' is-selected' : ''))
    const header = element('div', 'model-result-head')
    const selectButton = element('button', 'model-select')
    selectButton.type = 'button'
    selectButton.setAttribute('aria-pressed', String(modelKey === state.selectedModel))
    selectButton.dataset.model = modelKey
    selectButton.append(element('span', 'model-radio'), element('span', '', MODEL_LABELS[modelKey]))
    selectButton.addEventListener('click', () => selectModel(modelKey))
    const predictedIndex = result.probabilities.indexOf(Math.max(...result.probabilities))
    const badge = element('span', 'result-badge' + (predictedIndex === 2 ? ' is-away' : ''), 'Más probable · ' + RESULT_LABELS[predictedIndex])
    header.append(selectButton, badge)

    const bar = element('div', 'probability-bar')
    bar.setAttribute('role', 'img')
    bar.setAttribute('aria-label', MODEL_LABELS[modelKey] + ': Local ' + pct(result.probabilities[0]) + ', Empate ' + pct(result.probabilities[1]) + ', Visitante ' + pct(result.probabilities[2]))
    const segmentClasses = ['probability-segment local', 'probability-segment draw', 'probability-segment away']
    result.probabilities.forEach((probability, index) => {
      const segment = element('span', segmentClasses[index])
      segment.style.width = Math.max(0, probability * 100) + '%'
      bar.append(segment)
    })
    const values = element('div', 'probability-labels')
    const names = ['Local', 'Empate', 'Visitante']
    result.probabilities.forEach((probability, index) => {
      const label = element('span', 'probability-label')
      label.append(element('span', '', names[index]), element('strong', '', pct(probability)))
      values.append(label)
    })
    row.append(header, bar, values)
    container.append(row)
  }
  renderMomio()
  $('#model-focus').value = state.selectedModel
  $('#selected-model-label').textContent = MODEL_LABELS[state.selectedModel]
}

function renderMomio() {
  const selected = state.predictions[state.selectedModel]
  const summary = $('#odds-summary')
  summary.replaceChildren()
  if (!selected) return
  const names = [$('#home-team').value, 'Empate', $('#away-team').value]
  const index = selected.probabilities.indexOf(Math.max(...selected.probabilities))
  const label = element('div', 'momio-label')
  label.append(element('span', '', 'Momio justo teórico · ' + MODEL_LABELS[state.selectedModel] + ' · ' + names[index]))
  const numberValue = element('strong', 'momio-number', selected.probabilities[index] > 0 ? (1 / selected.probabilities[index]).toFixed(2) : '—')
  const note = element('span', 'momio-note', 'Conversión del modelo; no es cuota de una casa.')
  summary.append(label, numberValue, note)
}

function renderScorelines() {
  const panel = $('#scoreline-panel')
  const result = state.predictions.monteCarlo
  // El panel de marcadores solo tiene sentido cuando Monte Carlo es el modelo elegido.
  const show = state.selectedModel === 'monteCarlo' && result && Array.isArray(result.scorelines) && result.scorelines.length
  panel.hidden = !show
  if (!show) return

  const grid = $('#scoreline-grid')
  grid.replaceChildren()
  const maximum = Math.max(...result.scorelines.map((item) => item.probability), 0.0001)
  const predictedIndex = result.probabilities.indexOf(Math.max(...result.probabilities))
  result.scorelines.forEach((item) => {
    const card = element('div', 'scoreline-card')
    const outcome = item.home > item.away ? 0 : item.home === item.away ? 1 : 2
    if (outcome === predictedIndex) card.classList.add('is-favored')
    card.append(element('span', 'scoreline-score', item.home + '–' + item.away))
    const track = element('div', 'scoreline-track')
    const fill = element('span', 'scoreline-fill')
    fill.style.width = (item.probability / maximum * 100) + '%'
    track.append(fill)
    card.append(track, element('strong', 'scoreline-prob', pct(item.probability)))
    grid.append(card)
  })

  const runs = result.simulations ? number.format(result.simulations) : '10,000'
  $('#scoreline-runs').textContent = runs + ' simulaciones'
  const xg = result.expectedGoals
  const home = $('#home-team')?.value || 'Local'
  const away = $('#away-team')?.value || 'Visitante'
  const half = result.halfLifeDays ? Math.round(result.halfLifeDays / 30) : null
  const recency = half ? ' · peso por recencia: vida media ~' + half + ' meses' : ''
  $('#scoreline-context').textContent = xg
    ? 'Goles esperados: ' + home + ' ' + Number(xg.home).toFixed(2) + ' · ' + away + ' ' + Number(xg.away).toFixed(2) + recency + '.'
    : 'Distribución de marcadores simulados para el cruce.'
}

function selectModel(modelKey) {
  if (!state.predictions[modelKey]) return
  state.selectedModel = modelKey
  $('#model-focus').value = modelKey
  renderPredictionResults($('#home-team').value, $('#away-team').value)
  renderScorelines()
  if (!$('#signals-panel').hidden) renderSignals()
  if (!$('#variable-details').hidden) renderVariableTable()
  renderPresentation()
}

function renderMetrics(metrics, validationNote) {
  const tbody = $('#metrics-table')
  tbody.replaceChildren()
  const lowestLoss = Math.min(...metrics.map((item) => item.logLoss))
  const lowestBrier = Math.min(...metrics.map((item) => item.brier))
  for (const item of metrics) {
    const row = element('tr')
    if (item.logLoss === lowestLoss && item.brier === lowestBrier) row.classList.add('is-better')
    const values = [item.name, pct(item.accuracy), item.logLoss.toFixed(3), item.brier.toFixed(3)]
    values.forEach((value) => row.append(element('td', '', value)))
    tbody.append(row)
  }
  const sample = metrics[0]?.sample ?? 0
  $('#sample-count').replaceChildren(element('span', '', number.format(sample)), element('small', '', 'partidos'))
  $('#validation-note').textContent = validationNote
}

function visualTile(label, value, note = '') {
  const tile = element('div', 'presentation-stat')
  tile.append(element('span', 'presentation-stat-label', label), element('strong', 'presentation-stat-value', value))
  if (note) tile.append(element('span', 'presentation-stat-note', note))
  return tile
}

function buildPresentationVisual(kind) {
  const visual = element('aside', 'presentation-visual presentation-visual-' + kind)
  visual.setAttribute('aria-label', 'Ilustración explicativa de la diapositiva')

  if (kind === 'route') {
    const steps = [
      ['01', 'Historial', 'CSV de Champions'],
      ['02', '12 señales', 'Forma y goles'],
      ['03', 'Tres modelos', 'Bayes · bosque · Monte Carlo'],
      ['04', 'Salida 1X2', 'Local · empate · visita'],
    ]
    const route = element('div', 'presentation-route')
    steps.forEach(([numberText, title, note], index) => {
      const step = element('div', 'presentation-route-step')
      step.append(element('span', 'route-number', numberText), element('strong', '', title), element('small', '', note))
      route.append(step)
      if (index < steps.length - 1) route.append(element('span', 'route-arrow', '→'))
    })
    visual.append(route)
    return visual
  }

  if (kind === 'history') {
    const sample = state.metrics[0]?.sample ?? 0
    const stats = element('div', 'presentation-stat-grid')
    stats.append(
      visualTile('PARTIDOS VÁLIDOS', number.format(state.matches.length), 'Historial local'),
      visualTile('EVALUACIÓN', number.format(sample), 'Partidos posteriores'),
    )
    const split = element('div', 'presentation-split')
    split.append(element('span', '', 'Entrenamiento · 80%'), element('span', '', 'Prueba · 20%'))
    const bar = element('div', 'presentation-split-bar')
    bar.append(element('span', 'train-part'), element('span', 'test-part'))
    visual.append(stats, split, bar, element('p', 'presentation-visual-note', 'La división conserva el orden cronológico del historial.'))
    return visual
  }

  if (kind === 'features') {
    const grid = element('div', 'presentation-feature-groups')
    const groups = [...new Set(state.featureDetails.map((detail) => detail.group))]
    groups.forEach((group) => {
      const card = element('section', 'presentation-feature-group')
      card.append(element('h4', '', group))
      const list = element('div', 'presentation-feature-chips')
      state.featureDetails.filter((detail) => detail.group === group).forEach((detail) => {
        const index = state.featureDetails.indexOf(detail)
        list.append(element('span', 'presentation-feature-chip', FEATURE_SHORT_LABELS[index] || detail.name))
      })
      card.append(list)
      grid.append(card)
    })
    visual.append(grid)
    return visual
  }

  if (kind === 'example') {
    const result = state.predictions[state.selectedModel] || state.predictions.naiveBayes
    const values = new Map((result?.featureValues ?? []).map((item) => [item.name, item.value]))
    const examples = [
      [0, 'Puntos local', 'puntos / partido', 'Σ puntos ÷ n'],
      [4, 'Goles visitante', 'goles / partido', 'Σ goles a favor ÷ n'],
      [9, 'Victorias visitante', 'proporción 0–1', 'victorias ÷ partidos'],
      [10, 'Balance de puntos directos', 'puntos / duelo', '(puntos local − rival) ÷ n'],
    ]
    const grid = element('div', 'presentation-example-grid')
    examples.forEach(([index, label, unit, formula]) => {
      const card = element('div', 'presentation-example-card')
      card.append(element('span', 'example-label', label), element('strong', 'example-value', formatFeatureValue(values.get(state.featureDetails[index]?.name))), element('span', 'example-unit', unit), element('small', 'example-formula', formula))
      grid.append(card)
    })
    visual.append(element('p', 'presentation-match-caption', ($('#home-team')?.value || 'Local') + ' vs ' + ($('#away-team')?.value || 'Visitante')), grid)
    return visual
  }

  if (kind === 'bayes') {
    const flow = element('div', 'presentation-algorithm-flow')
    const steps = [
      ['A', 'Distribuciones', 'Media y varianza por resultado'],
      ['B', 'Puntajes', 'Densidad gaussiana + probabilidad previa'],
      ['C', 'Probabilidades', 'Softmax: Local · Empate · Visitante'],
    ]
    steps.forEach(([key, title, note]) => {
      const card = element('div', 'presentation-algorithm-step')
      card.append(element('span', 'algorithm-letter', key), element('strong', '', title), element('small', '', note))
      flow.append(card)
    })
    visual.append(flow, element('p', 'presentation-visual-note', 'Supuesto del modelo: las variables se tratan como independientes dentro de cada resultado.'))
    return visual
  }

  if (kind === 'forest') {
    const model = state.predictions.randomForest
    const count = model?.treeCount ?? 17
    const forest = element('div', 'presentation-forest')
    const treeGrid = element('div', 'forest-tree-grid')
    treeGrid.setAttribute('aria-hidden', 'true')
    for (let index = 0; index < count; index += 1) treeGrid.append(element('span', 'forest-tree'))
    forest.append(element('strong', 'forest-count', String(count)), element('span', 'forest-label', 'árboles de decisión'), treeGrid)
    const details = element('div', 'presentation-stat-grid compact-stats')
    details.append(
      visualTile('MUESTRA POR ÁRBOL', number.format(Math.min(1100, state.matches.length)), 'Bootstrap con reemplazo'),
      visualTile('VARIABLES POR CORTE', '4 de 12', 'Selección aleatoria'),
      visualTile('PROFUNDIDAD MÁXIMA', '5 niveles', 'Controla el tamaño'),
    )
    visual.append(forest, details, element('p', 'presentation-visual-note', 'Las importancias resumen reducciones de impureza Gini; no prueban causalidad.'))
    return visual
  }

  if (kind === 'montecarlo') {
    const result = state.predictions.monteCarlo
    const flow = element('div', 'presentation-algorithm-flow')
    const steps = [
      ['A', 'Fuerzas', 'Ataque y defensa ponderados por recencia'],
      ['B', 'Goles esperados', 'λ local y λ visitante (Poisson)'],
      ['C', 'Simulación', '10,000 marcadores → 1X2 y resultado exacto'],
    ]
    steps.forEach(([key, title, note]) => {
      const card = element('div', 'presentation-algorithm-step')
      card.append(element('span', 'algorithm-letter', key), element('strong', '', title), element('small', '', note))
      flow.append(card)
    })
    visual.append(flow)
    if (result?.scorelines?.length) {
      const grid = element('div', 'presentation-outcomes')
      result.scorelines.slice(0, 4).forEach((item) => {
        const row = element('div', 'presentation-outcome')
        const top = element('div', 'outcome-topline')
        top.append(element('span', '', 'Marcador ' + item.home + '–' + item.away), element('strong', '', pct(item.probability)))
        const track = element('div', 'presentation-outcome-track')
        const fill = element('span', 'outcome-fill outcome-fill-0')
        fill.style.width = pct(item.probability)
        track.append(fill)
        row.append(top, track)
        grid.append(row)
      })
      visual.append(element('p', 'presentation-match-caption', ($('#home-team')?.value || 'Local') + ' vs ' + ($('#away-team')?.value || 'Visitante')), grid)
    }
    visual.append(element('p', 'presentation-visual-note', 'El peso por recencia hace que el nivel actual de cada equipo pese más que su historial lejano.'))
    return visual
  }

  if (kind === 'metrics') {
    const grid = element('div', 'presentation-metric-grid')
    state.metrics.forEach((metric) => {
      const card = element('section', 'presentation-metric-card')
      card.append(element('h4', '', metric.name))
      const rows = [
        ['Acierto', pct(metric.accuracy)],
        ['Log loss ↓', Number(metric.logLoss).toFixed(3)],
        ['Brier ↓', Number(metric.brier).toFixed(3)],
      ]
      rows.forEach(([label, value]) => {
        const row = element('div', 'metric-reading')
        row.append(element('span', '', label), element('strong', '', value))
        card.append(row)
      })
      grid.append(card)
    })
    visual.append(grid, element('p', 'presentation-visual-note', 'En Log loss y Brier, un valor menor representa una puntuación mejor.'))
    return visual
  }

  const result = state.predictions[state.selectedModel]
  const probabilities = result?.probabilities ?? [0, 0, 0]
  const outcomes = element('div', 'presentation-outcomes')
  probabilities.forEach((probability, index) => {
    const row = element('div', 'presentation-outcome')
    const top = element('div', 'outcome-topline')
    top.append(element('span', '', RESULT_LABELS[index]), element('strong', '', pct(probability)))
    const track = element('div', 'presentation-outcome-track')
    const fill = element('span', 'outcome-fill outcome-fill-' + index)
    fill.style.width = pct(probability)
    track.append(fill)
    row.append(top, track)
    outcomes.append(row)
  })
  const favorite = probabilities.indexOf(Math.max(...probabilities))
  visual.append(
    element('p', 'presentation-match-caption', ($('#home-team')?.value || 'Local') + ' vs ' + ($('#away-team')?.value || 'Visitante')),
    outcomes,
    visualTile('MOMIO JUSTO TEÓRICO', probabilities[favorite] > 0 ? (1 / probabilities[favorite]).toFixed(2) : '—', '1 ÷ probabilidad mayor'),
  )
  return visual
}

function renderPresentation() {
  const slide = PRESENTATION_SLIDES[state.presentationIndex]
  if (!slide || !$('#presentation-stage')) return
  const stage = $('#presentation-stage')
  const copy = element('article', 'presentation-copy')
  copy.setAttribute('aria-label', `Diapositiva ${state.presentationIndex + 1}: ${slide.title}`)
  copy.append(element('p', 'presentation-slide-kicker', slide.kicker), element('h3', '', slide.title), element('p', 'presentation-slide-body', slide.body))
  const talkingPoints = element('ul', 'presentation-talking-points')
  slide.points.forEach((point, index) => {
    const item = element('li')
    item.append(element('span', 'talking-point-mark', String(index + 1).padStart(2, '0')), element('span', '', point))
    talkingPoints.append(item)
  })
  copy.append(talkingPoints)
  stage.replaceChildren(copy, buildPresentationVisual(slide.visual))

  const dots = $('#presentation-dots')
  if (!dots.children.length) {
    PRESENTATION_SLIDES.forEach((item, index) => {
      const dot = element('button', 'presentation-dot')
      dot.type = 'button'
      dot.setAttribute('aria-label', `Ir a la diapositiva ${index + 1}: ${item.title}`)
      dot.addEventListener('click', () => { state.presentationIndex = index; renderPresentation() })
      dots.append(dot)
    })
  }
  [...dots.children].forEach((dot, index) => {
    dot.classList.toggle('is-active', index === state.presentationIndex)
    if (index === state.presentationIndex) dot.setAttribute('aria-current', 'step')
    else dot.removeAttribute('aria-current')
  })
  $('#presentation-counter').textContent = String(state.presentationIndex + 1).padStart(2, '0') + ' / ' + String(PRESENTATION_SLIDES.length).padStart(2, '0')
  $('#presentation-prev').disabled = state.presentationIndex === 0
  $('#presentation-next').disabled = state.presentationIndex === PRESENTATION_SLIDES.length - 1
  const progress = $('#presentation-progress')
  progress.setAttribute('aria-valuenow', String(state.presentationIndex + 1))
  progress.firstElementChild.style.width = ((state.presentationIndex + 1) / PRESENTATION_SLIDES.length * 100) + '%'
}

function renderVariableTable() {
  const tbody = $('#variable-table')
  const search = $('#variable-search').value.trim().toLocaleLowerCase('es-MX')
  const current = state.predictions[state.selectedModel]
  const values = new Map((current?.featureValues ?? []).map((item) => [item.name, item.value]))
  tbody.replaceChildren()
  const rows = state.featureDetails.filter((detail) => {
    const text = [detail.name, detail.group, detail.description, detail.calculation].join(' ').toLocaleLowerCase('es-MX')
    return !search || text.includes(search)
  })
  rows.forEach((detail) => {
    const row = element('tr')
    const index = state.featureDetails.indexOf(detail) + 1
    const numberCell = element('td', '', String(index).padStart(2, '0'))
    numberCell.dataset.label = '#'
    row.append(numberCell)
    const variable = element('td')
    variable.dataset.label = 'Variable'
    variable.append(element('span', 'variable-name', detail.name), element('span', 'variable-group', detail.group))
    row.append(variable)
    const description = element('td')
    description.dataset.label = 'Qué representa'
    description.append(element('span', 'variable-cell-copy', detail.description))
    row.append(description)
    const calculation = element('td', 'variable-calculation', detail.calculation)
    calculation.dataset.label = 'Cómo se calcula'
    row.append(calculation)
    const unit = element('td')
    unit.dataset.label = 'Unidad'
    unit.append(element('span', 'unit-pill', detail.unit || '—'))
    row.append(unit)
    const value = element('td', 'variable-value')
    value.dataset.label = 'Valor del cruce'
    value.append(element('strong', '', values.has(detail.name) ? formatFeatureValue(values.get(detail.name)) : '—'), element('span', '', 'entrada del modelo'))
    row.append(value)
    tbody.append(row)
  })
  const home = $('#home-team')?.value || 'local'
  const away = $('#away-team')?.value || 'visitante'
  $('#variable-match-label').textContent = `${home} (local) vs ${away} (visitante) · ${MODEL_LABELS[state.selectedModel]}`
  $('#variable-empty').hidden = rows.length !== 0
}

function toggleVariables(force) {
  const panel = $('#variable-details')
  const isOpen = force ?? panel.hidden
  panel.hidden = !isOpen
  $('#dashboard-grid').classList.toggle('has-expanded-variables', isOpen)
  $('#variables-trigger').setAttribute('aria-expanded', String(isOpen))
  $('#variables-action').textContent = isOpen ? 'Ocultar variables' : 'Ver variables'
  if (isOpen) {
    renderVariableTable()
    window.requestAnimationFrame(() => {
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      $('#variable-search').focus({ preventScroll: true })
    })
  }
}

function renderSignals() {
  const result = state.predictions[state.selectedModel]
  const list = $('#importance-list')
  list.replaceChildren()
  $('#selected-model-label').textContent = MODEL_LABELS[state.selectedModel]
  if (!result) {
    $('#signals-context').textContent = 'Analiza un cruce para ver las señales del modelo.'
    $('#model-explanation').replaceChildren()
    return
  }

  // Monte Carlo no pondera las 12 variables: trabaja con la fuerza de ataque y
  // defensa de cada equipo, así que muestra su propia lectura en vez de la barra
  // de importancias.
  if (state.selectedModel === 'monteCarlo') {
    const xg = result.expectedGoals
    $('#signals-context').textContent = xg
      ? 'Monte Carlo no usa las 12 variables: estima goles esperados y simula el marcador. En este cruce, goles esperados ' + Number(xg.home).toFixed(2) + ' (local) vs ' + Number(xg.away).toFixed(2) + ' (visitante).'
      : 'Monte Carlo estima goles esperados por equipo y simula el marcador.'
    const explanation = $('#model-explanation')
    explanation.replaceChildren()
    explanation.append(element('strong', '', 'Monte Carlo · lectura para este cruce'))
    explanation.append(element('p', '', 'Calcula la fuerza ofensiva y defensiva de cada equipo ponderando más los partidos recientes (decaimiento exponencial). Con eso define los goles esperados y simula el partido miles de veces con una distribución de Poisson.'))
    const half = result.halfLifeDays ? Math.round(result.halfLifeDays / 30) : null
    if (half) explanation.append(element('p', '', 'Vida media del peso por recencia: ~' + half + ' meses. Los resultados del último año influyen mucho más que los antiguos.'))
    explanation.append(element('p', '', 'Las probabilidades son estimaciones basadas en frecuencias simuladas, no garantías.'))
    return
  }

  $('#signals-context').textContent = 'Importancia estimada por ' + MODEL_LABELS[state.selectedModel] + ' para el historial del modelo. Sirve para interpretar patrones; no identifica causas.'
  const sorted = [...result.importance].sort((a, b) => b.value - a.value).slice(0, 6)
  const maximum = Math.max(...sorted.map((item) => item.value), 0.0001)
  for (const item of sorted) {
    const row = element('div', 'importance-row')
    const track = element('div', 'importance-track')
    const fill = element('div', 'importance-fill')
    fill.style.width = (item.value / maximum * 100) + '%'
    track.append(fill)
    row.append(element('span', 'importance-name', item.name), track, element('span', 'importance-value', pct(item.value)))
    list.append(row)
  }
  const explanation = $('#model-explanation')
  explanation.replaceChildren()
  if (state.selectedModel === 'naiveBayes') {
    explanation.append(element('strong', '', 'Naive Bayes · lectura para este cruce'))
    explanation.append(element('p', '', 'Combina las probabilidades previas de Local, Empate y Visitante con las distribuciones históricas de las variables. Asume independencia condicional entre ellas.'))
    if (result.explanation?.length) {
      const signals = result.explanation.map((item) => item.name + (item.impact >= 0 ? ' (+)' : ' (−)')).join('; ')
      explanation.append(element('p', '', 'Señales que más distinguen el resultado sugerido: ' + signals + '.'))
    }
  } else {
    explanation.append(element('strong', '', 'Random Forest · lectura para este cruce'))
    explanation.append(element('p', '', 'Promedia ' + result.treeCount + ' árboles entrenados con muestras y subconjuntos de variables distintos. La lista muestra importancia global por reducción de impureza Gini.'))
  }
  explanation.append(element('p', '', 'La importancia muestra asociación dentro del modelo, no causalidad. Las probabilidades son estimaciones, no garantías.'))
}

function toggleSignals(force) {
  const panel = $('#signals-panel')
  const isOpen = force ?? panel.hidden
  panel.hidden = !isOpen
  $('#signals-trigger').setAttribute('aria-expanded', String(isOpen))
  $('#signals-trigger').textContent = isOpen ? 'Ocultar señales' : 'Explorar señales'
  if (isOpen) {
    renderSignals()
    window.requestAnimationFrame(() => panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }
}

function teamRecord(team) {
  const own = state.matches.filter((match) => match.home_team === team || match.away_team === team).slice(-5)
  let wins = 0; let draws = 0; let losses = 0; let points = 0
  for (const match of own) {
    const isHome = match.home_team === team
    const gf = isHome ? match.home_goals : match.away_goals
    const ga = isHome ? match.away_goals : match.home_goals
    if (gf > ga) { wins += 1; points += 3 }
    else if (gf === ga) { draws += 1; points += 1 }
    else losses += 1
  }
  return { own, wins, draws, losses, points }
}

function renderTeamHistory(homeName, awayName) {
  const form = $('#team-form')
  form.replaceChildren()
  for (const team of [homeName, awayName]) {
    const record = teamRecord(team)
    const card = element('section', 'team-form-card')
    const title = element('h4', '', team)
    const summary = element('p')
    summary.append(element('strong', '', record.wins + 'G · ' + record.draws + 'E · ' + record.losses + 'P'))
    summary.append(document.createTextNode(' en hasta cinco partidos'))
    const points = element('p', '', 'Puntos: ' + record.points + ' de ' + record.own.length * 3)
    card.append(title, summary, points)
    form.append(card)
  }

  const direct = state.matches.filter((match) =>
    (match.home_team === homeName && match.away_team === awayName)
    || (match.home_team === awayName && match.away_team === homeName),
  ).slice(-5).reverse()
  const tbody = $('#head-to-head')
  tbody.replaceChildren()
  if (!direct.length) {
    const row = element('tr')
    const cell = element('td', '', 'No hay enfrentamientos directos en el archivo.')
    cell.colSpan = 4
    row.append(cell)
    tbody.append(row)
  }
  for (const match of direct) {
    const row = element('tr')
    for (const value of [formatDate(match.date), match.home_team, match.home_goals + '–' + match.away_goals, match.away_team]) row.append(element('td', '', value))
    tbody.append(row)
  }
}

function updateFixtureCounts(matches) {
  const counts = {
    all: matches.length,
    live: matches.filter((match) => match.is_live).length,
    upcoming: matches.filter((match) => ['SCHEDULED', 'TIMED'].includes(match.status)).length,
    finished: matches.filter((match) => match.status === 'FINISHED').length,
  }
  for (const [key, value] of Object.entries(counts)) {
    const node = $('[data-filter-count="' + key + '"]')
    if (node) node.textContent = String(value)
  }
}

function showCoverage(match) {
  const missing = []
  if (!match.prediction_home_team) missing.push(match.home_team)
  if (!match.prediction_away_team) missing.push(match.away_team)
  const sentence = missing.length
    ? 'No hay tres partidos históricos suficientes para: ' + missing.join(' y ') + '.'
    : 'No se pudo validar la cobertura de ambos clubes.'
  $('#coverage-message').textContent = match.home_team + ' vs ' + match.away_team + '. ' + sentence
  const dialog = $('#coverage-dialog')
  if (!dialog.open) dialog.showModal()
}

function renderFixtures() {
  const feed = state.fixtureFeed
  const list = $('#fixtures-list')
  list.replaceChildren()
  if (!feed) return
  updateFixtureCounts(feed.matches ?? [])

  const messages = {
    not_configured: 'El calendario necesita un token válido; la predicción histórica sigue funcionando.',
    error: feed.message || 'No se pudo consultar la API. El análisis histórico sigue disponible.',
  }
  if (messages[feed.state]) {
    const empty = element('p', 'fixture-empty', messages[feed.state])
    list.append(empty)
    return
  }
  const matches = (feed.matches ?? []).filter((match) => {
    if (state.fixtureFilter === 'live') return match.is_live
    if (state.fixtureFilter === 'upcoming') return ['SCHEDULED', 'TIMED'].includes(match.status)
    if (state.fixtureFilter === 'finished') return match.status === 'FINISHED'
    return true
  })
  if (!matches.length) {
    list.append(element('p', 'fixture-empty', 'No hay partidos en este filtro por ahora.'))
    return
  }
  for (const match of matches) {
    const card = element('article', 'fixture-card')
    const meta = element('div', 'fixture-meta')
    meta.append(element('span', 'fixture-status' + (match.is_live ? ' status-live' : ''), match.status_label))
    meta.append(element('time', 'fixture-date', formatDate(match.utc_date, { dateStyle: 'medium', timeStyle: 'short' })))

    const teams = element('div', 'fixture-teams')
    const hasScore = Number.isInteger(match.home_goals) && Number.isInteger(match.away_goals)
    teams.append(element('span', 'fixture-team-line', match.home_team + (hasScore ? '  ' + match.home_goals : '')))
    teams.append(element('span', 'fixture-team-line', match.away_team + (hasScore ? '  ' + match.away_goals : '')))
    const detail = [match.stage?.replaceAll('_', ' '), match.matchday ? 'Jornada ' + match.matchday : '', match.group].filter(Boolean).join(' · ')
    if (detail) teams.append(element('p', 'fixture-detail', detail))

    const action = element('button', 'fixture-action', match.prediction_available ? 'Analizar cruce' : 'Ver cobertura')
    action.type = 'button'
    if (match.prediction_available) {
      action.addEventListener('click', () => {
        $('#home-team').value = match.prediction_home_team
        $('#away-team').value = match.prediction_away_team
        state.selectedModel = 'naiveBayes'
        $('#model-focus').value = state.selectedModel
        analyzeMatch({ scroll: true })
      })
    } else action.addEventListener('click', () => showCoverage(match))

    card.append(meta, teams, action)
    list.append(card)
  }
}

function setFixtureFilter(filter) {
  state.fixtureFilter = filter
  for (const button of $('#fixture-filters').querySelectorAll('[data-fixture-filter]')) {
    const active = button.dataset.fixtureFilter === filter
    button.classList.toggle('is-active', active)
    button.setAttribute('aria-pressed', String(active))
  }
  renderFixtures()
}

async function loadFixtures() {
  if (state.fixturesLoading) return
  const button = $('#fixtures-refresh')
  state.fixturesLoading = true
  button.disabled = true
  button.querySelector('span').textContent = 'Consultando…'
  try {
    const response = await fetch('/api/fixtures')
    const feed = await response.json()
    if (!response.ok) throw new Error(feed.error || 'No se pudo consultar la API de partidos.')
    state.fixtureFeed = feed
    state.lastFixtureFetch = feed.fetched_at ? formatDate(feed.fetched_at, { dateStyle: 'medium', timeStyle: 'short' }) : null
    const stamp = state.lastFixtureFetch ? ' · Consulta: ' + state.lastFixtureFetch : ''
    $('#fixtures-status').textContent = (feed.message || 'Partidos recibidos.') + stamp + ' · football-data.org'
    setApiStatus(feed)
    renderFixtures()
    if (feed.configured && !state.fixturePolling) {
      window.setInterval(loadFixtures, 65_000)
      state.fixturePolling = true
    }
  } catch (problem) {
    state.fixtureFeed = { state: 'error', matches: [], message: problem.message }
    $('#fixtures-status').textContent = 'No se pudo conectar con football-data.org. El archivo histórico permanece disponible.'
    setApiStatus(state.fixtureFeed)
    renderFixtures()
  } finally {
    state.fixturesLoading = false
    button.disabled = false
    button.querySelector('span').textContent = 'Actualizar partidos'
  }
}

function showSources() {
  const dialog = $('#source-dialog')
  if (!dialog.open) dialog.showModal()
}

function wireInteractions() {
  $$('.main-nav a').forEach((link) => {
    link.addEventListener('click', () => {
      $$('.main-nav a').forEach((item) => {
        const isCurrent = item === link
        item.classList.toggle('is-current', isCurrent)
        if (isCurrent) item.setAttribute('aria-current', 'location')
        else item.removeAttribute('aria-current')
      })
    })
  })
  $('#presentation-prev').addEventListener('click', () => {
    state.presentationIndex = Math.max(0, state.presentationIndex - 1)
    renderPresentation()
  })
  $('#presentation-next').addEventListener('click', () => {
    state.presentationIndex = Math.min(PRESENTATION_SLIDES.length - 1, state.presentationIndex + 1)
    renderPresentation()
  })
  $('#presentacion').addEventListener('keydown', (event) => {
    if (event.target.closest('input, select, textarea')) return
    if (event.key === 'ArrowRight' && state.presentationIndex < PRESENTATION_SLIDES.length - 1) {
      event.preventDefault()
      state.presentationIndex += 1
      renderPresentation()
    } else if (event.key === 'ArrowLeft' && state.presentationIndex > 0) {
      event.preventDefault()
      state.presentationIndex -= 1
      renderPresentation()
    }
  })
  $('#variables-trigger').addEventListener('click', () => toggleVariables())
  $('#variables-close').addEventListener('click', () => toggleVariables(false))
  $('#variable-search').addEventListener('input', renderVariableTable)
  $('#match-form').addEventListener('submit', (event) => { event.preventDefault(); analyzeMatch() })
  $('#swap-teams').addEventListener('click', () => {
    const home = $('#home-team').value
    $('#home-team').value = $('#away-team').value
    $('#away-team').value = home
    analyzeMatch()
  })
  $('#model-focus').addEventListener('change', (event) => selectModel(event.target.value))
  $('#signals-trigger').addEventListener('click', () => toggleSignals())
  $('#fixtures-refresh').addEventListener('click', loadFixtures)
  $('#fixture-filters').addEventListener('click', (event) => {
    const button = event.target.closest('[data-fixture-filter]')
    if (button) setFixtureFilter(button.dataset.fixtureFilter)
  })
  $('#source-trigger').addEventListener('click', showSources)
  $('#footer-sources').addEventListener('click', showSources)
}

async function start() {
  setCurrentDate()
  wireInteractions()
  try {
    const response = await fetch('/api/dashboard')
    if (!response.ok) throw new Error('El servidor Python respondió con HTTP ' + response.status + '.')
    const dashboard = await response.json()
    state.matches = dashboard.matches ?? []
    state.metrics = dashboard.metrics ?? []
    state.featureDetails = dashboard.featureDetails ?? []
    if (!state.matches.length) throw new Error('El archivo no contiene partidos válidos de Champions.')

    renderOverview(state.matches)
    fillTeamSelectors(state.matches)
    renderMetrics(state.metrics, dashboard.validationNote ?? '')
    $('#loading').hidden = true
    $('#app').hidden = false
    await analyzeMatch()
    renderPresentation()
    // Los enlaces con #presentacion se abren antes de que los datos quiten el estado hidden.
    // Recorremos al destino después de mostrar el dashboard para que el enlace profundo funcione.
    const initialHash = decodeURIComponent(window.location.hash.slice(1))
    const initialTarget = initialHash && document.getElementById(initialHash)
    if (initialTarget && !initialTarget.closest('[hidden]')) {
      window.requestAnimationFrame(() => initialTarget.scrollIntoView({ block: 'start', behavior: 'smooth' }))
    }
    await loadFixtures()
  } catch (problem) {
    $('#loading').hidden = true
    $('#error').textContent = problem.message + ' Inicia el proyecto con python pagina/server.py desde la raíz de MomioLab.'
    $('#error').hidden = false
    setApiStatus({ state: 'error', message: problem.message })
  }
}

start()
