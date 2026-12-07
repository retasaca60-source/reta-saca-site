// Qué página se abre en cada dirección.
//
//   /              reservar (sitio del cliente)
//   /r/<token>     link privado del organizador: su ticket, sus pagos y las reglas
//   /c/<token>     link de cobro de las reservas que se dividieron antes del 21/10/2026
//   /pago/<id>     pago SIMULADO (solo mientras no hay Clip)
//   /privacidad    aviso de privacidad
//   /politicas     políticas del negocio y reglas de cada juego
//   /panel/…       panel del negocio (recepción y dueño)
//   /estadisticas  el estudio del negocio, aparte del panel (solo el dueño)
//
// Las páginas se cargan por separado (lazy): quien reserva desde el teléfono
// no descarga el panel.

import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { Cabecera } from '../vista/Cabecera'
import { LimiteDeErrores } from './LimiteDeErrores'
import { conRecarga } from '../mecanismos/recarga/recarga'
import '../estilos/sitio.css'

// Cada pantalla se recarga sola una vez si su archivo no llega (mecanismos/recarga).
const Reservar = lazy(conRecarga(() => import('../pantallas/reservar/Reservar')))
const MiReserva = lazy(conRecarga(() => import('../pantallas/mi-reserva/MiReserva')))
const Cobro = lazy(conRecarga(() => import('../pantallas/cobro/Cobro')))
const PagoSimulado = lazy(conRecarga(() => import('../pantallas/pago-simulado/PagoSimulado')))
const Privacidad = lazy(conRecarga(() => import('../pantallas/privacidad/Privacidad')))
const Politicas = lazy(conRecarga(() => import('../pantallas/politicas/Politicas')))
const Panel = lazy(conRecarga(() => import('../panel/Panel')))
const PaginaEstadisticas = lazy(conRecarga(() => import('../estadisticas/PaginaEstadisticas')))

export default function App() {
  return (
    <BrowserRouter>
      <LimiteDeErrores>
      <Suspense fallback={null}>
        <Routes>
          <Route element={<SitioCliente />}>
            <Route index element={<Reservar />} />
            <Route path="r/:token" element={<MiReserva />} />
            <Route path="c/:token" element={<Cobro />} />
            <Route path="pago/:id" element={<PagoSimulado />} />
            <Route path="privacidad" element={<Privacidad />} />
            <Route path="politicas" element={<Politicas />} />
            <Route path="*" element={<NoExiste />} />
          </Route>
          <Route path="panel/*" element={<Panel />} />
          <Route path="estadisticas" element={<PaginaEstadisticas />} />
        </Routes>
      </Suspense>
      </LimiteDeErrores>
    </BrowserRouter>
  )
}

/** El marco del sitio del cliente: barra con el logo, aviso de demostración y la página. */
function SitioCliente() {
  // Cada página abre arriba. Sin esto, al deslizar para pagar desde el fondo de
  // la ficha, la página de pago abría con el desplazamiento de la ficha y en el
  // iPhone se veía en blanco, solo con el botón.
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div className="sitio">
      <Cabecera />
      <Suspense fallback={<p className="cargando">Cargando…</p>}>
        <Outlet />
      </Suspense>
    </div>
  )
}

function NoExiste() {
  return (
    <>
      <h1 className="titulo-grande" style={{ marginTop: 24 }}>
        Esta página no existe
      </h1>
      <div className="acciones">
        <a className="boton boton-principal" href="/">
          Ir a reservar
        </a>
      </div>
    </>
  )
}
