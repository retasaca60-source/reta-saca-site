// Lo que hace recepción en el panel (RESERVAS.md §7 y §10). Funciones puras:
// reciben el contexto y regresan la reserva resultante o lanzan ErrorDeDatos.
// Quién está haciendo la acción (`quien`) lo pone la versión de datos a partir
// de la sesión, nunca la pantalla.

import type { Duracion, Modalidad } from '../configuracion'
import { mesasLibres } from '../disponibilidad'
import { ErrorDeDatos } from '../errores'
import { bloqueEn, cabeEnElDia, cabeEnUnBloque, estaCerrado } from '../horario'
import { nuevoFolio, nuevoId, nuevoToken } from '../identificadores'
import { ofreceModalidad, precioDe, precioDePalas, precioDeExtension, precioSiExiste } from '../precios'
import { fin, ocupaMesa, puedeLiberarPorRetraso, total, type MedioDePago, type Reserva } from '../reserva'
import { formatoDinero } from '../formato'
import { esFechaValida, formatoHora, instante, momentoDe } from '../tiempo'
import { abrirDevolucion, copia, type Contexto } from './contexto'
import type { ClienteSinReserva, CotizacionSinReserva, PagoDelDia } from './tipos'

/**
 * Precio de la mesa para un grupo que llega sin reserva: cuenta el turno en
 * que empiezan (llegan a las 5:10 → entran en la promo de las 5:00; pendiente
 * de confirmar con Hugo). Exportado para que la caja muestre el total ANTES de
 * cobrar con la misma regla con que se cobra.
 */
export function precioSinReserva(
  config: Contexto['config'],
  deporte: ClienteSinReserva['deporte'],
  minutoDeLlegada: number,
  duracion: Duracion,
  modalidad: Modalidad = 'estandar',
) {
  const paso = config.reglas.pasoDeInicio
  return precioDe(config, deporte, Math.floor(minutoDeLlegada / paso) * paso, duracion, modalidad)
}

/** Lo que se le cobra a un grupo sin reserva: la mesa en su modalidad y, si las pidió, las palas. */
function cobroSinReserva(ctx: Contexto, c: Pick<ClienteSinReserva, 'deporte' | 'duracion' | 'modalidad' | 'palasExtra'>, minuto: number) {
  const d = ctx.config.deportes[c.deporte]
  const modalidad = c.modalidad ?? 'estandar'
  if (!d.duraciones.includes(c.duracion)) throw new ErrorDeDatos('datos_invalidos', 'Esa duración no existe para ese deporte.')
  if (!ofreceModalidad(d, modalidad)) throw new ErrorDeDatos('datos_invalidos', `${d.nombre} no tiene precio para 2 personas.`)
  if (c.palasExtra && d.precioPalasExtra === null) throw new ErrorDeDatos('datos_invalidos', `${d.nombre} no tiene palas extra.`)
  const { precio, conPromo } = precioSinReserva(ctx.config, c.deporte, minuto, c.duracion, modalidad)
  const palasExtra = precioDePalas(d, c.palasExtra)
  return { precio, conPromo, modalidad, palasExtra, total: precio + palasExtra }
}

/** Lo que cuesta empezar AHORA (hora de quien calcula: el servidor en la versión real). */
export function cotizarSinReserva(
  ctx: Contexto,
  deporte: ClienteSinReserva['deporte'],
  duracion: Duracion,
  modalidad: Modalidad = 'estandar',
  palasExtra = false,
): CotizacionSinReserva {
  const m = momentoDe(ctx.ahora)
  const { precio, conPromo, total, palasExtra: palas } = cobroSinReserva(ctx, { deporte, duracion, modalidad, palasExtra }, m.minutos)
  return { precio, palasExtra: palas, total, conPromo, inicio: m.minutos }
}

/**
 * Un grupo que llega al mostrador sin reserva: empieza AHORA y se COBRA AL
 * REGISTRARLO (como caja: nadie se va sin pagar). El tiempo extra se cobra
 * después, con "Cobrar". `quien` es quien atiende la caja. No mira el horario
 * del local, solo que termine antes de medianoche (ver `cabeEnElDia`).
 */
export function anotarSinReserva(ctx: Contexto, c: ClienteSinReserva, quien: string): Reserva {
  const { config, reservas, ahora } = ctx
  const m = momentoDe(ahora)
  const d = config.deportes[c.deporte]
  if (c.nombre.trim().length < 2) throw new ErrorDeDatos('datos_invalidos', 'Escribe un nombre para identificar al grupo.')
  if (!cabeEnElDia(m.minutos, c.duracion)) {
    throw new ErrorDeDatos('fuera_de_horario', 'No alcanza antes de las 12 de la noche. Elige menos tiempo.')
  }
  if (mesasLibres(config, reservas, c.deporte, m.fecha, m.minutos, c.duracion, ahora) < 1) {
    throw new ErrorDeDatos('sin_lugar', `No hay ${d.nombre} libre durante todo ese tiempo.`)
  }
  const { precio, conPromo, modalidad, palasExtra, total: cobro } = cobroSinReserva(ctx, c, m.minutos)
  if (c.precioEsperado !== undefined && c.precioEsperado !== cobro) {
    throw new ErrorDeDatos(
      'datos_invalidos',
      `El total ahora es ${formatoDinero(cobro)}, no ${formatoDinero(c.precioEsperado)}: cambió la tarifa o la promo. No se registró nada; revisa el total y cobra otra vez.`,
    )
  }
  const nombre = c.nombre.trim()
  const r: Reserva = {
    id: nuevoId(),
    folio: nuevoFolio(),
    tokenPrivado: nuevoToken(),
    tokenCobro: nuevoToken(),
    deporte: c.deporte,
    fecha: m.fecha,
    inicio: m.minutos,
    duracion: c.duracion,
    precio,
    conPromo,
    ...(modalidad === 'pareja' ? { modalidad } : {}),
    ...(palasExtra ? { palasExtra } : {}),
    partesElegidas: 1,
    partes: [
      {
        id: nuevoId(),
        monto: cobro,
        delOrganizador: true,
        concepto: 'reserva',
        pago: { medio: c.medio, nombre, en: new Date(ahora).toISOString(), marcadoPor: quien },
      },
    ],
    organizador: { nombre, whatsapp: (c.whatsapp ?? '').replace(/\D/g, '') },
    origen: 'mostrador',
    estado: 'confirmada',
    apartadaHasta: null,
    mesa: null,
    llegaronEn: new Date(ahora).toISOString(),
    cancelacion: null,
    creadaEn: new Date(ahora).toISOString(),
  }
  return c.mesa ? asignarMesa(ctx, r, c.mesa) : r
}

/**
 * Sienta al grupo en una mesa concreta ("CH 3"): que exista, funcione y no la
 * tenga otro grupo a esa hora. Marca que llegaron. `null` quita la mesa.
 */
export function asignarMesa(ctx: Contexto, r: Reserva, mesa: string | null): Reserva {
  const nueva = copia(r)
  if (mesa === null) {
    nueva.mesa = null
    return nueva
  }
  // La pantalla esconde el botón en una cancelada, pero una petición atrasada
  // (otra laptop, una pestaña vieja) llegaba igual y la sentaba.
  if (r.estado === 'cancelada') throw new ErrorDeDatos('no_permitido', 'La reserva está cancelada: no se le puede asignar mesa.')
  if (r.levantada) throw new ErrorDeDatos('no_permitido', 'Esa mesa ya se levantó: ya no se le asigna mesa.')
  const d = ctx.config.deportes[r.deporte]
  const n = Number(mesa.replace(d.clave, '').trim())
  if (!Number.isInteger(n) || n < 1 || n > d.mesas) throw new ErrorDeDatos('datos_invalidos', `${mesa} no existe.`)
  if (d.fueraDeServicio.includes(n)) throw new ErrorDeDatos('no_permitido', `${mesa} está fuera de servicio.`)
  const etiqueta = `${d.clave} ${n}`
  const otra = quienTieneLaMesa(ctx, r, etiqueta, r.inicio, fin(r))
  if (otra) throw new ErrorDeDatos('no_permitido', `${etiqueta} ya la tiene ${otra.organizador.nombre} a esa hora.`)
  nueva.mesa = etiqueta
  nueva.llegaronEn ??= new Date(ctx.ahora).toISOString()
  return nueva
}

/** Una mesa asignada también está ocupada durante un apartado vigente. */
function quienTieneLaMesa(
  ctx: Contexto,
  r: Reserva,
  mesa: string,
  desde: number,
  hasta: number,
): Reserva | undefined {
  return ctx.reservas.find(
    (x) =>
      x.id !== r.id &&
      ocupaMesa(x, ctx.ahora) &&
      x.mesa === mesa &&
      x.fecha === r.fecha &&
      x.inicio < hasta &&
      fin(x) > desde,
  )
}

/** Pago en el local (efectivo o tarjeta). Queda quién lo marcó. */
export function marcarPago(
  ctx: Contexto,
  r: Reserva,
  parteIds: string[],
  medio: Exclude<MedioDePago, 'en_linea'>,
  nombre: string | undefined,
  quien: string,
): Reserva {
  if (r.estado === 'cancelada') throw new ErrorDeDatos('no_permitido', 'La reserva está cancelada.')
    // Una asignación guardada por una versión anterior podría estar duplicada.
  // Se rechaza antes de registrar el cobro para que recepción cambie la mesa.
  if (r.estado === 'apartada' && r.mesa) {
    const otra = quienTieneLaMesa(ctx, r, r.mesa, r.inicio, fin(r))

    if (otra) {
      throw new ErrorDeDatos(
        'no_permitido',
        `${r.mesa} ya la tiene ${otra.organizador.nombre} a esa hora. Cambia la mesa antes de registrar el pago.`,
      )
    }
  }
  const nueva = copia(r)
  const partes = nueva.partes.filter((p) => parteIds.includes(p.id) && !p.pago)
  if (!partes.length) throw new ErrorDeDatos('datos_invalidos', 'Esas partes ya estaban pagadas.')
  // Todas o ninguna: si alguna se pagó mientras recepción cobraba (un amigo en
  // línea, otra caja), antes se registraban solo las demás sin avisar, y lo
  // cobrado en mano no cuadraba con lo registrado.
  if (partes.length !== parteIds.length) {
    throw new ErrorDeDatos('datos_invalidos', 'Alguna de esas partes se acaba de pagar por otro lado. Revisa lo que falta antes de cobrar.')
  }
  const en = new Date(ctx.ahora).toISOString()
  for (const p of partes) p.pago = { medio, nombre: nombre?.trim() || r.organizador.nombre, en, marcadoPor: quien }
  if (nueva.estado === 'apartada') {
    nueva.estado = 'confirmada'
    nueva.apartadaHasta = null
  }
  return nueva
}

/**
 * Tiempo extra: que haya mesa libre en el inventario Y que la mesa donde ya
 * están sentados no la tenga otro grupo en ese tiempo. Antes solo se revisaba
 * el inventario: con PP 1 asignada a otro grupo de 8 a 9, un grupo de 7 a 8 en
 * PP 1 se extendía igual y quedaban dos grupos en la misma mesa. Se cobra en el
 * local y, como todo lo del local, no mira el horario: solo que termine antes
 * de medianoche (ver `cabeEnElDia`).
 */
export function extender(ctx: Contexto, r: Reserva, minutos: Duracion): Reserva {
  if (r.estado !== 'confirmada') throw new ErrorDeDatos('no_permitido', 'Solo se extienden reservas confirmadas.')
  if (r.levantada) throw new ErrorDeDatos('no_permitido', 'Esa mesa ya se levantó: ya no se extiende.')
  // El primer juego del combo termina justo cuando empieza el otro.
  if (r.combo?.turno === 1) throw new ErrorDeDatos('no_permitido', 'En el combo el tiempo extra se agrega al segundo juego.')
  const duracion = r.duracion + minutos
  if (!cabeEnElDia(r.inicio, duracion)) throw new ErrorDeDatos('fuera_de_horario', 'No alcanza antes de las 12 de la noche.')
  if (mesasLibres(ctx.config, ctx.reservas, r.deporte, r.fecha, r.inicio, duracion, ctx.ahora, r.id) < 1) {
    throw new ErrorDeDatos('sin_lugar', 'No hay mesa libre para ese tiempo extra.')
  }
  const siguiente = r.mesa ? quienTieneLaMesa(ctx, r, r.mesa, fin(r), r.inicio + duracion) : undefined
  if (siguiente) {
    throw new ErrorDeDatos(
      'no_permitido',
      `${r.mesa} la tiene ${siguiente.organizador.nombre} desde las ${formatoHora(siguiente.inicio)}. Para extender, primero cámbialos a otra mesa libre.`,
    )
  }
  const monto = precioDeExtension(ctx.config, r.deporte, minutos, r.modalidad)
  // Un precio en 0 en Ajustes dejaría una "parte" de $0 por cobrar; esto cuida
  // una configuración vieja o mal puesta.
  if (!(monto > 0)) throw new ErrorDeDatos('no_permitido', 'Los precios de ese deporte no permiten cobrar esa extensión. Revisa los precios en Ajustes.')
  const nueva = copia(r)
  nueva.partes.push({ id: nuevoId(), monto, delOrganizador: true, concepto: 'extension', pago: null })
  nueva.duracion = duracion
  return nueva
}

/**
 * Mueve la reserva, misma duración. Si el horario nuevo cuesta más (se pierde
 * la promo), la diferencia queda por cobrar; si cuesta menos, se queda como
 * estaba (pendiente de confirmar con Hugo). Se compara contra lo que YA se
 * debe (total), no contra el precio original: si no, cada cambio volvía a
 * cobrar la misma diferencia.
 */
export function cambiarHorario(ctx: Contexto, r: Reserva, fecha: string, inicio: number): Reserva {
  if (r.estado === 'cancelada') throw new ErrorDeDatos('no_permitido', 'La reserva está cancelada.')
  if (r.levantada) throw new ErrorDeDatos('no_permitido', 'Esa mesa ya se levantó: ya jugaron.')
  if (!esFechaValida(fecha) || !Number.isInteger(inicio)) throw new ErrorDeDatos('datos_invalidos', 'Esa fecha u hora no es válida.')
  // "Mover" al mismo horario no es mover: antes cobraba la diferencia si la
  // tarifa había subido mientras tanto, y borraba la mesa y la llegada.
  if (fecha === r.fecha && inicio === r.inicio) throw new ErrorDeDatos('datos_invalidos', 'La reserva ya está en ese horario.')
  const paso = ctx.config.reglas.pasoDeInicio
  // Se puede mover al turno que está corriendo (llegaron 5:07 a un turno de las
  // 5:00), no a uno que ya terminó de empezar.
  if (instante(fecha, inicio + paso) <= ctx.ahora) throw new ErrorDeDatos('fuera_de_horario', 'Ese horario ya pasó.')
  const bloque = bloqueEn(ctx.config, fecha, inicio)
  if (estaCerrado(ctx.config, fecha) || !bloque || !cabeEnUnBloque(ctx.config, fecha, inicio, r.duracion)) {
    throw new ErrorDeDatos('fuera_de_horario', 'Ese horario está fuera del horario del local.')
  }
  // Los mismos inicios que ve el cliente: de `paso` en `paso` desde que abre.
  // El step del formulario no lo garantiza (se puede escribir 6:07).
  if ((inicio - bloque.desde) % paso !== 0) {
    throw new ErrorDeDatos('fuera_de_horario', `Las reservas empiezan cada ${paso} minutos desde las ${formatoHora(bloque.desde)}.`)
  }
  if (mesasLibres(ctx.config, ctx.reservas, r.deporte, fecha, inicio, r.duracion, ctx.ahora, r.id) < 1) {
    throw new ErrorDeDatos('sin_lugar', 'No hay mesa libre en ese horario.')
  }
  const nueva = copia(r)
  // El combo cuesta lo mismo a cualquier hora: moverlo no cobra diferencia.
  const nuevo = r.combo ? null : precioSiExiste(ctx.config, r.deporte, inicio, r.duracion, r.modalidad)
  if (nuevo) {
    // Las palas extra no cambian con el horario: se suman a lo que vale la mesa nueva.
    const diferencia = nuevo.precio + (r.palasExtra ?? 0) - total(r)
    if (diferencia > 0) nueva.partes.push({ id: nuevoId(), monto: diferencia, delOrganizador: true, concepto: 'cambio', pago: null })
    // La etiqueta "Promo" sigue al horario nuevo: si se sale de la promo, ya no la lleva.
    nueva.conPromo = nuevo.conPromo
  }
  nueva.fecha = fecha
  nueva.inicio = inicio
  nueva.mesa = null
  nueva.llegaronEn = null
  return nueva
}

/**
 * Levantar la mesa: el grupo deja de jugar. Si fue antes de su hora, la
 * reserva se corta AHORA y el resto del tiempo queda libre para el plano, la
 * caja y las reservas en línea; si ya se les había acabado, solo queda
 * anotado (quita el aviso de "Tiempo cumplido" en todos los aparatos). Lo
 * pagado no cambia: no se devuelve nada (lo decidió el negocio el 23/11/2026),
 * y lo que deban sigue por cobrar.
 *
 * Solo una reserva que ya empezó: una que no ha empezado se cancela o se
 * libera por retraso, no se levanta.
 */
export function levantarMesa(ctx: Contexto, r: Reserva, quien: string): Reserva {
  if (r.estado !== 'confirmada') throw new ErrorDeDatos('no_permitido', 'Solo se levanta una reserva confirmada.')
  if (r.levantada) throw new ErrorDeDatos('no_permitido', 'Esa mesa ya se había levantado.')
  const m = momentoDe(ctx.ahora)
  if (instante(r.fecha, r.inicio) > ctx.ahora) throw new ErrorDeDatos('no_permitido', 'Todavía no empieza su tiempo: no hay mesa que levantar.')
  const nueva = copia(r)
  nueva.levantada = { en: new Date(ctx.ahora).toISOString(), por: quien, duracionAntes: r.duracion }
  // Antes de su hora: se corta aquí. (Si la reserva es de un día anterior, ya terminó.)
  if (r.fecha === m.fecha && fin(r) > m.minutos) nueva.duracion = Math.max(0, m.minutos - r.inicio)
  return nueva
}

/** Cancela el negocio. Lo pagado en línea queda por devolver, por transferencia. */
export function cancelarComoNegocio(ctx: Contexto, r: Reserva, quien: string): Reserva {
  if (r.estado === 'cancelada') throw new ErrorDeDatos('no_permitido', 'Ya estaba cancelada.')
  if (r.levantada) throw new ErrorDeDatos('no_permitido', 'Esa mesa ya se levantó: ya jugaron, no se cancela.')
  const nueva = copia(r)
  abrirDevolucion(nueva)
  nueva.estado = 'cancelada'
  nueva.cancelacion = { motivo: 'negocio', en: new Date(ctx.ahora).toISOString(), por: quien }
  return nueva
}

/**
 * El negocio resolvió la devolución de una cancelación: la transfirió desde su
 * banco, o decidió que no hay. Queda quién lo marcó y cuándo.
 */
export function resolverDevolucion(ctx: Contexto, r: Reserva, decision: 'transferida' | 'sin_devolucion', quien: string): Reserva {
  if (r.devolucion?.estado !== 'por_revisar') throw new ErrorDeDatos('no_permitido', 'Esta reserva no tiene una devolución por revisar.')
  const nueva = copia(r)
  // Lo transferido deja de contar como cobrado, en la reserva y en la caja.
  // Solo en una cancelada: en una vigente lo devuelto es un pago que llegó de
  // más (sin parte), y los pagos que sí cuentan se quedan.
  if (decision === 'transferida' && r.estado === 'cancelada') {
    for (const p of nueva.partes) if (p.pago?.medio === 'en_linea') p.pago.devuelto = true
  }
  nueva.devolucion = { ...r.devolucion, estado: decision, por: quien, en: new Date(ctx.ahora).toISOString() }
  return nueva
}

/** Pasada la tolerancia sin llegar: se libera la mesa, sin devolución. */
export function liberarPorRetraso(ctx: Contexto, r: Reserva, quien: string): Reserva {
  if (!puedeLiberarPorRetraso(r, ctx.config, ctx.ahora)) {
    throw new ErrorDeDatos('no_permitido', `Todavía no pasan los ${ctx.config.reglas.minutosDeTolerancia} minutos de tolerancia, o ya llegaron.`)
  }
  const nueva = copia(r)
  nueva.estado = 'cancelada'
  nueva.cancelacion = { motivo: 'no_llego', en: new Date(ctx.ahora).toISOString(), por: quien }
  return nueva
}

/**
 * Lo cobrado entre dos fechas (incluidas), por la fecha de Sonora del PAGO y sin
 * lo devuelto: la misma cuenta que la Caja, sumada. La usa el widget de ventas
 * del mes, para que su número y la Caja siempre coincidan.
 */
export function cobradoEntre(reservas: readonly Reserva[], desde: string, hasta: string): { total: number; pagos: number } {
  let total = 0
  let pagos = 0
  for (const r of reservas) {
    for (const p of r.partes) {
      if (!p.pago || p.pago.devuelto) continue
      const fecha = momentoDe(Date.parse(p.pago.en)).fecha
      if (fecha < desde || fecha > hasta) continue
      total += p.monto
      pagos++
    }
  }
  return { total, pagos }
}

/** Pagos HECHOS ese día (fecha de Sonora del pago), para el cierre de caja. */
export function pagosDelDia(reservas: readonly Reserva[], fecha: string): PagoDelDia[] {
  return reservas
    .flatMap((r) =>
      r.partes
        .filter((p) => p.pago && momentoDe(Date.parse(p.pago.en)).fecha === fecha)
        .map((p) => ({
          reservaId: r.id,
          folio: r.folio,
          deporte: r.deporte,
          parteId: p.id,
          monto: p.monto,
          medio: p.pago!.medio,
          nombre: p.pago!.nombre,
          en: p.pago!.en,
          marcadoPor: p.pago!.marcadoPor,
          devuelto: Boolean(p.pago!.devuelto),
        })),
    )
    .sort((a, b) => a.en.localeCompare(b.en))
}
