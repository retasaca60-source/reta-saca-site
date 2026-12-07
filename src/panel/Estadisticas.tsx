// Estadísticas (solo el dueño): el estudio del negocio con las reservas reales
// desde el 26/10/2026. Los cálculos viven en negocio/estadisticas.ts; aquí solo
// se enseñan.
//
// El orden sigue al tablero de indicadores clásico: primero los 5 números que
// resumen el negocio (con su cambio contra el periodo anterior), después de
// dónde sale cada uno (juegos, horas, qué compran, clientes, pérdidas), la
// tendencia y, al final, qué hacer. Cada bloque dice con cuántos datos se
// calculó; con pocos, dice "no concluyente" en vez de presumir una conclusión.

import { useState } from 'react'
import { servicio } from '../datos'
import { usarDatos } from '../mecanismos/datos/usarDatos'
import { ORDEN_DEPORTES, type DeporteId } from '../negocio/configuracion'
import {
  anticipacion,
  clientes,
  INICIO_REAL,
  mapaDeCalor,
  mezcla,
  MUESTRA_MINIMA,
  perdidas,
  periodoAnterior,
  pronostico,
  recomendaciones,
  reservasReales,
  resumen,
  resumenPorJuego,
  semanas,
  type Periodo,
  type Resumen,
} from '../negocio/estadisticas'
import { formatoDinero } from '../negocio/formato'
import { ahoraEnSonora, DIAS_CORTOS, etiquetaFecha, formatoHora, sumarDias } from '../negocio/tiempo'

type Rango = '7' | '30' | 'todo'
const RANGOS: { id: Rango; texto: string }[] = [
  { id: '7', texto: 'Últimos 7 días' },
  { id: '30', texto: 'Últimos 30 días' },
  { id: 'todo', texto: 'Desde que abrió' },
]

const pct = (x: number) => `${Math.round(x * 100)}%`
const dinero = (x: number) => formatoDinero(Math.round(x))
/** El orden de la semana del negocio: de lunes a domingo. */
const DIAS = [1, 2, 3, 4, 5, 6, 0]

export function Estadisticas() {
  const hoy = ahoraEnSonora().fecha
  const [rango, setRango] = useState<Rango>('30')
  const [juego, setJuego] = useState<DeporteId | 'todos'>('todos')
  // Hasta 30 días adelante: lo ya reservado a futuro entra al pronóstico.
  const { datos, error } = usarDatos(() => Promise.all([servicio.configuracion(), servicio.reservasEntre(INICIO_REAL, sumarDias(hoy, 30))]), [hoy])

  if (error) return <p className="panel-error">{error}</p>
  if (!datos) return <p className="nota">Cargando…</p>
  const [config, todas] = datos
  const reservas = reservasReales(todas)

  const periodo: Periodo = rango === 'todo' ? { desde: INICIO_REAL, hasta: hoy } : { desde: maximo(INICIO_REAL, sumarDias(hoy, -Number(rango) + 1)), hasta: hoy }
  const anterior = rango === 'todo' ? null : periodoAnterior(periodo)
  // Solo se compara si el periodo anterior cae completo en datos reales: contra días sin negocio, todo "sube".
  const conAnterior = anterior && anterior.desde >= INICIO_REAL ? anterior : null
  const r = resumen(config, reservas, periodo)
  const ra = conAnterior ? resumen(config, reservas, conAnterior) : null
  const juegos = resumenPorJuego(config, reservas, periodo)
  const mz = mezcla(config, reservas, periodo)
  const an = anticipacion(reservas, periodo)
  const cl = clientes(reservas, periodo)
  const pe = perdidas(reservas, periodo)
  const sem = semanas(config, reservas, hoy)
  const pr = pronostico(config, reservas, hoy)
  const recs = recomendaciones(config, reservas, periodo)
  const celdas = mapaDeCalor(config, reservas, periodo, juego === 'todos' ? undefined : juego)
  const horas = [...new Set(celdas.map((c) => c.hora))].sort((a, b) => a - b)

  return (
    <div className="estadisticas">
      <div className="panel-titulo">
        <h1>Estadísticas</h1>
        <div className="segmentado" role="group" aria-label="Periodo">
          {RANGOS.map((x) => (
            <button key={x.id} type="button" className={rango === x.id ? 'activo' : ''} aria-pressed={rango === x.id} onClick={() => setRango(x.id)}>
              {x.texto}
            </button>
          ))}
        </div>
      </div>
      <p className="nota">
        Del {etiquetaFecha(periodo.desde)} al {etiquetaFecha(periodo.hasta)}. Solo reservas reales: desde el {etiquetaFecha(INICIO_REAL)}; lo de antes fueron
        pruebas.{conAnterior ? ` Las flechas comparan contra los ${rango} días anteriores.` : ''}
      </p>

      {/* ── Resumen ── */}
      <section className="panel-seccion">
        <h2>Resumen</h2>
        <div className="est-kpis">
          <Kpi titulo="Ingreso" valor={dinero(r.ingreso)} actual={r.ingreso} antes={ra?.ingreso} ayuda="Lo pagado de las reservas del periodo, sin lo devuelto." />
          <Kpi
            titulo="Ocupación"
            valor={pct(r.ocupacion)}
            actual={r.ocupacion}
            antes={ra?.ocupacion}
            ayuda={`Horas de mesa vendidas (${Math.round(r.horasVendidas)}) entre las que hubo abiertas (${Math.round(r.horasDisponibles)}): horario por mesas en servicio.`}
          />
          <Kpi
            titulo="Ingreso por mesa-hora"
            valor={dinero(r.ingresoPorMesaHora)}
            actual={r.ingresoPorMesaHora}
            antes={ra?.ingresoPorMesaHora}
            ayuda="El indicador central del revenue management: ingreso entre horas de mesa disponibles. Sube si se llena más o si cada hora se vende mejor."
            oscura
          />
          <Kpi titulo="Ticket promedio" valor={dinero(r.ticket)} actual={r.ticket} antes={ra?.ticket} ayuda="Ingreso entre reservas. Un combo cuenta como una." />
          <Kpi titulo="Reservas" valor={String(r.reservas)} actual={r.reservas} antes={ra?.reservas} ayuda="Vendidas (confirmadas). Las canceladas y los apartados sin pagar no cuentan." />
        </div>
      </section>

      {/* ── Por juego ── */}
      <section className="panel-seccion">
        <h2>Por juego</h2>
        <table className="panel-tabla apilable">
          <thead>
            <tr>
              <th>Juego</th>
              <th>Reservas</th>
              <th>Horas vendidas</th>
              <th>Ocupación</th>
              <th>Ingreso</th>
              <th className="derecha">Por mesa-hora</th>
            </tr>
          </thead>
          <tbody>
            {ORDEN_DEPORTES.map((d) => {
              const j: Resumen = juegos[d]
              return (
                <tr key={d}>
                  <td className="titulo-fila">{config.deportes[d].nombre}</td>
                  <td data-titulo="Reservas">{j.reservas}</td>
                  <td data-titulo="Horas vendidas">{j.horasVendidas.toFixed(1)}</td>
                  <td data-titulo="Ocupación">{pct(j.ocupacion)}</td>
                  <td data-titulo="Ingreso">{dinero(j.ingreso)}</td>
                  <td data-titulo="Por mesa-hora" className="derecha">
                    {dinero(j.ingresoPorMesaHora)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="nota">El combo se reparte entre los dos juegos según lo que costaría cada media hora por separado.</p>
      </section>

      {/* ── Mapa de calor ── */}
      <section className="panel-seccion">
        <h2>
          Ocupación por día y hora <small>· qué tan llena está cada hora, en promedio</small>
        </h2>
        <div className="segmentado" role="group" aria-label="Juego del mapa">
          {(['todos', ...ORDEN_DEPORTES] as const).map((d) => (
            <button key={d} type="button" className={juego === d ? 'activo' : ''} aria-pressed={juego === d} onClick={() => setJuego(d)}>
              {d === 'todos' ? 'Los dos' : config.deportes[d].nombre}
            </button>
          ))}
        </div>
        <div className="calor-marco">
          <table className="calor">
            <thead>
              <tr>
                <th />
                {horas.map((m) => (
                  <th key={m}>{formatoHora(m).replace(':00', '')}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DIAS.map((dia) => (
                <tr key={dia}>
                  <th>{DIAS_CORTOS[dia]}</th>
                  {horas.map((m) => {
                    const c = celdas.find((x) => x.dia === dia && x.hora === m)
                    if (!c) return <td key={m} className="calor-cerrado" aria-label="Cerrado" />
                    return (
                      <td key={m} style={{ '--nivel': c.ocupacion } as React.CSSProperties} title={`${pct(c.ocupacion)} · ${c.dias} días`}>
                        {pct(c.ocupacion)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="nota">Más oscuro, más lleno. Una celda con pocos días de muestra todavía puede cambiar mucho; pasa el dedo o el cursor para ver cuántos.</p>
      </section>

      {/* ── Qué compran ── */}
      <section className="panel-seccion">
        <h2>Qué compran</h2>
        <div className="panel-tarjeta">
          <Barras filas={mz.porTipo.map((t) => ({ etiqueta: t.tipo, valor: t.ingreso, texto: `${t.reservas} · ${dinero(t.ingreso)}` }))} />
        </div>
        <dl className="datos est-datos">
          <Dato titulo="Pidieron palas extra (Ping Pong)" valor={fraccion(mz.palasExtra.conPalas, mz.palasExtra.de)} />
          <Dato titulo="Cornhole para 2 personas" valor={fraccion(mz.pareja.pareja, mz.pareja.de)} />
          <Dato titulo="Pidieron tiempo extra" valor={`${fraccion(mz.tiempoExtra.reservas, mz.tiempoExtra.de)} · ${dinero(mz.tiempoExtra.ingreso)}`} />
          <Dato titulo="Reservaron en línea" valor={`${mz.porOrigen.enLinea.reservas} · ${dinero(mz.porOrigen.enLinea.ingreso)}`} />
          <Dato titulo="Llegaron sin reserva" valor={`${mz.porOrigen.local.reservas} · ${dinero(mz.porOrigen.local.ingreso)}`} />
        </dl>
      </section>

      {/* ── Anticipación ── */}
      <section className="panel-seccion">
        <h2>
          Con cuánto tiempo reservan en línea <Muestra n={an.n} />
        </h2>
        <div className="panel-tarjeta">
          <Barras filas={an.tramos.map((t) => ({ etiqueta: t.tramo, valor: t.reservas, texto: String(t.reservas) }))} />
        </div>
        {an.mediana !== null && (
          <p className="nota">
            La mitad reserva con menos de {an.mediana < 24 ? `${an.mediana.toFixed(1)} horas` : `${(an.mediana / 24).toFixed(1)} días`} de anticipación: es cuánto antes sirve
            anunciar una promoción.
          </p>
        )}
      </section>

      {/* ── Clientes ── */}
      <section className="panel-seccion">
        <h2>
          Clientes <Muestra n={cl.unicos} />
        </h2>
        <dl className="datos est-datos">
          <Dato titulo="Clientes distintos (por WhatsApp)" valor={String(cl.unicos)} />
          <Dato titulo="Regresaron otro día" valor={fraccion(cl.regresaron, cl.unicos)} />
          <Dato titulo="Ingreso que dejan los que regresan" valor={pct(cl.ingresoDeLosQueRegresan)} />
          <Dato titulo="Ingreso del 20% que más gasta" valor={pct(cl.ingresoDelVeintePorCiento)} />
          <Dato titulo="Reservas sin WhatsApp (no entran)" valor={String(cl.sinWhatsapp)} />
        </dl>
      </section>

      {/* ── Pérdidas ── */}
      <section className="panel-seccion">
        <h2>Lo que se pudo vender y no</h2>
        <dl className="datos est-datos">
          <Dato titulo="Apartaron en línea y no pagaron" valor={fraccion(pe.sinPagar, pe.intentosEnLinea)} />
          <Dato titulo="Canceló el cliente" valor={String(pe.canceladasCliente)} />
          <Dato titulo="Canceló el negocio" valor={String(pe.canceladasNegocio)} />
          <Dato titulo="No llegaron" valor={String(pe.noLlegaron)} />
          <Dato titulo="Se levantaron antes" valor={`${pe.levantadasAntes} · ${pe.horasLiberadas.toFixed(1)} h liberadas`} />
          <Dato titulo="Devuelto por cancelaciones" valor={dinero(pe.devuelto)} />
        </dl>
      </section>

      {/* ── Tendencia ── */}
      <section className="panel-seccion">
        <h2>Ingreso por semana · desde que abrió</h2>
        <div className="panel-tarjeta">
          <Barras
            filas={sem.map((s) => ({
              etiqueta: `Sem. del ${etiquetaFecha(s.lunes)}${s.completa ? '' : ' (en curso)'}`,
              valor: s.ingreso,
              texto: `${dinero(s.ingreso)} · ${s.reservas} res. · ${pct(s.ocupacion)}`,
            }))}
          />
        </div>
        {pr ? (
          <p className="nota">
            Próxima semana: lo probable es entre <b>{dinero(pr.minimo)}</b> y <b>{dinero(pr.maximo)}</b> (promedio {dinero(pr.esperado)} de las últimas {pr.n} semanas completas, ± una
            desviación estándar). Ya hay {dinero(pr.yaReservado)} pagados de esa semana.
          </p>
        ) : (
          <p className="nota">El pronóstico necesita al menos 3 semanas completas: todavía no concluyente.</p>
        )}
      </section>

      {/* ── Qué hacer ── */}
      <section className="panel-seccion">
        <h2>Qué hacer</h2>
        {recs.length === 0 ? (
          <p className="nota">Todavía no hay suficiente muestra para recomendar algo con seguridad (se pide al menos 3 días iguales por hora, o {MUESTRA_MINIMA} casos).</p>
        ) : (
          <ul className="est-recs">
            {recs.map((x) => (
              <li key={x.texto} className={`panel-tarjeta est-rec ${x.tipo}`}>
                <strong>{x.texto}</strong>
                <small>{x.evidencia}</small>
              </li>
            ))}
          </ul>
        )}
        <p className="nota">
          Las horas disponibles se calculan con el horario y las mesas de hoy: si cambiaron durante el periodo, la ocupación de antes es aproximada.
        </p>
      </section>
    </div>
  )
}

const maximo = (a: string, b: string) => (a > b ? a : b)
const fraccion = (parte: number, de: number) => (de ? `${parte} de ${de} (${pct(parte / de)})` : '—')

/** Un número del resumen, con su cambio contra el periodo anterior y cómo se calcula. */
function Kpi({ titulo, valor, actual, antes, ayuda, oscura }: { titulo: string; valor: string; actual: number; antes?: number; ayuda: string; oscura?: boolean }) {
  const cambio = antes ? (actual - antes) / antes : null
  return (
    <div className={'panel-tarjeta est-kpi' + (oscura ? ' oscura' : '')}>
      <small>{titulo}</small>
      <strong>{valor}</strong>
      {cambio !== null && Number.isFinite(cambio) && (
        <span className={'est-cambio ' + (cambio >= 0 ? 'sube' : 'baja')}>
          {cambio >= 0 ? '▲' : '▼'} {pct(Math.abs(cambio))}
        </span>
      )}
      <details>
        <summary>Cómo se calcula</summary>
        <p>{ayuda}</p>
      </details>
    </div>
  )
}

function Dato({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <div>
      <dt>{titulo}</dt>
      <dd>{valor}</dd>
    </div>
  )
}

/** "n = 12 · no concluyente" junto al título, cuando la muestra es chica. */
function Muestra({ n }: { n: number }) {
  return (
    <small>
      · n = {n}
      {n < MUESTRA_MINIMA && ' · no concluyente todavía'}
    </small>
  )
}

/** Barras horizontales: sin librería de gráficas, para no cargar el panel. */
function Barras({ filas }: { filas: { etiqueta: string; valor: number; texto: string }[] }) {
  const mayor = Math.max(1, ...filas.map((f) => f.valor))
  if (!filas.length) return <p className="nota">Sin datos en este periodo.</p>
  return (
    <ul className="est-barras">
      {filas.map((f) => (
        <li key={f.etiqueta}>
          <span className="est-barra-etiqueta">{f.etiqueta}</span>
          <span className="est-barra" aria-hidden>
            <span style={{ width: `${(f.valor / mayor) * 100}%` }} />
          </span>
          <span className="est-barra-texto numeros">{f.texto}</span>
        </li>
      ))}
    </ul>
  )
}
