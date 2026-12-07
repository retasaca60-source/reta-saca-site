import { describe, expect, it } from 'vitest'
import { CONFIGURACION_INICIAL as C } from './configuracion'
import {
  anticipacion,
  clientes,
  ingresoPorJuego,
  mapaDeCalor,
  perdidas,
  periodoAnterior,
  pronostico,
  recomendaciones,
  reservasReales,
  resumen,
  resumenPorJuego,
} from './estadisticas'
import type { Reserva } from './reserva'
import { instante } from './tiempo'

const h = (x: number, m = 0) => x * 60 + m
// Lunes 2 de noviembre de 2026: abre de 5 a 10 PM.
const LUNES = '2026-11-02'
let n = 0

/** Una reserva pagada, con lo mínimo que miran las estadísticas. */
function reserva(extra: Partial<Reserva> & { pagado?: number } = {}): Reserva {
  n++
  const { pagado = 150, ...resto } = extra
  return {
    id: `r${n}`,
    folio: `RS-${n}`,
    tokenPrivado: `t${n}`,
    tokenCobro: `c${n}`,
    deporte: 'pingpong',
    fecha: LUNES,
    inicio: h(18),
    duracion: 60,
    precio: pagado,
    conPromo: false,
    partesElegidas: 1,
    partes: [{ id: `p${n}`, monto: pagado, delOrganizador: true, concepto: 'reserva', pago: { medio: 'en_linea', nombre: 'X', en: '2026-11-01T20:00:00Z' } }],
    organizador: { nombre: 'Ana', whatsapp: '6620000001' },
    origen: 'sitio',
    estado: 'confirmada',
    apartadaHasta: null,
    mesa: null,
    llegaronEn: null,
    cancelacion: null,
    creadaEn: new Date(instante(LUNES, h(18)) - 5 * 3_600_000).toISOString(),
    ...resto,
  }
}

const DIA = { desde: LUNES, hasta: LUNES }

describe('estadísticas del negocio', () => {
  it('lo de antes del 26/10/2026 eran pruebas y no cuenta', () => {
    expect(reservasReales([reserva({ fecha: '2026-10-20' }), reserva()]).map((r) => r.fecha)).toEqual([LUNES])
  })

  it('ocupación e ingreso por mesa-hora: horas vendidas contra las del horario por las mesas', () => {
    // Lunes: 5 horas abierto × 6 mesas de Ping Pong = 30 mesa-horas; se vendió 1 h a $150.
    const r = resumenPorJuego(C, [reserva()], DIA).pingpong
    expect(r).toMatchObject({ ingreso: 150, reservas: 1, horasVendidas: 1, horasDisponibles: 30, ticket: 150 })
    expect(r.ocupacion).toBeCloseTo(1 / 30)
    expect(r.ingresoPorMesaHora).toBeCloseTo(5)
    // Los dos juegos: 30 + 30 mesa-horas.
    expect(resumen(C, [reserva()], DIA).horasDisponibles).toBe(60)
  })

  it('las canceladas no cuentan como vendidas, y lo devuelto no cuenta como ingreso', () => {
    const cancelada = reserva({ estado: 'cancelada', cancelacion: { motivo: 'negocio', en: '' } })
    cancelada.partes[0].pago!.devuelto = true
    expect(resumen(C, [cancelada], DIA)).toMatchObject({ ingreso: 0, reservas: 0, horasVendidas: 0 })
  })

  it('el combo se reparte entre los dos juegos como pesarían sus medias horas', () => {
    // Combo de 4: Cornhole $160 y Ping Pong $100 por media hora → $280 se reparte 172 / 108.
    const t1 = reserva({ deporte: 'cornhole', duracion: 30, pagado: 280, combo: { con: 'x', turno: 1, personas: 4 } })
    expect(ingresoPorJuego(C, t1)).toEqual({ cornhole: 172, pingpong: 108 })
    // El turno 2 no tiene cobro propio.
    const t2 = reserva({ duracion: 30, pagado: 0, partes: [], combo: { con: t1.id, turno: 1 === 1 ? 2 : 1, personas: 4 } })
    expect(ingresoPorJuego(C, t2)).toEqual({ cornhole: 0, pingpong: 0 })
    // Y cuenta como una reserva, no dos.
    expect(resumen(C, [t1, t2], DIA).reservas).toBe(1)
  })

  it('el mapa de calor cuenta la ocupación de cada hora de cada día de la semana', () => {
    // 6 mesas llenas de 6 a 7 PM el lunes.
    const llenas = Array.from({ length: 6 }, () => reserva())
    const celdas = mapaDeCalor(C, llenas, DIA, 'pingpong')
    expect(celdas.find((c) => c.hora === h(18))).toMatchObject({ dia: 1, ocupacion: 1, dias: 1 })
    expect(celdas.find((c) => c.hora === h(17))?.ocupacion).toBe(0)
    // Media hora en una hora cuenta la mitad.
    const media = mapaDeCalor(C, [reserva({ inicio: h(19, 30), duracion: 30 })], DIA, 'pingpong')
    expect(media.find((c) => c.hora === h(19))?.ocupacion).toBeCloseTo(30 / 360)
  })

  it('anticipación: la mediana de horas entre que reservan y que juegan', () => {
    const a = anticipacion([reserva(), reserva({ creadaEn: new Date(instante(LUNES, h(18)) - 30 * 60_000).toISOString() })], DIA)
    expect(a.n).toBe(2)
    expect(a.mediana).toBeCloseTo(2.75)
    expect(a.tramos.map((t) => t.reservas)).toEqual([1, 0, 1, 0, 0])
  })

  it('clientes: quiénes regresan y cuánto deja el 20% que más gasta', () => {
    const lista = [
      reserva({ organizador: { nombre: 'A', whatsapp: '6620000001' }, pagado: 300 }),
      reserva({ fecha: '2026-11-03', organizador: { nombre: 'A', whatsapp: '6620000001' }, pagado: 300 }),
      reserva({ organizador: { nombre: 'B', whatsapp: '6620000002' }, pagado: 100 }),
      reserva({ organizador: { nombre: 'Local', whatsapp: '' }, origen: 'mostrador' }),
    ]
    const c = clientes(lista, { desde: LUNES, hasta: '2026-11-03' })
    expect(c).toMatchObject({ unicos: 2, regresaron: 1, sinWhatsapp: 1 })
    expect(c.ingresoDeLosQueRegresan).toBeCloseTo(600 / 700)
    expect(c.ingresoDelVeintePorCiento).toBeCloseTo(600 / 700)
  })

  it('pérdidas: apartados sin pagar, cancelaciones y lo que se liberó al levantarse antes', () => {
    const lista = [
      reserva({ estado: 'cancelada', cancelacion: { motivo: 'apartado_vencido', en: '' }, pagado: 0, partes: [] }),
      reserva({ levantada: { en: '', por: 'R', duracionAntes: 60 }, duracion: 30 }),
      reserva({ origen: 'mostrador' }),
    ]
    expect(perdidas(lista, DIA)).toMatchObject({ intentosEnLinea: 2, sinPagar: 1, levantadasAntes: 1, horasLiberadas: 0.5 })
  })

  it('el periodo anterior es del mismo largo y termina un día antes', () => {
    expect(periodoAnterior({ desde: '2026-11-08', hasta: '2026-11-14' })).toEqual({ desde: '2026-11-01', hasta: '2026-11-07' })
  })

  it('el pronóstico necesita al menos 3 semanas completas', () => {
    expect(pronostico(C, [reserva()], '2026-11-10')).toBeNull()
    const semanas = ['2026-10-26', '2026-11-02', '2026-11-09'].map((f, i) => reserva({ fecha: f, pagado: 1000 + i * 100 }))
    const p = pronostico(C, semanas, '2026-11-17')!
    expect(p.n).toBe(3)
    expect(p.esperado).toBeCloseTo(1100)
    expect(p.minimo).toBeCloseTo(1000)
    expect(p.maximo).toBeCloseTo(1200)
  })

  it('recomienda subir precio donde casi se llena y promoción donde no se vende, solo con 3 días de muestra', () => {
    const lunes = ['2026-11-02', '2026-11-09', '2026-11-16']
    const llenas = lunes.flatMap((f) => Array.from({ length: 6 }, () => reserva({ fecha: f, inicio: h(20) })))
    const r = recomendaciones(C, llenas, { desde: lunes[0], hasta: lunes[2] })
    expect(r.some((x) => x.tipo === 'precio' && x.texto.includes('lunes a las 8 PM'))).toBe(true)
    expect(r.some((x) => x.tipo === 'promocion' && x.texto.includes('lunes a las 5 PM'))).toBe(true)
    // Con un solo lunes no hay recomendación.
    expect(recomendaciones(C, llenas.slice(0, 6), DIA)).toEqual([])
  })
})
