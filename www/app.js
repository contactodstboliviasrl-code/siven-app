import { crearModuloProductos } from "./productos-movil.js?v=20261219-productos-01"
import { crearModuloReportes } from "./reportes-movil.js?v=20261218-reportes-01"
import { crearModuloCajas } from "./cajas-movil.js?v=20261218-cajas-01"
const el = id => document.getElementById(id)
const formato = new Intl.NumberFormat('es-BO', { maximumFractionDigits: 3 })
const dinero = new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' })
const ejemplo = [
  { id:'1', nombre:'Arroz grano largo', codigo:'1001', precio:12, stockMinimo:5, saldo:24 },
  { id:'2', nombre:'Aceite vegetal', codigo:'1002', precio:16, stockMinimo:6, saldo:3 },
  { id:'3', nombre:'Azúcar blanca', codigo:'1003', precio:8, stockMinimo:4, saldo:0 },
]
let modo = '', csrf = '', sucursales = [], productos = [], limite = 40, consulta = 0
let carga = false, disponibles = false
function aviso(texto = '', tipo = 'error') { el('aviso').textContent = texto; el('aviso').dataset.tipo = tipo }
async function api(ruta, { datos, sucursal, metodo } = {}) {
  const headers = { 'X-Siven-Cliente':'1' }
  if (datos !== undefined) headers['Content-Type'] = 'application/json'
  if (csrf) headers['X-Siven-CSRF'] = csrf
  if (sucursal) {
    headers['X-Siven-Empresa'] = sucursal.empresaId
    headers['X-Siven-Sucursal'] = sucursal.id
  }
  const r = await fetch('/api/' + ruta, { method:metodo ?? (datos === undefined ? 'GET' : 'POST'), body:JSON.stringify(datos), headers, credentials:'same-origin', cache:'no-store', signal:AbortSignal.timeout(15000) })
  if (!r.headers.get('content-type')?.includes('application/json')) throw Error('La API de SIVEN no está disponible en este sitio.')
  const d = await r.json()
  if (!r.ok) {
    const error = Error(d.error || 'No se pudo completar la consulta.')
    error.status = r.status
    throw error
  }
  return d
}
let carritoVentas = []
// CONTROL DEL REGISTRO DE VENTAS

let ventaEnProceso = false

let operacionVentaPendiente = null
let errorRecuperacionVenta = false
let cuentaVentas = null
let cajasVentas = []
let sucursalAnteriorVentas = ''
let consultaCajasVentas = 0
let productosVentas = []
let consultaVentas = 0

let flujoCamara = null
let escaneoActivo = false
let destinoEscaneo = 'inventario'
const moduloCajas = crearModuloCajas({
  el, api: (...args) => api(...args),
  contexto: () => ({ modo, cuenta: cuentaVentas, sucursales }),
  sucursalInicial: () => el('sucursal').value,
  detenerEscaneo,
  sesionTerminada: () => {
    csrf = ''
    cuentaVentas = null
    vista('')
    aviso('Tu sesión terminó. Ingresa nuevamente.')
  },
  avisoGeneral: aviso
})
const moduloReportes = crearModuloReportes({
  el, api: (...args) => api(...args),
  contexto: () => ({ modo, cuenta: cuentaVentas, sucursales }),
  sucursalInicial: () => el('sucursal').value,
  detenerEscaneo,
  sesionTerminada: () => {
    csrf = ''
    cuentaVentas = null
    vista('')
    aviso('Tu sesión terminó. Ingresa nuevamente.')
  },
  avisoGeneral: aviso
})
const moduloProductos = crearModuloProductos({
  el, api: (...args) => api(...args),
  contexto: () => ({ modo, cuenta: cuentaVentas, sucursales }),
  sucursalInicial: () => el('sucursal').value,
  detenerEscaneo,
  sesionTerminada: () => {
    csrf = ''
    cuentaVentas = null
    vista('')
    aviso('Tu sesión terminó. Ingresa nuevamente.')
  },
  avisoGeneral: aviso
})
function vista(nueva) {
  moduloProductos.reiniciar()
  moduloReportes.reiniciar()
  moduloCajas.reiniciar()
  // El registro persistido se recupera al entrar a Ventas.
  operacionVentaPendiente = null
  errorRecuperacionVenta = false
  ventaEnProceso = false
  restaurarControlesVentas()
  consulta++
      consultaVentas++

    detenerEscaneo()

    carritoVentas = []
    productosVentas = []

    el('buscarVentas').value = ''
    el('resultadosVentas').replaceChildren()
    el('sucursalVentas').replaceChildren()

    mostrarCarritoVentas()
  modo = nueva
  moduloReportes.actualizarAcceso()
  moduloProductos.actualizarAcceso()
  el('ventas').hidden = true
  limpiarCajasVentas()
  el('inicio').hidden = Boolean(modo)
  el('menuPrincipal').hidden = !modo
  el('suscripcionMovil').hidden=true
  el('inventario').hidden = true
  el('salir').hidden = !modo
  el('salir').textContent = modo === 'demo' ? 'Salir de la demo' : 'Cerrar sesión'
  el('modo').textContent = modo === 'demo' ? 'DEMOSTRACIÓN · DATOS DE EJEMPLO' : 'INVENTARIO DE SIVEN'
  el('buscar').value = ''
  el('bajo').checked = false
  productos = []
  disponibles = false
  carga = false
  aviso()
  mostrar()
}
function opciones(sucursales) {
  el('sucursal').replaceChildren(...sucursales.map(s => new Option(s.etiqueta,s.id)))
  el('sucursal').disabled = sucursales.length < 2
  el('actualizar').disabled = !sucursales.length
}
function mostrar() {
  const q = el('buscar').value.trim().toLocaleLowerCase()
  const coincide = productos.filter(p => (p.nombre.toLocaleLowerCase().includes(q) || String(p.codigo ?? '').toLocaleLowerCase().includes(q)) && (!el('bajo').checked || p.saldo <= 0 || p.saldo < p.stockMinimo))
  el('resumen').textContent = carga ? 'Consultando inventario…' : !disponibles ? '' : coincide.length ? `${coincide.length} productos encontrados` : 'No se encontraron productos.'
  el('lista').replaceChildren(...coincide.slice(0,limite).map(p => {
    const fila = document.createElement('li')
    const detalle = document.createElement('div')
    const nombre = document.createElement('strong')
    const codigo = document.createElement('small')
    nombre.textContent = p.nombre
    codigo.textContent = [p.codigo, dinero.format(p.precio)].filter(Boolean).join(' · ')
    detalle.append(nombre,codigo)
    const saldo = document.createElement('div')
    saldo.className = 'saldo' + (p.saldo <= 0 || p.saldo < p.stockMinimo ? ' bajo' : '')
    const cantidad = document.createElement('strong')
    cantidad.textContent = formato.format(p.saldo)
    const estado = document.createElement('small')
    estado.textContent = p.saldo <= 0 ? 'Agotado' : p.saldo < p.stockMinimo ? 'Stock bajo' : (p.unidad || 'Disponible')
    saldo.append(cantidad,estado)
    fila.append(detalle,saldo)
    return fila
  }))
  el('mas').hidden = coincide.length <= limite
}
async function actualizar() {
  if (modo === 'demo') { productos = ejemplo; disponibles = true; mostrar(); return }
  const sucursal = sucursales.find(s => s.id === el('sucursal').value)
  if (!sucursal) return
  const vigente = ++consulta
  productos = []
  limite = 40
  carga = true
  disponibles = false
  el('actualizar').disabled = true
  aviso()
  mostrar()
  try {
    const [catalogo, inventario] = await Promise.all([api('productos',{sucursal}), api('inventario',{sucursal})])
    if (vigente !== consulta) return
    const saldos = new Map()
    for (const m of inventario.movimientos) saldos.set(m.productoId, (saldos.get(m.productoId) || 0) + Math.round(m.cantidad * 1000))
    productos = catalogo.productos.filter(p => p.activo).map(p => ({ ...p, saldo:(saldos.get(p.id) || 0)/1000 }))
    disponibles = true
  } catch (e) {
    if (vigente !== consulta) return
    if (e.status === 401) { csrf = ''; vista(''); aviso('Tu sesión terminó. Ingresa nuevamente.'); return }
    aviso(e.message)
  } finally {
    if (vigente === consulta) { carga = false; el('actualizar').disabled = false; mostrar() }
  }
}
let sucursalLicencia=null, reportePendiente=null, ultimoEstadoLicencia='', consultandoLicencia=false
function fechaBo(d){return d?d.split('-').reverse().join('/'):'—'}
async function consultarReportesMovil(){
  const d=await api('suscripcion/reportes',{sucursal:sucursalLicencia})
  const reciente=d.reportes[0],pendiente=d.reportes.find(r=>r.estado==='PENDIENTE')
  el('susReporteEstado').textContent=pendiente?'Tu reporte está pendiente de verificación.':reciente?('Último reporte: '+reciente.estado+(reciente.motivo?' · '+reciente.motivo:'')):''
  el('susAbrirReporte').hidden=!!pendiente
  if(pendiente)el('susForm').hidden=true
}
function mostrarSuscripcion(empresa,sucursal) {
  const l=empresa.licencia, panel=el('suscripcionMovil')
  const permitido=['PILOTO','GRACIA','ACTIVA'].includes(l.estado)
  panel.hidden=false;panel.dataset.bloqueada=permitido?'0':'1';ultimoEstadoLicencia=l.estado+'|'+l.venceEl+'|'+l.hoy
  el('susEmpresa').textContent=empresa.nombre
  el('susEstado').textContent={PILOTO:'Estás utilizando tu prueba piloto de 60 días.',GRACIA:'Tu periodo gratuito terminó. Realiza y reporta tu pago de Bs 50 para continuar.',ACTIVA:'Tu suscripción está activa.',PENDIENTE:'Tu suscripción está pendiente de pago.',VENCIDA:'Tu acceso operativo está bloqueado por vencimiento.',SUSPENDIDA:'Tu suscripción está suspendida. Comunícate con DST-Bolivia.'}[l.estado]||'Suscripción no disponible.'
  el('susFecha').textContent=l.estado==='PILOTO'?'Primer día de pago: '+fechaBo(l.pilotoFin):l.estado==='GRACIA'?'Bloqueo desde: '+fechaBo(l.bloqueoDesde):l.venceEl?'Vencimiento: '+fechaBo(l.venceEl):''
  el('menuPrincipal').hidden=!permitido
  sucursalLicencia=sucursal
  el('susReportes').hidden=cuentaVentas?.perfil!=='Administrador'||cuentaVentas?.propietario
  el('susForm').hidden=true
  el('susMensaje').textContent=''
  el('susForm').elements.fechaPago.max=l.hoy
  el('susForm').elements.fechaPago.value=l.hoy
  if(!el('susReportes').hidden)void consultarReportesMovil().catch(e=>{el('susMensaje').textContent=e.message})
  return permitido
}
// Consulta la fecha/estado del servidor al regresar al menú o abrir la app.
// No se reinicia una venta en curso; los endpoints siempre verifican la vigencia.
async function actualizarLicenciaMovil(){
  if(modo!=='real'||!sucursalLicencia||consultandoLicencia||document.hidden||!el('susForm').hidden)return
  if(el('menuPrincipal').hidden&&el('suscripcionMovil').dataset.bloqueada!=='1')return
  consultandoLicencia=true
  try{
    const org=await api('configuracion')
    if(modo!=='real'||!sucursalLicencia)return
    const empresa=org.empresas.find(e=>e.id===sucursalLicencia.empresaId)
    if(!empresa?.licencia||empresa.licencia.plan!=='MOVIL'){window.location.reload();return}
    const l=empresa.licencia
    if(ultimoEstadoLicencia!==l.estado+'|'+l.venceEl+'|'+l.hoy)mostrarSuscripcion(empresa,sucursalLicencia)
  }catch(e){el('susMensaje').textContent=e.message}
  finally{consultandoLicencia=false}
}
setInterval(()=>void actualizarLicenciaMovil(),60000)
document.addEventListener('visibilitychange',()=>void actualizarLicenciaMovil())
el('susActualizar').onclick=()=>window.location.reload()
async function comprimirComprobante(archivo){
  if(!['image/jpeg','image/png','image/webp'].includes(archivo.type)||archivo.size>8*1024*1024)throw Error('Selecciona una imagen JPG, PNG o WEBP de hasta 8 MB.')
  if(archivo.size<=512000)return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('No se pudo leer la imagen.'));r.readAsDataURL(archivo)})
  const bmp=await createImageBitmap(archivo)
  try{
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
    for(const lado of [1400,1100,900]){
      const escala=Math.min(1,lado/Math.max(bmp.width,bmp.height))
      canvas.width=Math.max(1,Math.round(bmp.width*escala));canvas.height=Math.max(1,Math.round(bmp.height*escala))
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bmp,0,0,canvas.width,canvas.height)
      const img=canvas.toDataURL('image/jpeg',0.72)
      if(img.length<680000)return img
    }
    throw Error('No se pudo reducir el comprobante. Envía una imagen más pequeña.')
  }finally{bmp.close()}
}
el('susAbrirReporte').onclick=()=>{el('susForm').hidden=false}
el('susCancelar').onclick=()=>{el('susForm').hidden=true}
el('susForm').onsubmit=async event=>{
  event.preventDefault()
  const f=event.currentTarget,button=f.querySelector('button[type="submit"]')
  if(button.disabled||!sucursalLicencia)return
  button.disabled=true;el('susMensaje').textContent=''
  try{
    const ref=f.elements.referencia.value.trim(),medio=f.elements.medio.value
    if(medio!=='Efectivo'&&!ref)throw Error('Escribe la referencia del pago.')
    const archivo=f.elements.comprobante.files[0]
    let comprobante=''
    if(archivo){
      comprobante=await comprimirComprobante(archivo)
    }
    const datos=reportePendiente||{id:crypto.randomUUID(),medio,referencia:ref,fechaPago:f.elements.fechaPago.value,comprobante}
    reportePendiente=datos
    await api('suscripcion/reportes',{datos,sucursal:sucursalLicencia})
    reportePendiente=null;f.reset();el('susForm').hidden=true
    await consultarReportesMovil()
    el('susMensaje').textContent='Reporte enviado. El pago debe ser verificado por DST-Bolivia.'
  }catch(e){if(e.status>=400&&e.status<500)reportePendiente=null;el('susMensaje').textContent=e.message+(reportePendiente?' Reintenta el mismo reporte; no envíes otro.':'')}
  finally{button.disabled=false}
}
async function iniciar(d) {
  csrf = d.csrf
      cuentaVentas = d.cuenta || null
  const org = await api('configuracion')
  const empresas = new Map(org.empresas.filter(e => e.activo).map(e => [e.id,e.nombre]))
  sucursales = org.sucursales.filter(s => s.activo && empresas.has(s.empresaId)).map(s => ({...s, etiqueta:`${empresas.get(s.empresaId)} · ${s.nombre}`}))
  vista('real')
  opciones(sucursales)
  const empresaMovil=org.empresas.find(e=>e.activo&&e.licencia?.plan==='MOVIL'&&sucursales.some(s=>s.empresaId===e.id))
  if(empresaMovil&&!cuentaVentas?.propietario&&cuentaVentas?.perfil!=='ROOT'){
    if(!mostrarSuscripcion(empresaMovil,sucursales.find(s=>s.empresaId===empresaMovil.id)))return
  }
  if (sucursales.length) await actualizar()
  else aviso('Tu cuenta no tiene sucursales activas disponibles.')
}
el('login').addEventListener('submit', async event => {
  event.preventDefault()
  const f = event.currentTarget
  const boton = f.querySelector('button')
  boton.disabled = true
  el('demo').disabled = true
  aviso()
  try { const datos = Object.fromEntries(new FormData(f)); f.elements.clave.value = ''; await iniciar(await api('acceso/entrar',{datos})) }
  catch(e) { aviso(e.message) }
  finally { boton.disabled = false; el('demo').disabled = false }
})
el('demo').onclick = () => { vista('demo'); opciones([{id:'demo',etiqueta:'Tienda de ejemplo'}]); actualizar() }
    el('salir').onclick = async () => {
    if (ventaBloqueada() || moduloCajas.enProceso() || moduloProductos.enProceso()) return
    el('salir').disabled = true

    try {
        if (modo === 'real') {
            await api('acceso/salir', {datos:{}})
        }

        csrf = ''
        cuentaVentas = null
        sucursalLicencia=null;reportePendiente=null;ultimoEstadoLicencia=''
        vista('')

    } catch(e) {
        if (e.status === 401) {
            csrf = ''
            cuentaVentas = null
            vista('')
        } else {
            aviso(e.message)
        }
    } finally {
        el('salir').disabled = false
    }
}

el('buscar').oninput = el('bajo').onchange = () => { limite = 40; mostrar() }
el('mas').onclick = () => { limite += 40; mostrar() }
el('sucursal').onchange = el('actualizar').onclick = actualizar
try {
  const d = await api('acceso/estado')
  if (d.cuenta) await iniciar(d)
  else { vista(''); if (d.inicializado === false) aviso('SIVEN aún no está configurado. Completa la instalación desde la versión de escritorio.') }
} catch(e) { vista(''); aviso(e.status===403?e.message:'Sin conexión con el servidor de SIVEN. Puedes usar la demostración.') }

// LECTOR DE CODIGOS DE BARRAS

function detenerEscaneo() {
  escaneoActivo = false
  if (flujoCamara) {
    flujoCamara.getTracks().forEach(t => t.stop())
    flujoCamara = null
  }
  el('camara').srcObject = null
  el('lector').hidden = true
  el('escanear').disabled = false
  el('escanearVentas').disabled = Boolean(ventaEnProceso || operacionVentaPendiente || errorRecuperacionVenta)
}

async function iniciarEscaneo(destino = 'inventario') {
      if (escaneoActivo) return

    if (destino === 'ventas') {

        if (ventaBloqueada()) return
        if (!modo || el('ventas').hidden) return

        if (productosVentas.length === 0) {
            aviso('El catálogo de ventas aún no está disponible o no contiene productos.')
            return
        }

    }
    destinoEscaneo = destino
    const botonEscaneo = destino === 'ventas'
    ? el('escanearVentas')
    : el('escanear')

botonEscaneo.insertAdjacentElement(
    'afterend',
    el('lector')
)
  aviso('')
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    aviso('La cámara requiere una conexión HTTPS segura.')
    return
  }

  if (!('BarcodeDetector' in window)) {
    aviso('Este navegador no admite el lector de códigos nativo.')
    return
  }

  el('escanear').disabled = true
el('escanearVentas').disabled = true
  escaneoActivo = true

  try {
    const detector = new BarcodeDetector()
    const flujo = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false
    })

    if (!escaneoActivo) {
      flujo.getTracks().forEach(t => t.stop())
      return
    }

    flujoCamara = flujo
    el('camara').srcObject = flujoCamara
    el('lector').hidden = false
    await el('camara').play()

    while (escaneoActivo) {
      const codigos = await detector.detect(el('camara'))
      if (!escaneoActivo) break

      if (codigos.length > 0) {

    const codigo = String(codigos[0].rawValue).trim()

    detenerEscaneo()

    if (destinoEscaneo === 'ventas') {

        el('buscarVentas').value = codigo
mostrarProductosVentas()
agregarCodigoEscaneadoVentas(codigo)

    } else {

        el('buscar').value = codigo
        el('bajo').checked = false
        limite = 40
        mostrar()

    }

    break
}

      await new Promise(r => setTimeout(r, 200))
    }
  } catch (error) {
    detenerEscaneo()
    aviso('No se pudo utilizar la cámara: ' + error.message)
  }
}

el('escanear').onclick = () => iniciarEscaneo('inventario')
el('escanearVentas').onclick = () => iniciarEscaneo('ventas')
el('cancelarEscaneo').onclick = detenerEscaneo
el('salir').addEventListener('click', detenerEscaneo)
window.addEventListener('pagehide', detenerEscaneo)

// NAVEGACION DEL MENU PRINCIPAL

el('abrirInventario').onclick = () => {
    if (!modo) return

    el('menuPrincipal').hidden = true
    el('inventario').hidden = false

    window.scrollTo(0, 0)
    actualizar()
}

// VOLVER AL MENU PRINCIPAL

el('volverMenu').onclick = () => {
    if (!modo) return

    detenerEscaneo()

    el('inventario').hidden = true
    el('menuPrincipal').hidden = false

    aviso()
    window.scrollTo(0, 0)
}

// NAVEGACION DEL MODULO DE VENTAS

el('abrirVentas').onclick = () => {
    if (!modo || moduloCajas.impideVentas()) return

    detenerEscaneo()

    el('menuPrincipal').hidden = true
    el('inventario').hidden = true
    el('ventas').hidden = false

    el('sucursalVentas').innerHTML =
        el('sucursal').innerHTML
        

    el('sucursalVentas').value =
        el('sucursal').value
        sucursalAnteriorVentas = el('sucursalVentas').value

    window.scrollTo(0, 0)
    if (modo === 'real' && recuperarOperacionVentas()) {
        mostrarCarritoVentas()
        actualizarDisponibilidadPagosVentas()
        return
    }
    cargarProductosVentas()
    cargarCajasVentas()
}

el('volverMenuVentas').onclick = () => {
  if (ventaBloqueada()) return
  if (carritoVentas.length > 0) {

    const confirmar = window.confirm(
        'Hay productos en el carrito. ¿Desea cancelar la venta y volver al menú principal?'
    )

    if (!confirmar) return

}

carritoVentas = []
mostrarCarritoVentas()
limpiarCajasVentas()
el('buscarVentas').value = ''
  detenerEscaneo()
    el('ventas').hidden = true
    el('inventario').hidden = true
    el('menuPrincipal').hidden = false

    window.scrollTo(0, 0)
}

// CONSULTA DE PRODUCTOS PARA VENTAS

async function cargarProductosVentas() {
    const vigente = ++consultaVentas
    const resultados = el('resultadosVentas')

    productosVentas = []
    resultados.textContent = 'Consultando productos...'

    if (modo === 'demo') {
        productosVentas = [...ejemplo]
        mostrarProductosVentas()
        return
    }

    const sucursal = sucursales.find(
        s => s.id === el('sucursalVentas').value
    )

    if (!sucursal) {
        resultados.textContent = 'Seleccione una sucursal.'
        return
    }

    try {
        const [catalogo, inventario] = await Promise.all([
            api('productos', { sucursal }),
            api('inventario', { sucursal })
        ])

        if (vigente !== consultaVentas ||
            el('ventas').hidden || modo !== 'real') return

        const saldos = new Map()

        for (const m of inventario.movimientos) {
            saldos.set(
                m.productoId,
                (saldos.get(m.productoId) || 0) +
                Math.round(m.cantidad * 1000)
            )
        }

        productosVentas = catalogo.productos
            .filter(p => p.activo)
            .map(p => ({
                ...p,
                saldo: (saldos.get(p.id) || 0) / 1000
            }))

        mostrarProductosVentas()

    } catch (e) {
        if (vigente !== consultaVentas ||
            el('ventas').hidden) return

        if (e.status === 401) {
            csrf = ''
            vista('')
            aviso('Tu sesión terminó. Ingresa nuevamente.')
            return
        }

        resultados.textContent = e.message
    }
}

// BUSQUEDA DE PRODUCTOS PARA VENTAS

function mostrarProductosVentas() {
    const contenedor = el('resultadosVentas')

    const texto = el('buscarVentas').value
        .trim()
        .toLocaleLowerCase()

    contenedor.replaceChildren()

    if (!texto) {
        contenedor.textContent =
            'Escriba el nombre o código del producto.'
        return
    }

    const encontrados = productosVentas.filter(p =>
        p.nombre.toLocaleLowerCase().includes(texto) ||
        String(p.codigo ?? '').toLocaleLowerCase().includes(texto)
    )

    if (!encontrados.length) {
        contenedor.textContent =
            'No se encontraron productos.'
        return
    }

    for (const producto of encontrados.slice(0, 30)) {
        const tarjeta = document.createElement('div')
        tarjeta.className = 'producto-venta'

        const nombre = document.createElement('strong')
        nombre.textContent = producto.nombre

        const detalle = document.createElement('small')
        detalle.textContent =
            'Código: ' + (producto.codigo ?? '')

        const precio = document.createElement('strong')
        precio.textContent =
            'Bs ' + Number(producto.precio).toFixed(2)

        const stock = document.createElement('small')
        stock.textContent =
            'Disponible: ' + producto.saldo

        tarjeta.append(nombre, detalle, precio, stock)
        const botonAgregar = document.createElement('button')

botonAgregar.type = 'button'
botonAgregar.className = 'agregar-producto-venta'
botonAgregar.textContent = '+ Agregar al carrito'
botonAgregar.disabled = Boolean(ventaEnProceso || operacionVentaPendiente || errorRecuperacionVenta) || Number(producto.saldo) < 1

botonAgregar.onclick = () => {
    agregarProductoVentas(producto)
    mostrarCarritoVentas()
}

tarjeta.appendChild(botonAgregar)
        contenedor.appendChild(tarjeta)
    }
}

// EVENTOS DEL BUSCADOR DE VENTAS

el('buscarVentas').addEventListener('input', () => {
    mostrarProductosVentas()
})

el('sucursalVentas').addEventListener('change', async () => {

    if (ventaBloqueada()) {
        el('sucursalVentas').value = sucursalAnteriorVentas
        return
    }
    const nuevaSucursal = el('sucursalVentas').value

    if (nuevaSucursal === sucursalAnteriorVentas) {
        return
    }

    if (carritoVentas.length > 0) {
        const confirmar = window.confirm(
            'Hay productos en el carrito. ¿Desea cancelar la venta y cambiar de sucursal?'
        )

        if (!confirmar) {
            el('sucursalVentas').value = sucursalAnteriorVentas
            return
        }
    }

    sucursalAnteriorVentas = nuevaSucursal

    detenerEscaneo()

    carritoVentas = []
    mostrarCarritoVentas()
    limpiarCajasVentas()

    el('buscarVentas').value = ''
    el('resultadosVentas').replaceChildren()

    aviso('')

    await Promise.all([
    cargarCajasVentas(),
    cargarProductosVentas()
])

})

// CARRITO DEL MODULO DE VENTAS

function formatoMonedaVentas(valor) {
    return 'Bs ' + Number(valor).toLocaleString('es-BO', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    })
}

// AGREGAR PRODUCTOS AL CARRITO

function agregarProductoVentas(producto) {
    if (ventaBloqueada()) return
    const disponible = Number(producto.saldo)
    const precio = Number(producto.precio)

    if (!Number.isFinite(disponible) || disponible < 1) {
        aviso('El producto no tiene stock suficiente.')
        return
    }

    if (!Number.isFinite(precio) || precio <= 0 || Math.abs(precio * 100 - Math.round(precio * 100)) > 1e-6) {
        aviso('El producto tiene un precio inválido.')
        return
    }

    const existente = carritoVentas.find(
        p => p.id === producto.id
    )

    if (existente) {
        if (existente.cantidad + 1 > disponible) {
            aviso('No hay suficiente stock disponible.')
            return
        }

        existente.cantidad += 1
        existente.saldo = disponible

    } else {
        if (carritoVentas.length >= 200) {
            aviso('La venta admite hasta 200 productos diferentes.')
            return
        }
        carritoVentas.push({
            id: producto.id,
            nombre: producto.nombre,
            codigo: producto.codigo,
            unidad: producto.unidad,
            precio: precio,
            saldo: disponible,
            cantidad: 1
        })
    }

    invalidarPagoTrasCambioVentas()
    aviso()
}

// VISUALIZACION DEL CARRITO DE VENTAS

function mostrarCarritoVentas() {
    const contenedor = el('carritoVentas')

    contenedor.replaceChildren()

    let totalCentavos = 0

    if (!carritoVentas.length) {
        const mensaje = document.createElement('p')
        mensaje.textContent = 'No hay productos agregados.'
        contenedor.appendChild(mensaje)
    }

    for (const producto of carritoVentas) {
        const subtotalCentavos =
            Math.round(producto.precio * 100) *
            producto.cantidad

        totalCentavos += subtotalCentavos

        const fila = document.createElement('div')
        fila.className = 'item-carrito'

        const nombre = document.createElement('strong')
        nombre.textContent = producto.nombre

        const detalle = document.createElement('small')
        detalle.textContent =
            producto.cantidad + ' unidad(es) × ' +
            formatoMonedaVentas(producto.precio)

        const subtotal = document.createElement('strong')
        subtotal.className = 'subtotal-carrito'
        subtotal.textContent =
            formatoMonedaVentas(subtotalCentavos / 100)

        const controles = document.createElement('div')
controles.className = 'controles-carrito'

const disminuir = document.createElement('button')
disminuir.type = 'button'
disminuir.className = 'boton-cantidad'
disminuir.textContent = '−'
disminuir.disabled = producto.cantidad <= 1
disminuir.setAttribute('aria-label', 'Disminuir cantidad')

disminuir.onclick = () => {
    disminuirCantidadVentas(producto.id)
}

const cantidad = document.createElement('span')
cantidad.className = 'cantidad-carrito'
cantidad.textContent = producto.cantidad

const aumentar = document.createElement('button')
aumentar.type = 'button'
aumentar.className = 'boton-cantidad'
aumentar.textContent = '+'
aumentar.disabled = producto.cantidad + 1 > producto.saldo
aumentar.setAttribute('aria-label', 'Aumentar cantidad')

aumentar.onclick = () => {
    aumentarCantidadVentas(producto.id)
}

const eliminar = document.createElement('button')
eliminar.type = 'button'
eliminar.className = 'boton-eliminar-carrito'
eliminar.textContent = 'Eliminar'

eliminar.onclick = () => {
    eliminarProductoVentas(producto.id)
}

controles.append(disminuir, cantidad, aumentar, eliminar)

fila.append(nombre, detalle, controles, subtotal)

        contenedor.appendChild(fila)
    }

    el('totalVentas').textContent =
        formatoMonedaVentas(totalCentavos / 100)
        actualizarDisponibilidadPagosVentas()
}

// AUMENTAR CANTIDAD DEL PRODUCTO

function aumentarCantidadVentas(id) {
    if (ventaBloqueada()) return
    const producto = carritoVentas.find(p => p.id === id)

    if (!producto) return

    if (producto.cantidad + 1 > producto.saldo) {
        aviso('No hay suficiente stock disponible.')
        return
    }

    producto.cantidad += 1
    invalidarPagoTrasCambioVentas()

    aviso()
    mostrarCarritoVentas()
}


// DISMINUIR CANTIDAD DEL PRODUCTO

function disminuirCantidadVentas(id) {
    if (ventaBloqueada()) return
    const producto = carritoVentas.find(p => p.id === id)

    if (!producto) return

    if (producto.cantidad > 1) {
        producto.cantidad -= 1
        invalidarPagoTrasCambioVentas()
    }

    aviso()
    mostrarCarritoVentas()
}


// ELIMINAR PRODUCTO DEL CARRITO

function eliminarProductoVentas(id) {
    if (ventaBloqueada()) return
    carritoVentas = carritoVentas.filter(
        p => p.id !== id
    )
    invalidarPagoTrasCambioVentas()

    aviso()
    mostrarCarritoVentas()
}

// AGREGAR PRODUCTO ESCANEADO AL CARRITO

function agregarCodigoEscaneadoVentas(codigo) {

    if (!modo || el('ventas').hidden) return

    const codigoExacto = String(codigo).trim()

    if (!codigoExacto) return

    const coincidencias = productosVentas.filter(p =>
        String(p.codigo ?? '').trim() === codigoExacto
    )

    if (coincidencias.length === 0) {
        aviso('Producto no encontrado en el catálogo de ventas.')
        return
    }

    if (coincidencias.length > 1) {
        aviso('Existe más de un producto con este código.')
        return
    }

    const producto = coincidencias[0]

    agregarProductoVentas(producto)
    mostrarCarritoVentas()
}

// CONSULTA DE CAJAS ABIERTAS PARA VENTAS

async function cargarCajasVentas() {
    const vigente = ++consultaCajasVentas
    const selector = el('cajaVentas')
    const estado = el('estadoCajaVentas')

    cajasVentas = []

    selector.replaceChildren(
        new Option('Seleccione una caja', '')
    )

    selector.disabled = true
    estado.className = 'estado-caja-ventas'
    estado.textContent = 'Consultando cajas abiertas...'

    if (modo !== 'real' || !cuentaVentas) {
        estado.textContent = 'Disponible en modo real.'
        return
    }

    const sucursal = sucursales.find(
        s => s.id === el('sucursalVentas').value
    )

    if (!sucursal) {
        estado.textContent = 'Seleccione una sucursal.'
        return
    }

    try {
        const datos = await api('cajas', {sucursal})

        if (
            vigente !== consultaCajasVentas ||
            modo !== 'real' ||
            el('ventas').hidden ||
            el('sucursalVentas').value !== sucursal.id
        ) return

        const supervisor =
            Boolean(cuentaVentas.propietario) ||
            ['ROOT', 'Administrador', 'Encargado']
                .includes(cuentaVentas.perfil)

        cajasVentas = (datos.sesiones || []).filter(
            caja => !caja.cierre && (
                supervisor ||
                caja.aperturaResponsable
                    ?.cuentaResponsable?.id === cuentaVentas.id
            )
        )

        if (!cajasVentas.length) {
            estado.classList.add('cerrada')
            estado.textContent =
                'No tienes cajas abiertas autorizadas.'
            return
        }

        for (const caja of cajasVentas) {
            selector.add(
                new Option(
                    'Caja N.º ' + (caja.numeroCaja ?? 1),
                    caja.id
                )
            )
        }

        selector.disabled = false
        estado.classList.add('abierta')
        estado.textContent =
            'Cajas disponibles: ' + cajasVentas.length
        actualizarDisponibilidadPagosVentas()

    } catch (error) {
        if (
            vigente !== consultaCajasVentas ||
            modo !== 'real' ||
            el('ventas').hidden ||
            el('sucursalVentas').value !== sucursal.id
        ) return

        estado.classList.add('cerrada')
        estado.textContent =
            error.message || 'No se pudieron consultar las cajas.'
    }
}

// LIMPIEZA DEL SELECTOR DE CAJAS PARA VENTAS

function limpiarCajasVentas() {
    consultaCajasVentas++
    cajasVentas = []

    const selector = el('cajaVentas')
    const estado = el('estadoCajaVentas')

    selector.replaceChildren(
        new Option('Seleccione una caja', '')
    )

    selector.disabled = true

    estado.className = 'estado-caja-ventas'
    estado.textContent =
        'Pendiente de consultar cajas abiertas.'

    el('confirmarVenta').disabled = true
    actualizarDisponibilidadPagosVentas()
}

// VALIDACIÓN DE CAJA SELECCIONADA

function obtenerCajaSeleccionadaVentas() {
    const selector = el('cajaVentas')

    if (modo !== 'real' || !cuentaVentas || selector.disabled) {
        return null
    }

    const cajaId = selector.value

    if (!cajaId) {
        return null
    }

    return cajasVentas.find(
        caja => caja.id === cajaId && !caja.cierre
    ) || null
}
function validarCajaSeleccionadaVentas() {
    const caja = obtenerCajaSeleccionadaVentas()
    const estado = el('estadoCajaVentas')

    estado.className = 'estado-caja-ventas'

    if (!caja) {
        estado.textContent = 'Seleccione una caja abierta.'

        actualizarDisponibilidadPagosVentas()

        return false
    }

    estado.classList.add('abierta')

    estado.textContent =
        'Caja N.º ' + (caja.numeroCaja ?? 1) +
        ' abierta y seleccionada.'

    actualizarDisponibilidadPagosVentas()

    return true
}

el('cajaVentas').addEventListener('change', () => {
    if (ventaBloqueada()) return

    limpiarPagoQRVentas()

    el('panelPagoEfectivo').hidden = true

    el('importeRecibidoVentas').value = ''

    validarCajaSeleccionadaVentas()

})

// PROCESAMIENTO DE PAGOS EN EFECTIVO

function obtenerTotalCentavosVentas() {
    return carritoVentas.reduce((total, producto) => {
        return total +
            Math.round(producto.precio * 100) *
            producto.cantidad
    }, 0)
}

function calcularCambioVentas() {

    const total = obtenerTotalCentavosVentas()
    const campo = el('importeRecibidoVentas')
    const etiqueta = el('etiquetaCambioVentas')
    const cambio = el('cambioVentas')
    const estado = el('estadoPagoEfectivo')

    cambio.classList.remove('insuficiente')
    estado.classList.remove('insuficiente')

    if (
        campo.value.trim() === '' ||
        !campo.validity.valid ||
        !Number.isFinite(campo.valueAsNumber) ||
        campo.valueAsNumber < 0
    ) {
        etiqueta.textContent = 'Cambio a entregar'
        cambio.textContent = formatoMonedaVentas(0)
        estado.textContent = 'Ingrese un importe válido.'
        return false
    }

    const recibido = Math.round(campo.valueAsNumber * 100)

    if (!Number.isSafeInteger(recibido) ||
        !Number.isSafeInteger(total) || total <= 0) {
        cambio.textContent = formatoMonedaVentas(0)
        estado.textContent = 'Importe o total inválido.'
        return false
    }

    const diferencia = recibido - total

    if (diferencia < 0) {

        etiqueta.textContent = 'Importe faltante'
        cambio.textContent =
            formatoMonedaVentas(Math.abs(diferencia) / 100)

        cambio.classList.add('insuficiente')
        estado.classList.add('insuficiente')

        estado.textContent = 'El importe recibido es insuficiente.'

        return false
    }

    etiqueta.textContent = 'Cambio a entregar'
    cambio.textContent =
        formatoMonedaVentas(diferencia / 100)

    estado.textContent = 'Importe suficiente.'

    return true
}

// ACTIVACION DEL FORMULARIO DE PAGO EN EFECTIVO

el('pagoEfectivo').onclick = () => {
    if (ventaBloqueada()) return

    if (!carritoVentas.length) {
        aviso('Agregue productos al carrito.')
        return
    }

    if (!validarCajaSeleccionadaVentas()) {
        return
    }

    aviso('')

    limpiarPagoQRVentas()
    el('panelPagoEfectivo').hidden = false

    el('importeRecibidoVentas').value = ''

    actualizarDisponibilidadPagosVentas()

    el('importeRecibidoVentas').focus()
}

// CALCULO AUTOMATICO DEL CAMBIO

el('importeRecibidoVentas').addEventListener(
    'input',
    () => {
        actualizarDisponibilidadPagosVentas()
    }
)

// BOTONES DE IMPORTES RAPIDOS

document.querySelectorAll(
    '#panelPagoEfectivo [data-importe]'
).forEach(boton => {

    boton.addEventListener('click', () => {
        if (ventaBloqueada()) return

        el('importeRecibidoVentas').value =
            boton.dataset.importe

        actualizarDisponibilidadPagosVentas()

    })

})

// BOTON DE PAGO EXACTO

el('pagoExactoVentas').onclick = () => {
    if (ventaBloqueada()) return

    const total = obtenerTotalCentavosVentas()

    el('importeRecibidoVentas').value =
        (total / 100).toFixed(2)

    actualizarDisponibilidadPagosVentas()

}

// CONTROL DE DISPONIBILIDAD DE PAGOS

function actualizarDisponibilidadPagosVentas() {
    const boton = el('confirmarVenta')
    if (ventaEnProceso || operacionVentaPendiente || errorRecuperacionVenta) {
        bloquearControlesVentas()
        boton.disabled = ventaEnProceso || errorRecuperacionVenta
        boton.textContent = ventaEnProceso ? 'Registrando venta…' : 'Reintentar confirmación'
        return
    }

    boton.textContent = 'Confirmar venta'
    const total = obtenerTotalCentavosVentas()
    const permitido = modo === 'real' && Boolean(cuentaVentas) &&
        Boolean(obtenerCajaSeleccionadaVentas()) &&
        carritoVentas.length > 0 && Number.isSafeInteger(total) && total > 0
    el('pagoEfectivo').disabled = !permitido
    el('pagoQR').disabled = !permitido
    boton.disabled = true

    if (!permitido) {
        limpiarPagoQRVentas()
        el('panelPagoEfectivo').hidden = true
        el('importeRecibidoVentas').value = ''
        return
    }

    const efectivo = !el('panelPagoEfectivo').hidden
    const qr = !el('panelPagoQR').hidden
    if (efectivo !== qr) {
        boton.disabled = !(efectivo ? calcularCambioVentas() : validarPagoQRVentas())
    }
}

// VALIDACION DEL PAGO MEDIANTE QR

function validarPagoQRVentas() {

    const total = obtenerTotalCentavosVentas()

    const referencia = el('referenciaQRVentas')
        .value.trim()

    const campo = el('importeQRVentas')

    const importe = Math.round(
        campo.valueAsNumber * 100
    )

    const verificado =
        el('verificarPagoQRVentas').checked

    const estado = el('estadoPagoQR')

    el('totalPagoQR').textContent =
        formatoMonedaVentas(total / 100)

    estado.className = ''

    if (
        modo !== 'real' ||
        !obtenerCajaSeleccionadaVentas() ||
        !carritoVentas.length ||
        !Number.isSafeInteger(total) ||
        total <= 0
    ) {
        estado.textContent =
            'Seleccione una caja y agregue productos.'

        estado.classList.add('incorrecto')

        return false
    }

    if (!referencia || referencia.length > 80 || /[\x00-\x1F\x7F]/.test(referencia)) {

        estado.textContent =
            'Ingrese una referencia bancaria válida (máximo 80 caracteres).'

        return false
    }

    if (
        campo.value.trim() === '' ||
        !campo.validity.valid ||
        !Number.isSafeInteger(importe) ||
        importe <= 0
    ) {
        estado.textContent =
            'Ingrese un importe valido.'

        estado.classList.add('incorrecto')

        return false
    }

    if (importe !== total) {

        estado.textContent =
            'El importe no coincide con el total.'

        estado.classList.add('incorrecto')

        return false
    }

    if (!verificado) {

        estado.textContent =
            'Confirme la recepcion del pago.'

        return false
    }

    estado.textContent =
        'Verificacion manual completada.'

    estado.classList.add('correcto')

    return true
}

// LIMPIEZA DEL FORMULARIO DE PAGO QR

function limpiarPagoQRVentas() {

    el('panelPagoQR').hidden = true

    el('referenciaQRVentas').value = ''

    el('importeQRVentas').value = ''

    el('verificarPagoQRVentas').checked = false

    el('totalPagoQR').textContent =
        formatoMonedaVentas(0)

    el('estadoPagoQR').textContent = ''

    el('estadoPagoQR').className = ''
}

// ACTIVACION DEL FORMULARIO DE PAGO QR

el('pagoQR').onclick = () => {
    if (ventaBloqueada()) return

    if (
        modo !== 'real' ||
        !obtenerCajaSeleccionadaVentas() ||
        !carritoVentas.length ||
        !Number.isSafeInteger(obtenerTotalCentavosVentas()) ||
        obtenerTotalCentavosVentas() <= 0
    ) {
        aviso('Seleccione una caja y agregue productos.')
        return
    }

    el('panelPagoEfectivo').hidden = true

    el('importeRecibidoVentas').value = ''

    limpiarPagoQRVentas()

    el('panelPagoQR').hidden = false

    actualizarDisponibilidadPagosVentas()

    el('referenciaQRVentas').focus()
}

// VALIDACION AUTOMATICA DEL FORMULARIO QR

el('referenciaQRVentas').addEventListener(
    'input',
    () => {
        el('verificarPagoQRVentas').checked = false
        actualizarDisponibilidadPagosVentas()
    }
)

el('importeQRVentas').addEventListener(
    'input',
    () => {
        el('verificarPagoQRVentas').checked = false
        actualizarDisponibilidadPagosVentas()
    }
)

el('verificarPagoQRVentas').addEventListener(
    'change',
    () => {
        actualizarDisponibilidadPagosVentas()
    }
)

// VALIDACION FINAL DE LA OPERACION COMERCIAL

function validarOperacionVentas() {

    if (modo !== 'real' || !cuentaVentas) {

        aviso('Debe iniciar sesion.')

        return false
    }

    if (!obtenerCajaSeleccionadaVentas()) {

        aviso('Seleccione una caja abierta.')

        return false
    }

    if (!carritoVentas.length || carritoVentas.length > 200) {

        aviso('El carrito debe tener entre 1 y 200 productos.')

        return false
    }

    for (const producto of carritoVentas) {

        if (
            !producto.id ||
            !['Unidad', 'Kilogramo'].includes(producto.unidad) ||
            !Number.isSafeInteger(producto.cantidad) ||
            producto.cantidad <= 0 ||
            !Number.isFinite(producto.saldo) ||
            producto.cantidad > producto.saldo ||
            !Number.isFinite(producto.precio) ||
            producto.precio <= 0 ||
            Math.abs(producto.precio * 100 - Math.round(producto.precio * 100)) > 1e-6
        ) {

            aviso('Existen productos con datos invalidos.')

            return false
        }
    }

    const total = obtenerTotalCentavosVentas()

    if (!Number.isSafeInteger(total) || total <= 0) {

        aviso('El total de la venta es invalido.')

        return false
    }

    const efectivoActivo =
        !el('panelPagoEfectivo').hidden

    const qrActivo =
        !el('panelPagoQR').hidden

    if (efectivoActivo === qrActivo) {

        aviso('Seleccione un solo metodo de pago.')

        return false
    }

    if (efectivoActivo && !calcularCambioVentas()) {

        aviso('Verifique el pago en efectivo.')

        return false
    }

    if (qrActivo && !validarPagoQRVentas()) {

        aviso('Verifique los datos del pago QR.')

        return false
    }

    aviso()

    return true
}

// PREPARACION DE DATOS PARA LA API DE VENTAS

function prepararDatosVenta(idOperacion) {

    if (!validarOperacionVentas()) {

        return null
    }

    const caja = obtenerCajaSeleccionadaVentas()

    const efectivoActivo =
        !el('panelPagoEfectivo').hidden

    const datos = {

        id: idOperacion,

        cajaId: caja.id,

        lineas: carritoVentas.map(producto => ({

            productoId: producto.id,

            unidad: producto.unidad,

            cantidad: producto.cantidad,

            precio: producto.precio

        })),

        medioPago: efectivoActivo ? 'Efectivo' : 'QR'

    }

    if (efectivoActivo) {

        datos.recibidoCentavos = Math.round(
            el('importeRecibidoVentas').valueAsNumber * 100
        )

    } else {

        datos.referenciaQR =
            el('referenciaQRVentas').value.trim()

        datos.importeQRCentavos = Math.round(
            el('importeQRVentas').valueAsNumber * 100
        )

    }

    return datos
}

// GENERACION DEL IDENTIFICADOR UNICO DE VENTA

function generarIdOperacionVenta() {

    return crypto.randomUUID()

}

// REGISTRO FINAL DE VENTAS: una solicitud por identificador, con recuperación.
function clavePendienteVentas() {
    return 'siven.venta.pendiente.v1.' + cuentaVentas.id
}

function obtenerOperacionVentaPendiente() {
    if (operacionVentaPendiente) return operacionVentaPendiente
    const sucursal = sucursales.find(s => s.id === el('sucursalVentas').value)
    if (!sucursal || !cuentaVentas?.id) {
        aviso('Seleccione una sucursal válida e inicie sesión.')
        return null
    }
    const datos = prepararDatosVenta(generarIdOperacionVenta())
    if (!datos) return null
    const operacion = {
        id: datos.id,
        datos,
        sucursalId: sucursal.id,
        empresaId: sucursal.empresaId,
        carrito: carritoVentas.map(p => ({...p})),
        incierta: false
    }
    // Guardar antes de enviar: si se cierra la APK, se conserva el mismo UUID.
    localStorage.setItem(clavePendienteVentas(), JSON.stringify(operacion))
    operacionVentaPendiente = operacion
    return operacion
}

function recuperarOperacionVentas() {
    if (operacionVentaPendiente || errorRecuperacionVenta) return true
    try {
        const texto = localStorage.getItem(clavePendienteVentas())
        if (!texto) return false
        const op = JSON.parse(texto)
        if (!op?.id || op.datos?.id !== op.id ||
            !Array.isArray(op.datos.lineas) || !Array.isArray(op.carrito)) {
            throw Error('Registro local incompleto.')
        }
        operacionVentaPendiente = op
        carritoVentas = op.carrito
        const sucursal = sucursales.find(s =>
            s.id === op.sucursalId && s.empresaId === op.empresaId)
        if (!sucursal) throw Error('La sucursal original ya no está autorizada.')
        el('sucursalVentas').value = sucursal.id
        sucursalAnteriorVentas = sucursal.id
        el('buscarVentas').value = ''
        el('resultadosVentas').textContent = 'Venta pendiente de confirmación.'
        el('estadoCajaVentas').textContent = 'Caja original de la venta pendiente.'
        aviso('Hay una venta pendiente. Pulse Reintentar confirmación; se conserva el mismo identificador.')
        return true
    } catch (e) {
        errorRecuperacionVenta = true
        aviso('No se pudo recuperar la venta pendiente. No registre otra hasta revisar el historial. ' + e.message)
        return true
    }
}

function ventaBloqueada() {
    if (ventaEnProceso || operacionVentaPendiente || errorRecuperacionVenta) {
        aviso(ventaEnProceso ? 'La venta se está procesando. Espere.' :
            'Existe una venta pendiente. Confirme su resultado antes de continuar.')
        return true
    }
    return false
}

function bloquearControlesVentas() {
    // El único control activo durante una operación pendiente es su reintento.
    for (const id of ['sucursalVentas','cajaVentas','buscarVentas','escanearVentas',
        'volverMenuVentas','salir','pagoEfectivo','pagoQR','importeRecibidoVentas',
        'pagoExactoVentas','referenciaQRVentas','importeQRVentas','verificarPagoQRVentas']) {
        el(id).disabled = true
    }
    document.querySelectorAll('#carritoVentas button, #resultadosVentas button, #panelPagoEfectivo [data-importe]')
        .forEach(boton => { boton.disabled = true })
}

function restaurarControlesVentas() {
    for (const id of ['sucursalVentas','buscarVentas','escanearVentas','volverMenuVentas',
        'salir','importeRecibidoVentas','pagoExactoVentas','referenciaQRVentas',
        'importeQRVentas','verificarPagoQRVentas']) {
        el(id).disabled = false
    }
    el('cajaVentas').disabled = !cajasVentas.length
    document.querySelectorAll('#panelPagoEfectivo [data-importe]')
        .forEach(boton => { boton.disabled = false })
}

function invalidarPagoTrasCambioVentas() {
    // Un carrito diferente exige elegir y verificar el pago nuevamente.
    limpiarPagoQRVentas()
    el('panelPagoEfectivo').hidden = true
    el('importeRecibidoVentas').value = ''
}

function borrarOperacionPendienteVentas() {
    // Si falla el almacenamiento, no se pierde el UUID en memoria.
    localStorage.removeItem(clavePendienteVentas())
    operacionVentaPendiente = null
}

async function registrarVenta() {
    if (ventaEnProceso || errorRecuperacionVenta) return
    if (modo !== 'real' || !cuentaVentas?.id) {
        aviso('Debe iniciar sesión para registrar la venta.')
        return
    }

    let op
    try {
        op = obtenerOperacionVentaPendiente()
    } catch (e) {
        aviso('No se pudo guardar la operación localmente. No se envió ninguna venta. ' + e.message)
        return
    }
    if (!op) return

    const sucursal = sucursales.find(s =>
        s.id === op.sucursalId && s.empresaId === op.empresaId)
    if (!sucursal) {
        aviso('No tiene acceso a la sucursal original. Revise la venta pendiente.')
        return
    }

    const eraIncierta = op.incierta
    op.incierta = true
    try {
        localStorage.setItem(clavePendienteVentas(), JSON.stringify(op))
    } catch (e) {
        aviso('No se pudo asegurar el registro local. No se envió la venta.')
        actualizarDisponibilidadPagosVentas()
        return
    }
    detenerEscaneo()
    ventaEnProceso = true
    actualizarDisponibilidadPagosVentas()
    aviso('Registrando venta en el servidor…')
    let confirmada = false
    let reiniciarSesion = false

    try {
        const respuesta = await api('inventario/ventas', {datos: op.datos, sucursal})
        if (respuesta.operacionId !== op.id ||
            !Array.isArray(respuesta.lineas) ||
            respuesta.lineas.length !== op.datos.lineas.length) {
            throw Error('El servidor no devolvió una confirmación reconocible.')
        }
        confirmada = true
        borrarOperacionPendienteVentas()
        const total = op.carrito.reduce((s, p) => s + Math.round(p.precio * 100) * p.cantidad, 0)
        carritoVentas = []
        invalidarPagoTrasCambioVentas()
        el('buscarVentas').value = ''
        // El inventario y las cajas se vuelven a consultar tras una venta exitosa.
        limpiarCajasVentas()
        aviso('Venta registrada correctamente · ' + formatoMonedaVentas(total / 100) +
            ' · ' + op.datos.medioPago + ' · N.º ' + op.id, 'exito')
    } catch (e) {
        if (confirmada) {
            aviso('El servidor confirmó la venta, pero no se pudo limpiar el registro local. Reintente con el mismo identificador.')
        } else if (!eraIncierta && [400,403,409].includes(e.status) &&
            !/no se pudo confirmar|identificador ya se us[oó]|historial/i.test(e.message)) {
            // Rechazo explícito en el primer intento; conserva el carrito.
            try {
                borrarOperacionPendienteVentas()
                aviso('Venta rechazada: ' + e.message + ' El carrito se conserva.')
            } catch {
                aviso('No se pudo limpiar el registro local. Reintente la confirmación.')
            }
        } else {
            // Timeout, fallo de red, error del servidor o respuesta ambigua:
            // jamás fabricar una segunda operación ni cambiar la solicitud.
            op.incierta = true
            try { localStorage.setItem(clavePendienteVentas(), JSON.stringify(op)) } catch {}
            aviso('No se pudo confirmar la venta. Reintente con el mismo identificador. ' + e.message)
            reiniciarSesion = e.status === 401
        }
    } finally {
        ventaEnProceso = false
        if (reiniciarSesion) {
            csrf = ''
            cuentaVentas = null
            vista('')
            aviso('Su sesión terminó. Ingrese de nuevo y abra Ventas para recuperar la operación pendiente.')
        } else if (operacionVentaPendiente) {
            actualizarDisponibilidadPagosVentas()
        } else {
            restaurarControlesVentas()
            mostrarCarritoVentas()
            if (confirmada) {
                await Promise.all([cargarProductosVentas(), cargarCajasVentas()])
            } else {
                mostrarProductosVentas()
            }
            actualizarDisponibilidadPagosVentas()
        }
    }
}

el('confirmarVenta').type = 'button'
el('confirmarVenta').onclick = registrarVenta
