/**
 * usage: node node_modules/tsx/dist/cli.mjs scripts/seed-dev-works.ts <data directory>
 * Fills the Work database of a development profile through the real store, so the examples follow its rules.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createWorkStore } from '../src/main/work/workStore'
import type { WorkSession, WorkStage, WorkTask } from '../src/shared/work'

const DEVELOPMENT = 'dev-development'
const QUICK_TASKS = 'dev-quick-tasks'
const RESEARCH = 'dev-research'
const STEP_MS = 10 * 60 * 1000
const STARTED_AGO_MS = 3 * 24 * 60 * 60 * 1000

function seedWorks(databasePath: string): void {
  let time = Date.now() - STARTED_AGO_MS
  // Steps back in time never reach the present, whatever is added here.
  const now = () => new Date(time = Math.min(time + STEP_MS, Date.now()))
  const store = createWorkStore({ databasePath, now })
  let sessions = 0

  /** Runs one agent session and closes it: its tile does not exist in the profile. */
  const withSession = (
    target: { workId: string; workspaceId: string; stage: WorkStage; taskId?: string },
    run: (session: WorkSession) => void,
  ) => {
    const tileId = `dev-work-session-${sessions += 1}`
    run(store.registerSession({ ...target, tileId, provider: 'claude' }))
    store.removeSession(target.workspaceId, tileId)
  }
  const implement = (task: WorkTask, run: (session: WorkSession) => void) => (
    withSession({ workId: task.workId, workspaceId: task.workspaceId, stage: 'implement', taskId: task.id }, run)
  )
  const submit = (session: WorkSession, task: WorkTask, evidence: string, forUser?: { howToTry: string; check: string }) => {
    store.submitTask(session, {
      evidence: [
        ...task.criteria.map((criterion) => ({ criterion, evidence })),
        ...(forUser ? [{ criterion: 'Los textos de error se entienden', evidence: forUser.check, needsUser: true as const }] : []),
      ],
      ...(forUser ? { howToTry: forUser.howToTry } : {}),
      decisions: 'recorded',
    })
  }
  const pass = (task: WorkTask, times: number, note: string) => {
    for (let round = 0; round < times; round += 1) store.recordTaskResult(task.id, { passed: true, note })
  }
  const tasksOf = (workId: string) => store.snapshot().tasks.filter((task) => task.workId === workId)

  try {
    // Finished, with a decision to review, another one changed afterwards, and things left out, one of them dismissed.
    const saving = store.createWork({
      title: 'Guardar los cambios al salir',
      objective: 'Que no se pierda lo que estaba a medio escribir cuando se cierra la app o se cambia de pantalla.',
      criteria: ['Se probó cerrar la app con cambios sin guardar', 'Las pruebas automáticas pasan'],
      workspaceIds: [DEVELOPMENT],
      flow: 'short',
    })
    store.startWork(saving.id)
    const [savingTask] = tasksOf(saving.id)
    implement(savingTask!, (session) => {
      store.addDecision(session, {
        what: 'Al cerrar con cambios sin guardar aparece un diálogo con "Seguir editando" y "Cerrar sin guardar".',
        why: 'Es la última salida posible y ahí un aviso dentro de la pantalla no se llega a ver.',
        ifWrong: 'Bajo: se saca una verificación.',
        areas: ['ux'],
      })
      store.addDecision(session, {
        what: 'Los ajustes generales se guardan solos al cerrar, sin preguntar.',
        why: 'Se guardan solos en cualquier otro momento, así que preguntar solo al cerrar sería raro.',
        ifWrong: 'Bajo: se agrega la misma pregunta que tiene el editor.',
        areas: ['ux', 'data'],
      })
      store.addNotDone(session, {
        what: 'Guardar un borrador cada pocos segundos mientras se escribe.',
        reason: 'El pedido era solo no perder los cambios al salir.',
        resumeWhen: 'Alguien pierde texto por un corte de luz.',
      })
      store.addNotDone(session, {
        what: 'El zoom del canvas se guarda medio segundo después del cambio y puede perderse si se cierra justo ahí.',
        reason: 'No es algo que se escriba y se recupera con un gesto.',
        resumeWhen: 'Se vuelve a tocar el guardado del canvas.',
      })
      submit(session, savingTask!, 'Probado en la app con un perfil temporal: el aviso aparece y el texto sigue ahí.')
    })
    pass(savingTask!, 1, '')
    store.closeWork(saving.id)
    store.dismissPending(store.snapshot().notDone.find((entry) => entry.what.startsWith('El zoom'))!.id)
    // Its code no longer changes on its own, so the change stays pending.
    store.replaceDecision(store.snapshot().decisions.find((entry) => entry.what.startsWith('Los ajustes'))!.id, {
      what: 'Los ajustes generales también preguntan al cerrar si quedó algo sin guardar.',
      why: 'Cerrar sin querer guarda valores a medio escribir.',
    })

    const offline = store.createWork({
      title: 'Modo sin conexión',
      objective: 'Usar la app sin internet y sincronizar después.',
      criteria: ['Se puede trabajar sin red'],
      workspaceIds: [DEVELOPMENT, RESEARCH],
      flow: 'full',
    })
    store.discardWork(offline.id, 'Todo lo que se usa sin conexión ya es local; no justifica el trabajo.')

    // In progress: one task done, one to check, one waiting for an answer and one blocked.
    const customers = store.createWork({
      title: 'Alta de clientes',
      objective: 'Cargar un cliente nuevo desde un formulario, con las mismas validaciones que el sistema actual.',
      criteria: ['Se puede dar de alta un cliente', 'Los errores se muestran todos juntos'],
      workspaceIds: [DEVELOPMENT, QUICK_TASKS],
      flow: 'full',
    })
    store.startWork(customers.id)
    store.recordUserDecision(customers.id, {
      what: 'La búsqueda de clientes es solo por nombre.',
      why: 'Alcanza para la primera versión.',
    })
    withSession({ workId: customers.id, workspaceId: DEVELOPMENT, stage: 'design' }, (session) => {
      store.submitDesign(session, {
        summary: 'Las reglas van en un módulo aparte que usan el servidor y el formulario. El alta devuelve todos los errores en una lista.',
        contract: 'POST /clientes { nombre, cuit, provincia }\n201 { id }\n422 { errores: [{ campo, mensaje }] }',
        tasks: [
          { number: 1, workspaceId: DEVELOPMENT, title: 'Reglas de validación', description: 'Un módulo sin dependencias.', criteria: ['Cada regla tiene su prueba'], dependsOn: [] },
          { number: 2, workspaceId: DEVELOPMENT, title: 'Alta en el servidor', description: 'Usa las reglas y guarda el cliente.', criteria: ['Devuelve todos los errores juntos'], dependsOn: [1] },
          { number: 3, workspaceId: QUICK_TASKS, title: 'Formulario de alta', description: 'Pantalla con los campos del contrato.', criteria: ['Marca cada campo con error'], dependsOn: [1] },
          { number: 4, workspaceId: QUICK_TASKS, title: 'Unir formulario y servidor', description: '', criteria: ['Un alta real funciona de punta a punta'], dependsOn: [2, 3] },
        ],
        missingWorkspaces: [],
      })
    })
    store.approveDesign(customers.id)
    const [rules, server, form] = tasksOf(customers.id)
    implement(rules!, (session) => {
      store.addDecision(session, {
        what: 'Las reglas reciben la lista de clientes como dato en vez de consultarla.',
        why: 'Así el formulario y el servidor usan el mismo módulo y las pruebas no necesitan una base.',
        ifWrong: 'Bajo: se juntan dos funciones.',
      })
      submit(session, rules!, '12 pruebas pasan, 0 fallan.')
    })
    pass(rules!, 2, 'Probado con los casos del sistema actual.')
    implement(server!, (session) => {
      store.addDecision(session, {
        what: 'Un CUIT repetido se guarda con un aviso en lugar de rechazarse, y los dos registros quedan visibles.',
        why: 'El sistema actual los deja pasar y ya hay clientes que comparten uno. Rechazarlos impediría editarlos.',
        ifWrong: 'Medio: el aviso pasa a ser un error y hay que revisar los clientes repetidos.',
        areas: ['rules', 'data'],
      })
      submit(session, server!, 'Se dio de alta un cliente y se probaron tres errores en el mismo pedido.', {
        howToTry: '1. Ejecutar npm run dev y abrir /clientes/nuevo.\n2. Guardar con el CUIT vacío: tienen que aparecer los tres errores juntos.',
        check: 'Leer los tres mensajes como si no conocieras el sistema.',
      })
    })
    implement(form!, (session) => {
      const closing = store.snapshot().decisions.find((entry) => entry.what.startsWith('Los ajustes generales también'))!
      const drafts = store.snapshot().notDone.find((entry) => entry.what.startsWith('Guardar un borrador'))!
      store.addDecision(session, {
        what: 'El formulario de alta se cierra sin preguntar aunque haya datos cargados.',
        why: 'Son pocos campos y se vuelven a cargar en segundos.',
        ifWrong: 'Bajo: se agrega la pregunta al cerrar.',
        link: { entryId: closing.id, relation: 'against' },
      })
      store.addDecision(session, {
        what: 'El alta tampoco guarda borradores mientras se escribe.',
        why: 'El formulario es corto y nadie lo pidió.',
        ifWrong: 'Bajo: se guarda lo escrito cada pocos segundos.',
        link: { entryId: drafts.id, relation: 'follows' },
      })
      store.addQuestion(session, {
        text: '¿El formulario se limpia después de un alta o queda con los datos cargados?',
        context: 'El sistema actual lo limpia. Dejar los datos ayuda a cargar varios clientes parecidos.',
        options: ['Se limpia', 'Queda cargado'],
        recommended: 'Se limpia',
      })
    })

    // Waits for the approval of its design.
    const reports = store.createWork({
      title: 'Exportar reportes',
      objective: 'Bajar cualquier reporte como archivo para abrirlo en una planilla.',
      criteria: ['El archivo abre en una planilla sin pasos extra'],
      workspaceIds: [RESEARCH],
      flow: 'full',
    })
    store.startWork(reports.id)
    withSession({ workId: reports.id, workspaceId: RESEARCH, stage: 'design' }, (session) => {
      store.addDecision(session, {
        what: 'El archivo sale en CSV con punto y coma y con la marca de UTF-8.',
        why: 'Es lo que una planilla en español abre directo, con los acentos bien.',
        ifWrong: 'Bajo: se cambia el separador.',
        areas: ['api'],
      })
      store.submitDesign(session, {
        summary: 'Un botón en cada reporte arma el archivo con las filas que se ven, filtros incluidos.',
        contract: 'exportar(reporte, filtros) -> archivo CSV',
        tasks: [
          { number: 1, workspaceId: RESEARCH, title: 'Armar el archivo', description: '', criteria: ['Respeta los filtros'], dependsOn: [] },
          { number: 2, workspaceId: DEVELOPMENT, title: 'Botón de exportar', description: '', criteria: ['Está en todos los reportes'], dependsOn: [1] },
        ],
        missingWorkspaces: [{ workspaceId: DEVELOPMENT, reason: 'Las pantallas de los reportes están en ese repositorio.' }],
      })
    })

    // Short, stopped by several questions with long answers, and with decisions and things left out.
    const managing = store.createWork({
      title: 'Administrar la app desde una sesión',
      objective: 'Poder crear y cambiar bots y workspaces hablando con un agente, sin pasar por Ajustes.\n\nYa se puede hacer editando los archivos por afuera, pero la idea es que sea parte de la app.',
      criteria: ['Las pruebas automáticas pasan, con nuevas para este cambio', 'Se probó en la app, con los pasos y el resultado'],
      workspaceIds: [DEVELOPMENT],
      flow: 'short',
    })
    store.startWork(managing.id)
    const [managingTask] = tasksOf(managing.id)
    implement(managingTask!, (session) => {
      store.addQuestion(session, {
        text: 'Cuando una sesión cambia un bot o un workspace, ¿quién te pide confirmación?',
        context: 'Hoy pregunta el propio agente según su modo de permisos. En un modo que no pregunta, con la primera opción los cambios se aplican directo y solo se frenan los borrados. Con la segunda aparece un diálogo por cada cambio.',
        options: [
          'Crear y editar: según los permisos del agente. Borrar: siempre confirma la app en un diálogo',
          'La app confirma siempre en un diálogo, también al crear y editar',
          'Siempre según los permisos del agente, sin diálogos',
        ],
        recommended: 'Crear y editar: según los permisos del agente. Borrar: siempre confirma la app en un diálogo',
        areas: ['ux', 'security'],
      })
      store.addQuestion(session, {
        text: '¿Qué puede administrar la sesión en esta primera versión?',
        context: 'Borrar un workspace cierra sus terminales y elimina sus notas guardadas; no toca la carpeta del proyecto.',
        options: ['Ver, crear, editar y borrar', 'Ver, crear y editar, sin borrar'],
        recommended: 'Ver, crear, editar y borrar',
        areas: ['ux'],
      })
      store.addQuestion(session, {
        text: '¿Cómo se le da este acceso a un bot?',
        context: 'Cada bot ya tiene una lista de interruptores con lo que puede usar. El acceso nuevo iría ahí, apagado de fábrica.',
        options: ['Un solo interruptor, más una plantilla lista para usar', 'Un solo interruptor, sin plantilla', 'Un interruptor para bots y otro para workspaces'],
        recommended: 'Un solo interruptor, más una plantilla lista para usar',
        areas: ['ui', 'ux'],
      })
      store.addDecision(session, {
        what: 'La administración se suma a las herramientas que ya reciben las sesiones de bots, en lugar de un comando aparte o de editar los archivos de configuración.',
        why: 'Esas herramientas ya tienen permisos por bot y avisan a las ventanas abiertas.',
        ifWrong: 'Bajo: las operaciones quedan separadas y se podrían ofrecer por otra vía.',
        areas: ['api', 'code'],
      })
      store.addDecision(session, {
        what: 'Una sesión no puede borrar su propio bot ni su propio workspace.',
        why: 'Cortaría la sesión que lo pide.',
        ifWrong: 'Bajo: es una validación.',
      })
      store.addNotDone(session, {
        what: 'Combinar los cambios cuando el usuario tiene el mismo bot a medio editar en Ajustes.',
        reason: 'Se conserva lo que el usuario estaba editando, y al guardar pisa el cambio de la sesión.',
        resumeWhen: 'Pasa en el uso real.',
      })
    })

    store.createWork({
      title: 'Atajos de teclado configurables',
      objective: 'Elegir las teclas de las acciones más usadas.',
      criteria: [],
      workspaceIds: [DEVELOPMENT],
      flow: 'short',
    })
  } finally {
    store.close()
  }
}

const dataDirectory = process.argv[2]
if (!dataDirectory) throw new Error('Missing the data directory.')
const databasePath = join(dataDirectory, 'work.db')
// A database that exists has someone's work in it.
if (existsSync(databasePath)) throw new Error(`Already exists: ${databasePath}`)
seedWorks(databasePath)
