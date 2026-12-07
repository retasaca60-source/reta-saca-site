// El panel del negocio (/panel): recepción y el dueño. En la laptop del
// mostrador, barra lateral de íconos y el contenido a todo lo ancho; en el
// teléfono la misma barra pasa abajo y todo lo demás se puede hacer igual
// (ver "Teléfono" en panel.css).
//
// El DISEÑO de estas pantallas se puede cambiar libremente: los estilos viven
// en panel.css y los datos llegan del servicio (contrato.ts). Lo que no se
// cambia sin revisar RESERVAS.md es QUÉ puede hacer cada rol.

import { useEffect } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { servicio, servicioSimulado, type Usuario } from '../datos'
import { usarDatos } from '../mecanismos/datos/usarDatos'
import { identificarUsuario } from '../mecanismos/vigilancia/vigilancia'
import { Caja } from './Caja'
import { Configuracion } from './Configuracion'
import { Hoy } from './Hoy'
import { RelojDePrueba } from './RelojDePrueba'
import { SimularReserva } from './SimularReserva'
import { IconoAjustes, IconoCaja, IconoMesas, IconoSalir, IconoSemana } from './iconos'
import { Entrar } from './Entrar'
import { Semana } from './Semana'
import './panel.css'
import { BotonTema } from './BotonTema'

export default function Panel() {
  const { datos: usuario, cargando } = usarDatos(() => servicio.sesion(), [])
  useEffect(() => abrirComoApp(), [])
  // Un error del panel llega a Sentry con quién estaba (id y rol, sin nombre).
  useEffect(() => identificarUsuario(usuario ? { id: usuario.id, rol: usuario.rol } : null), [usuario])

  if (cargando && usuario === undefined) return <div className="panel-entrada">Cargando…</div>
  if (!usuario) return <Entrar />
  return <Marco usuario={usuario} />
}

/**
 * Al agregar el panel a la pantalla de inicio del iPhone, que abra como app
 * (sin la barra de Safari) y directo en /panel. Solo el panel: el sitio de
 * reservas sigue abriendo en el navegador, porque el pago va a la página de
 * Clip y regresa, y ese ir y venir no se ha probado dentro de una app de
 * inicio. Barra de estado "black": el contenido empieza debajo de ella y no
 * se mete bajo la hora y la batería.
 */
function abrirComoApp() {
  const etiquetas = [
    ['apple-mobile-web-app-capable', 'yes'],
    ['mobile-web-app-capable', 'yes'],
    ['apple-mobile-web-app-status-bar-style', 'black'],
    ['apple-mobile-web-app-title', 'Panel RS'],
  ].map(([name, content]) => {
    const meta = document.createElement('meta')
    meta.name = name
    meta.content = content
    document.head.append(meta)
    return meta
  })
  return () => etiquetas.forEach((meta) => meta.remove())
}

function Marco({ usuario }: { usuario: Usuario }) {
  const esDueno = usuario.rol === 'dueno'
  const demo = servicioSimulado
  const iniciales = usuario.nombre
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
  // Barra lateral de íconos con su nombre debajo: recepción no tiene que
  // adivinar qué hace cada uno, y el contenido gana todo el ancho.
  return (
    <div className="panel">
      <aside className="panel-lateral">
        <div className="panel-sello" aria-label="Reta Saca">
          <img src="/imagenes/emblema.png" alt="" width="56" height="23" />
        </div>
        <nav className="panel-nav" aria-label="Secciones del panel">
          <NavLink to="/panel" end>
            <IconoMesas />
            Hoy
          </NavLink>
          <NavLink to="/panel/semana">
            <IconoSemana />
            Semana
          </NavLink>
          <NavLink to="/panel/caja">
            <IconoCaja />
            Caja
          </NavLink>
          {esDueno && (
            <NavLink to="/panel/configuracion">
              <IconoAjustes />
              Ajustes
            </NavLink>
          )}
        </nav>
        <button type="button" className="panel-salir" onClick={() => servicio.cerrarSesion()}>
          <IconoSalir />
          Salir
        </button>
      </aside>

      <div className="panel-principal">
        <header className="panel-barra">
          <BotonTema />
          {demo && <RelojDePrueba />}
          {demo && <SimularReserva />}
          {demo && (
            <button
              type="button"
              className="panel-boton discreto"
              title="Borra todo lo guardado en este navegador y vuelve a las reservas de ejemplo"
              onClick={() => confirm('¿Borrar todo y volver a los datos de ejemplo?') && demo.restablecer()}
            >
              Restablecer demo
            </button>
          )}
          <div className="panel-persona">
            <span className="panel-avatar" aria-hidden>
              {iniciales}
            </span>
            <span>
              <strong>{usuario.nombre}</strong>
              <small>{esDueno ? 'Dueño' : 'Recepción'}</small>
            </span>
          </div>
        </header>
        {servicioSimulado && (
          <p className="panel-demo">Demostración: los datos viven en este navegador. El panel y el sitio abiertos aquí comparten reservas; otro aparato no las ve.</p>
        )}
        <main className="panel-contenido">
          <Routes>
            <Route index element={<Hoy />} />
            <Route path="semana" element={<Semana />} />
            <Route path="caja" element={<Caja />} />
            <Route path="configuracion" element={esDueno ? <Configuracion /> : <p>Solo el dueño puede cambiar la configuración.</p>} />
          </Routes>
        </main>
      </div>
    </div>
  )
}
