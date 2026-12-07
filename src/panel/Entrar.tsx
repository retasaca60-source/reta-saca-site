// El acceso al panel y a las estadísticas: usuario y contraseña (Supabase Auth
// por dentro, ver datos/usuarios.ts). En la demostración, dos botones para
// entrar sin contraseña.

import { useState } from 'react'
import { servicio, servicioSimulado } from '../datos'
import { mensajeDeError } from '../mecanismos/datos/usarDatos'

/** El acceso con usuario y contraseña. `para` es lo que dice bajo el logo ("panel", "estadísticas"). */
export function Entrar({ para = 'panel' }: { para?: string }) {
  const [usuario, setUsuario] = useState('')
  const [contrasena, setContrasena] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const entrar = async (c = usuario, p = contrasena) => {
    setEnviando(true)
    setError(null)
    try {
      await servicio.iniciarSesion(c, p)
    } catch (e) {
      setError(mensajeDeError(e))
      setEnviando(false)
    }
  }

  return (
    <div className="panel-entrada">
      <form
        className="panel-tarjeta panel-entrar"
        onSubmit={(e) => {
          e.preventDefault()
          entrar()
        }}
      >
        <div className="panel-marca">
          {/* El mismo logo que ve el cliente; con el tema claro, la versión de letras negras. */}
          <img className="logo-para-oscuro" src="/imagenes/logo-completo.png" alt="Reta Saca" width="128" height="80" />
          <img className="logo-para-claro" src="/imagenes/logo-completo-claro.png" alt="Reta Saca" width="128" height="80" />
          <small>{para}</small>
        </div>
        <label>
          Usuario
          <input
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={usuario}
            onChange={(e) => setUsuario(e.target.value)}
            required
          />
        </label>
        <label>
          Contraseña
          <input type="password" autoComplete="current-password" value={contrasena} onChange={(e) => setContrasena(e.target.value)} />
        </label>
        {error && <p className="panel-error">{error}</p>}
        <button type="submit" className="panel-boton primario" disabled={enviando}>
          Entrar
        </button>
        {servicioSimulado && (
          <div className="panel-demo-entrar">
            <p>Demostración: la contraseña no se revisa. Entra como:</p>
            <button type="button" className="panel-boton" onClick={() => entrar('recepcion', '')}>
              Recepción
            </button>
            <button type="button" className="panel-boton" onClick={() => entrar('hugo', '')}>
              Hugo (dueño)
            </button>
          </div>
        )}
      </form>
    </div>
  )
}
