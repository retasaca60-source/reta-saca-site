// Las estadísticas del negocio para el panel del dueño. Funciones puras: reciben
// la configuración, las reservas y un periodo, y regresan números. No guardan
// nada ni consultan nada.
//
// El marco es el del revenue management (Kimes, Cornell, 1998): lo que se
// vende es TIEMPO DE MESA, y una media hora sin vender se pierde para siempre.
// Por eso el indicador central es el ingreso por mesa-hora disponible (el
// RevPASH de los restaurantes): junta en un solo número qué tan llenas están
// las mesas y a cuánto se vende cada hora. Las dos palancas que propone el
// método son el precio según la hora y la duración de la reserva; lo demás de
// este archivo sirve para decidir sobre esas dos.
//
// Decisiones:
// - **Los datos reales empiezan el 26/10/2026.** Lo de antes fueron pruebas
//   (lo decidió el negocio); contarlo inventaría demanda.
// - **El ingreso es lo pagado de las reservas DEL periodo** (por fecha de la
//   reserva, no del pago): así ingreso y horas vendidas hablan del mismo
//   tiempo. Lo devuelto no cuenta. La caja del día, que va por fecha de pago,
//   puede no coincidir con esto, y está bien: miden cosas distintas.
// - **Las horas disponibles salen del horario y las mesas de HOY.** Si Hugo
//   cambió horario o mesas a media temporada, la ocupación de antes es
//   aproximada. Lo dice el panel.
// - **El combo se reparte entre los dos juegos** en proporción a lo que costaría
//   cada media hora por separado: si todo se le cargara al primer juego,
//   Cornhole o Ping Pong parecería dejar más de lo que deja.
// - **Con pocos datos se dice.** Cada cálculo regresa su muestra (n) y el panel
//   marca "no concluyente" por debajo de un mínimo, en vez de sacar
//   conclusiones de dos o tres días.

import { mesasEnServicio, ORDEN_DEPORTES, type Configuracion, type DeporteId } from './configuracion'
import { estaCerrado } from './horario'
import { tablaDe } from './precios'
import { cuentaComoReserva, fin, pagado, type Reserva } from './reserva'
import { diaDeLaSemana, instante, sumarDias } from './tiempo'

/** El primer día con clientes reales (lo decidió el negocio). */
export const INICIO_REAL = '2026-10-26'

/** Debajo de esta muestra, un número se enseña pero no se saca conclusión. */
export const MUESTRA_MINIMA = 20

export interface Periodo {
  /** "AAAA-MM-DD", incluido. */
  desde: string
  /** "AAAA-MM-DD", incluido. */
  hasta: string
}

const enPeriodo = (r: Pick<Reserva, 'fecha'>, p: Periodo) => r.fecha >= p.desde && r.fecha <= p.hasta
/** Se vendió y se usó (o se va a usar): confirmada. Las canceladas y los apartados no. */
const vendida = (r: Reserva) => r.estado === 'confirmada'

export function diasDe(p: Periodo): string[] {
  const dias: string[] = []
  for (let f = p.desde; f <= p.hasta; f = sumarDias(f, 1)) dias.push(f)
  return dias
}

/** El periodo anterior del mismo largo, para comparar. */
export function periodoAnterior(p: Periodo): Periodo {
  const largo = diasDe(p).length
  return { desde: sumarDias(p.desde, -largo), hasta: sumarDias(p.desde, -1) }
}

/** Solo lo real: desde el 26/10/2026. */
export const reservasReales = (reservas: readonly Reserva[]) => reservas.filter((r) => r.fecha >= INICIO_REAL)

// ─── Ingreso, con el combo repartido ─────────────────────────────────────

/** Lo pagado de una reserva, repartido entre los juegos (el combo va en dos). */
export function ingresoPorJuego(config: Configuracion, r: Reserva): Record<DeporteId, number> {
  const ingreso = { pingpong: 0, cornhole: 0 } as Record<DeporteId, number>
  const total = pagado(r)
  if (!r.combo || r.combo.turno === 2) {
    ingreso[r.deporte] += total
    return ingreso
  }
  // Turno 1 del combo: lo que se cobró se reparte como pesarían las dos medias horas por separado.
  const otro: DeporteId = r.deporte === 'pingpong' ? 'cornhole' : 'pingpong'
  const modalidad = r.combo.personas === 2 ? 'pareja' : 'estandar'
  const peso = (d: DeporteId) => tablaDe(config.deportes[d], d === 'cornhole' ? modalidad : 'estandar')[30] ?? 1
  const parte = Math.round((total * peso(r.deporte)) / (peso(r.deporte) + peso(otro)))
  ingreso[r.deporte] += parte
  ingreso[otro] += total - parte
  return ingreso
}

// ─── Capacidad: horas de mesa disponibles ────────────────────────────────

/** Minutos de mesa abiertos ese día en ese juego: horario × mesas en servicio. */
function minutosDisponibles(config: Configuracion, fecha: string, deporte: DeporteId): number {
  if (estaCerrado(config, fecha)) return 0
  const abierto = (config.horario[diaDeLaSemana(fecha)] ?? []).reduce((s, b) => s + (b.hasta - b.desde), 0)
  return abierto * mesasEnServicio(config.deportes[deporte])
}

// ─── Resumen ─────────────────────────────────────────────────────────────

export interface Resumen {
  ingreso: number
  /** Reservas vendidas (un combo cuenta como una). */
  reservas: number
  horasVendidas: number
  horasDisponibles: number
  /** De 0 a 1. */
  ocupacion: number
  /** El indicador central: ingreso entre horas de mesa disponibles. */
  ingresoPorMesaHora: number
  /** Ingreso entre reservas. */
  ticket: number
}

function resumir(config: Configuracion, reservas: readonly Reserva[], p: Periodo, deporte?: DeporteId): Resumen {
  const juegos = deporte ? [deporte] : [...ORDEN_DEPORTES]
  const delPeriodo = reservas.filter((r) => enPeriodo(r, p))
  const ingreso = delPeriodo.reduce((s, r) => s + juegos.reduce((t, d) => t + ingresoPorJuego(config, r)[d], 0), 0)
  const vendidas = delPeriodo.filter((r) => vendida(r) && juegos.includes(r.deporte))
  const horasVendidas = vendidas.reduce((s, r) => s + r.duracion, 0) / 60
  const horasDisponibles = diasDe(p).reduce((s, f) => s + juegos.reduce((t, d) => t + minutosDisponibles(config, f, d), 0), 0) / 60
  const reservasVendidas = vendidas.filter(cuentaComoReserva).length
  return {
    ingreso,
    reservas: reservasVendidas,
    horasVendidas,
    horasDisponibles,
    ocupacion: horasDisponibles ? horasVendidas / horasDisponibles : 0,
    ingresoPorMesaHora: horasDisponibles ? ingreso / horasDisponibles : 0,
    ticket: reservasVendidas ? ingreso / reservasVendidas : 0,
  }
}

export const resumen = (config: Configuracion, reservas: readonly Reserva[], p: Periodo) => resumir(config, reservas, p)
export const resumenPorJuego = (config: Configuracion, reservas: readonly Reserva[], p: Periodo) =>
  Object.fromEntries(ORDEN_DEPORTES.map((d) => [d, resumir(config, reservas, p, d)])) as Record<DeporteId, Resumen>

// ─── Mapa de calor: día de la semana × hora ──────────────────────────────

export interface Celda {
  /** 0 = domingo … 6 = sábado. */
  dia: number
  /** Minuto en que empieza la hora: 17:00 = 1020. */
  hora: number
  ocupacion: number
  /** Cuántos días de ese tipo entraron (la muestra de la celda). */
  dias: number
}

/**
 * Qué tan llena está cada hora de cada día de la semana, en promedio. Es el
 * reporte de capacidad que piden los métodos de yield management: muestra las
 * horas pico (donde se puede cobrar más o hacen falta mesas) y las muertas
 * (candidatas a promoción).
 */
export function mapaDeCalor(config: Configuracion, reservas: readonly Reserva[], p: Periodo, deporte?: DeporteId): Celda[] {
  const juegos = deporte ? [deporte] : [...ORDEN_DEPORTES]
  const celdas = new Map<string, { ocupado: number; disponible: number; dias: Set<string> }>()
  const clave = (dia: number, hora: number) => `${dia}-${hora}`
  const vendidas = reservas.filter((r) => enPeriodo(r, p) && vendida(r) && juegos.includes(r.deporte))
  for (const fecha of diasDe(p)) {
    if (estaCerrado(config, fecha)) continue
    const dia = diaDeLaSemana(fecha)
    for (const b of config.horario[dia] ?? []) {
      for (let hora = Math.floor(b.desde / 60) * 60; hora < b.hasta; hora += 60) {
        const desde = Math.max(hora, b.desde)
        const hasta = Math.min(hora + 60, b.hasta)
        if (hasta <= desde) continue
        const c = celdas.get(clave(dia, hora)) ?? { ocupado: 0, disponible: 0, dias: new Set<string>() }
        c.disponible += juegos.reduce((s, d) => s + (hasta - desde) * mesasEnServicio(config.deportes[d]), 0)
        c.dias.add(fecha)
        for (const r of vendidas) {
          if (r.fecha !== fecha) continue
          c.ocupado += Math.max(0, Math.min(fin(r), hasta) - Math.max(r.inicio, desde))
        }
        celdas.set(clave(dia, hora), c)
      }
    }
  }
  return [...celdas.entries()].map(([k, c]) => {
    const [dia, hora] = k.split('-').map(Number)
    return { dia, hora, ocupacion: c.disponible ? Math.min(1, c.ocupado / c.disponible) : 0, dias: c.dias.size }
  })
}

// ─── Qué compran ─────────────────────────────────────────────────────────

export interface Mezcla {
  /** Reservas por lo que pidieron (un combo cuenta como una). */
  porTipo: { tipo: string; reservas: number; ingreso: number }[]
  /** De las de Ping Pong (sin combo de 4, que ya las trae): cuántas pidieron palas extra. */
  palasExtra: { conPalas: number; de: number }
  /** De las de Cornhole (sin combo): cuántas fueron para 2 personas. */
  pareja: { pareja: number; de: number }
  /** Reservas que pidieron tiempo extra y cuánto dejó. */
  tiempoExtra: { reservas: number; de: number; ingreso: number }
  porOrigen: { enLinea: { reservas: number; ingreso: number }; local: { reservas: number; ingreso: number } }
}

export function mezcla(config: Configuracion, reservas: readonly Reserva[], p: Periodo): Mezcla {
  const vendidas = reservas.filter((r) => enPeriodo(r, p) && vendida(r))
  const principales = vendidas.filter(cuentaComoReserva)
  const tipos = new Map<string, { reservas: number; ingreso: number }>()
  const sumar = (tipo: string, r: Reserva) => {
    const t = tipos.get(tipo) ?? { reservas: 0, ingreso: 0 }
    t.reservas++
    t.ingreso += pagado(r)
    tipos.set(tipo, t)
  }
  const conExtra = (r: Reserva) => r.partes.some((x) => x.concepto === 'extension')
  for (const r of principales) {
    if (r.combo) sumar(r.combo.personas === 2 ? 'Combo 2 personas' : 'Combo 4 personas', r)
    else {
      const nombre = config.deportes[r.deporte].nombre
      // Lo que pidieron, no lo que jugaron: una levantada antes cuenta por lo que había reservado.
      const tiempo = conExtra(r) ? 'con tiempo extra' : `${r.levantada?.duracionAntes ?? r.duracion} min`
      sumar(`${nombre} · ${tiempo}${r.modalidad === 'pareja' ? ' · 2 personas' : ''}`, r)
    }
  }
  const pp = vendidas.filter((r) => r.deporte === 'pingpong' && r.combo?.personas !== 4 && !r.combo)
  const ch = vendidas.filter((r) => r.deporte === 'cornhole' && !r.combo)
  const extension = vendidas.filter(conExtra)
  const origen = (o: Reserva['origen']) => {
    const lista = principales.filter((r) => r.origen === o)
    return { reservas: lista.length, ingreso: lista.reduce((s, r) => s + pagado(r), 0) }
  }
  return {
    porTipo: [...tipos.entries()].map(([tipo, t]) => ({ tipo, ...t })).sort((a, b) => b.ingreso - a.ingreso),
    palasExtra: { conPalas: pp.filter((r) => r.palasExtra).length, de: pp.length },
    pareja: { pareja: ch.filter((r) => r.modalidad === 'pareja').length, de: ch.length },
    tiempoExtra: {
      reservas: extension.length,
      de: vendidas.length,
      ingreso: extension.reduce((s, r) => s + r.partes.filter((x) => x.concepto === 'extension' && x.pago && !x.pago.devuelto).reduce((t, x) => t + x.monto, 0), 0),
    },
    porOrigen: { enLinea: origen('sitio'), local: origen('mostrador') },
  }
}

// ─── Anticipación: con cuánto tiempo reservan en línea ───────────────────

export const TRAMOS_DE_ANTICIPACION = ['Menos de 1 h', '1 a 3 h', '3 a 24 h', '1 a 3 días', 'Más de 3 días'] as const

export interface Anticipacion {
  tramos: { tramo: (typeof TRAMOS_DE_ANTICIPACION)[number]; reservas: number }[]
  /** Horas, la mediana (menos sensible a un caso raro que el promedio). */
  mediana: number | null
  n: number
}

export function anticipacion(reservas: readonly Reserva[], p: Periodo): Anticipacion {
  const horas = reservas
    .filter((r) => enPeriodo(r, p) && vendida(r) && cuentaComoReserva(r) && r.origen === 'sitio')
    .map((r) => (instante(r.fecha, r.inicio) - Date.parse(r.creadaEn)) / 3_600_000)
    .filter((x) => Number.isFinite(x) && x >= 0)
    .sort((a, b) => a - b)
  const tramo = (h: number) => (h < 1 ? 0 : h < 3 ? 1 : h < 24 ? 2 : h < 72 ? 3 : 4)
  const cuenta = TRAMOS_DE_ANTICIPACION.map((t) => ({ tramo: t, reservas: 0 }))
  for (const h of horas) cuenta[tramo(h)].reservas++
  const m = horas.length
  const mediana = m === 0 ? null : m % 2 ? horas[(m - 1) / 2] : (horas[m / 2 - 1] + horas[m / 2]) / 2
  return { tramos: cuenta, mediana, n: m }
}

// ─── Clientes: cuántos regresan ──────────────────────────────────────────

export interface Clientes {
  /** Clientes distintos (por WhatsApp de 10 dígitos). */
  unicos: number
  /** Los que reservaron en dos días distintos o más. */
  regresaron: number
  /** Qué parte del ingreso dejan los que regresaron. */
  ingresoDeLosQueRegresan: number
  /** Qué parte del ingreso deja el 20% de clientes que más gasta (la regla 80/20). */
  ingresoDelVeintePorCiento: number
  /** Reservas sin WhatsApp (las del local, a veces): no entran aquí. */
  sinWhatsapp: number
}

export function clientes(reservas: readonly Reserva[], p: Periodo): Clientes {
  const principales = reservas.filter((r) => enPeriodo(r, p) && vendida(r) && cuentaComoReserva(r))
  const porCliente = new Map<string, { dias: Set<string>; ingreso: number }>()
  let sinWhatsapp = 0
  for (const r of principales) {
    const w = r.organizador.whatsapp.replace(/\D/g, '')
    if (w.length !== 10) {
      sinWhatsapp++
      continue
    }
    const c = porCliente.get(w) ?? { dias: new Set<string>(), ingreso: 0 }
    c.dias.add(r.fecha)
    c.ingreso += pagado(r)
    porCliente.set(w, c)
  }
  const lista = [...porCliente.values()].sort((a, b) => b.ingreso - a.ingreso)
  const total = lista.reduce((s, c) => s + c.ingreso, 0)
  const regresan = lista.filter((c) => c.dias.size >= 2)
  const top = lista.slice(0, Math.max(1, Math.ceil(lista.length * 0.2)))
  return {
    unicos: lista.length,
    regresaron: regresan.length,
    ingresoDeLosQueRegresan: total ? regresan.reduce((s, c) => s + c.ingreso, 0) / total : 0,
    ingresoDelVeintePorCiento: total && lista.length ? top.reduce((s, c) => s + c.ingreso, 0) / total : 0,
    sinWhatsapp,
  }
}

// ─── Pérdidas: lo que pudo venderse y no ─────────────────────────────────

export interface Perdidas {
  /** Intentos de reservar en línea (apartados), pagados o no. */
  intentosEnLinea: number
  /** Apartados que vencieron sin pagar: el abandono en el pago. */
  sinPagar: number
  canceladasCliente: number
  canceladasNegocio: number
  noLlegaron: number
  /** Se levantaron antes de su hora, y cuántas horas quedaron libres por eso. */
  levantadasAntes: number
  horasLiberadas: number
  /** Lo devuelto por cancelaciones. */
  devuelto: number
}

export function perdidas(reservas: readonly Reserva[], p: Periodo): Perdidas {
  const delPeriodo = reservas.filter((r) => enPeriodo(r, p) && cuentaComoReserva(r))
  const motivo = (m: string) => delPeriodo.filter((r) => r.estado === 'cancelada' && r.cancelacion?.motivo === m).length
  const antes = reservas.filter((r) => enPeriodo(r, p) && r.levantada && r.duracion < r.levantada.duracionAntes)
  return {
    intentosEnLinea: delPeriodo.filter((r) => r.origen === 'sitio').length,
    sinPagar: motivo('apartado_vencido'),
    canceladasCliente: motivo('cliente'),
    canceladasNegocio: motivo('negocio'),
    noLlegaron: motivo('no_llego'),
    levantadasAntes: antes.filter(cuentaComoReserva).length,
    horasLiberadas: antes.reduce((s, r) => s + (r.levantada!.duracionAntes - r.duracion), 0) / 60,
    devuelto: delPeriodo.reduce((s, r) => s + (r.devolucion?.estado === 'transferida' ? r.devolucion.monto : 0), 0),
  }
}

// ─── Tendencia semanal y pronóstico ──────────────────────────────────────

export interface Semana {
  /** Lunes de la semana. */
  lunes: string
  ingreso: number
  reservas: number
  ocupacion: number
  /** Si la semana ya terminó (las incompletas no entran al pronóstico). */
  completa: boolean
}

const lunesDe = (fecha: string) => sumarDias(fecha, -((diaDeLaSemana(fecha) + 6) % 7))

export function semanas(config: Configuracion, reservas: readonly Reserva[], hoy: string): Semana[] {
  const lista: Semana[] = []
  for (let lunes = lunesDe(INICIO_REAL); lunes <= hoy; lunes = sumarDias(lunes, 7)) {
    const domingo = sumarDias(lunes, 6)
    const r = resumen(config, reservas, { desde: lunes < INICIO_REAL ? INICIO_REAL : lunes, hasta: domingo < hoy ? domingo : hoy })
    lista.push({ lunes, ingreso: r.ingreso, reservas: r.reservas, ocupacion: r.ocupacion, completa: domingo < hoy && lunes >= INICIO_REAL })
  }
  return lista
}

export interface Pronostico {
  /** Ingreso esperado la próxima semana: el promedio de las últimas completas. */
  esperado: number
  /** Rango probable: el promedio ± una desviación estándar. */
  minimo: number
  maximo: number
  /** Cuántas semanas completas entraron. */
  n: number
  /** Lo ya pagado de reservas de la próxima semana. */
  yaReservado: number
}

/**
 * El pronóstico más simple que se puede defender con pocas semanas: promedio
 * de las últimas (hasta 6) semanas completas y su desviación. Con menos de 3
 * semanas no hay tendencia que ver: se regresa null.
 */
export function pronostico(config: Configuracion, reservas: readonly Reserva[], hoy: string): Pronostico | null {
  const completas = semanas(config, reservas, hoy).filter((s) => s.completa).slice(-6)
  if (completas.length < 3) return null
  const n = completas.length
  const media = completas.reduce((s, x) => s + x.ingreso, 0) / n
  const desviacion = Math.sqrt(completas.reduce((s, x) => s + (x.ingreso - media) ** 2, 0) / (n - 1))
  const lunes = sumarDias(lunesDe(hoy), 7)
  const proxima = { desde: lunes, hasta: sumarDias(lunes, 6) }
  return {
    esperado: media,
    minimo: Math.max(0, media - desviacion),
    maximo: media + desviacion,
    n,
    yaReservado: reservas.filter((r) => enPeriodo(r, proxima)).reduce((s, r) => s + pagado(r), 0),
  }
}

// ─── Recomendaciones ─────────────────────────────────────────────────────

export interface Recomendacion {
  tipo: 'precio' | 'promocion' | 'pago' | 'juego' | 'clientes'
  texto: string
  /** El dato en que se apoya, con su muestra. */
  evidencia: string
}

const pct = (x: number) => `${Math.round(x * 100)}%`
const NOMBRE_DIA = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados']
const hora12 = (m: number) => {
  const h = Math.floor(m / 60) % 12 || 12
  return `${h} ${m >= 720 ? 'PM' : 'AM'}`
}

/**
 * Reglas a la vista, no una caja negra: cada recomendación dice de qué dato
 * sale. Solo se recomienda sobre celdas con al menos 3 días de muestra.
 */
export function recomendaciones(config: Configuracion, reservas: readonly Reserva[], p: Periodo): Recomendacion[] {
  const lista: Recomendacion[] = []
  // Por juego: juntos se esconden uno al otro (Ping Pong lleno y Cornhole vacío dan 50%).
  for (const d of ORDEN_DEPORTES) {
    const nombre = config.deportes[d].nombre
    const celdas = mapaDeCalor(config, reservas, p, d).filter((c) => c.dias >= 3)
    const llenas = celdas.filter((c) => c.ocupacion >= 0.8).sort((a, b) => b.ocupacion - a.ocupacion)
    const muertas = celdas.filter((c) => c.ocupacion <= 0.1).sort((a, b) => a.ocupacion - b.ocupacion)
    for (const c of llenas.slice(0, 2)) {
      lista.push({
        tipo: 'precio',
        texto: `${nombre}: los ${NOMBRE_DIA[c.dia]} a las ${hora12(c.hora)} casi se llena. Se puede cobrar más a esa hora o no ofrecer promociones ahí.`,
        evidencia: `Ocupación ${pct(c.ocupacion)} en ${c.dias} ${NOMBRE_DIA[c.dia]}.`,
      })
    }
    for (const c of muertas.slice(0, 2)) {
      lista.push({
        tipo: 'promocion',
        texto: `${nombre}: los ${NOMBRE_DIA[c.dia]} a las ${hora12(c.hora)} casi no se vende. Es la hora para una promoción o un precio más bajo.`,
        evidencia: `Ocupación ${pct(c.ocupacion)} en ${c.dias} ${NOMBRE_DIA[c.dia]}.`,
      })
    }
  }
  const pe = perdidas(reservas, p)
  if (pe.intentosEnLinea >= MUESTRA_MINIMA && pe.sinPagar / pe.intentosEnLinea >= 0.3) {
    lista.push({
      tipo: 'pago',
      texto: 'Muchos apartan en línea y no terminan de pagar: conviene revisar el paso de pago (Clip) y si el tiempo de apartado alcanza.',
      evidencia: `${pe.sinPagar} de ${pe.intentosEnLinea} intentos en línea (${pct(pe.sinPagar / pe.intentosEnLinea)}) vencieron sin pagar.`,
    })
  }
  const juegos = resumenPorJuego(config, reservas, p)
  const [mejor, peor] = [...ORDEN_DEPORTES].sort((a, b) => juegos[b].ingresoPorMesaHora - juegos[a].ingresoPorMesaHora)
  // Solo si la diferencia se nota (15% o más): con $27 contra $27 no hay nada que decidir.
  if (juegos[mejor].reservas >= MUESTRA_MINIMA && juegos[peor].ingresoPorMesaHora > 0 && juegos[mejor].ingresoPorMesaHora >= juegos[peor].ingresoPorMesaHora * 1.15) {
    lista.push({
      tipo: 'juego',
      texto: `Cada mesa-hora de ${config.deportes[mejor].nombre} deja más que la de ${config.deportes[peor].nombre}: si hay que invertir en mesas o espacio, va primero ahí.`,
      evidencia: `$${Math.round(juegos[mejor].ingresoPorMesaHora)} contra $${Math.round(juegos[peor].ingresoPorMesaHora)} por mesa-hora disponible.`,
    })
  }
  const cl = clientes(reservas, p)
  if (cl.unicos >= MUESTRA_MINIMA && cl.regresaron / cl.unicos < 0.2) {
    lista.push({
      tipo: 'clientes',
      texto: 'Pocos clientes regresan: un incentivo para la segunda visita (cupón al terminar, tarjeta de visitas) atacaría eso.',
      evidencia: `${cl.regresaron} de ${cl.unicos} clientes (${pct(cl.regresaron / cl.unicos)}) han regresado.`,
    })
  }
  return lista
}
