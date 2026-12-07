// /estadisticas: el estudio del negocio en su propia página, aparte del panel y
// del sitio de reservas (así lo pidió el negocio el 06/12/2026). Se abre en su
// propia pestaña, sin el menú del panel, y solo entra el dueño: trae el ingreso
// y los clientes del negocio. Los cálculos viven en negocio/estadisticas.ts y
// lo que se enseña, en panel/Estadisticas.tsx; aquí solo va el marco.

import { servicio } from '../datos'
import { usarDatos } from '../mecanismos/datos/usarDatos'
import { BotonTema } from '../panel/BotonTema'
import { Entrar } from '../panel/Entrar'
import { Estadisticas } from '../panel/Estadisticas'
import '../panel/panel.css'

export default function PaginaEstadisticas() {
  const { datos: usuario, cargando } = usarDatos(() => servicio.sesion(), [])
  if (cargando && usuario === undefined) return <div className="panel-entrada">Cargando…</div>
  if (!usuario) return <Entrar para="estadísticas" />
  return (
    <div className="panel panel-solo">
      <header className="panel-barra solo-barra">
        <img className="solo-sello" src="/imagenes/emblema.png" alt="Reta Saca" width="56" height="23" />
        <BotonTema />
        <button type="button" className="panel-boton discreto" onClick={() => servicio.cerrarSesion()}>
          Salir
        </button>
      </header>
      <main className="panel-contenido">
        {usuario.rol === 'dueno' ? <Estadisticas /> : <p className="nota">Las estadísticas son solo para el dueño.</p>}
      </main>
    </div>
  )
}
