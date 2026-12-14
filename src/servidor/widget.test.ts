// El widget de ventas del mes: solo con su llave, y el mismo total que la Caja.

import { describe, expect, it } from 'vitest'
import { crearServicioReal } from '../datos/real'
import { instante } from '../negocio/tiempo'
import { ventasDelMes, type Entorno } from './api'
import { conexionEnMemoria } from './conexionEnMemoria'

const h = (x: number, m = 0) => x * 60 + m
const LLAVE = 'llave-de-prueba-del-widget'

async function preparar() {
  let reloj = instante('2026-12-02', h(18))
  const { conexion, repo } = conexionEnMemoria(() => reloj)
  const s = crearServicioReal(conexion)
  await s.iniciarSesion('recepcion', '')
  const entorno: Entorno = {
    repo,
    ahora: () => reloj,
    cuentaId: null,
    cuentas: { crear: async () => '', borrar: async () => {} },
    pagosSimulados: true,
    pasarela: null,
    sitio: 'https://retasaca.com',
    cliente: '203.0.113.7',
  }
  const mover = (fecha: string, minutos: number) => void (reloj = instante(fecha, minutos))
  return { s, entorno, mover }
}

describe('widget de ventas del mes', () => {
  it('suma lo cobrado del mes por fecha de pago, como la Caja, y lo de hoy aparte', async () => {
    const { s, entorno, mover } = await preparar()
    await s.anotarSinReserva({ deporte: 'pingpong', duracion: 60, nombre: 'Ana', medio: 'efectivo' })
    mover('2026-12-14', h(18))
    await s.anotarSinReserva({ deporte: 'cornhole', duracion: 60, nombre: 'Beto', medio: 'tarjeta' })
    const r = await ventasDelMes(LLAVE, LLAVE, entorno)
    expect(r).toMatchObject({ mes: 'diciembre', anio: 2026, total: 150 + 280, pagos: 2, hoy: 280 })
    expect((await s.pagosDelDia('2026-12-14')).reduce((t, p) => t + p.monto, 0)).toBe(r.hoy)
  })

  it('lo del mes pasado no cuenta', async () => {
    const { s, entorno, mover } = await preparar()
    mover('2026-11-30', h(18))
    await s.anotarSinReserva({ deporte: 'pingpong', duracion: 60, nombre: 'Ana', medio: 'efectivo' })
    mover('2026-12-01', h(12))
    expect(await ventasDelMes(LLAVE, LLAVE, entorno)).toMatchObject({ total: 0, pagos: 0 })
  })

  it('sin la llave correcta, o sin el secreto puesto, no entrega nada', async () => {
    const { entorno } = await preparar()
    await expect(ventasDelMes('otra', LLAVE, entorno)).rejects.toThrow('Llave inválida')
    await expect(ventasDelMes(null, LLAVE, entorno)).rejects.toThrow('Llave inválida')
    await expect(ventasDelMes(LLAVE, undefined, entorno)).rejects.toThrow('no está activado')
  })
})
