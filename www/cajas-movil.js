// Módulo CAJAS de SIVEN Móvil. Usa las rutas existentes en cajas.cjs.
export function crearModuloCajas({el, api, contexto, sucursalInicial, detenerEscaneo, sesionTerminada, avisoGeneral}) {
  const moneda = new Intl.NumberFormat('es-BO', {minimumFractionDigits:2, maximumFractionDigits:2})
  const bs = valor => Number.isSafeInteger(valor) ? 'Bs ' + moneda.format(valor/100) : '—'
  const fecha = valor => {
    const d = new Date(valor)
    return Number.isFinite(d.getTime()) ? d.toLocaleString('es-BO', {timeZone:'America/La_Paz'}) : '—'
  }
  const numeracion = s => s.numeroCaja ?? 1
  const esSupervisor = c => Boolean(c?.propietario || ['ROOT','Administrador','Encargado'].includes(c?.perfil))
  const autoriza = s => esSupervisor(contexto().cuenta) || s.aperturaResponsable?.cuentaResponsable?.id === contexto().cuenta?.id
  const numeroValido = n => Number.isInteger(n) && n>=1 && n<=4
  const uuid = id => typeof id==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  const entero = n => Number.isSafeInteger(n) && n>=0
  const resumenValido = r => r && ['efectivo','qr','tarjeta','ventas'].every(k=>entero(r[k])) && entero(r.efectivo+r.qr+r.tarjeta)
  const sesionValida = s => s && uuid(s.id) && numeroValido(numeracion(s)) && entero(s.saldoInicial) && typeof s.apertura==='string'
  const nombreResponsable = s => s.aperturaResponsable?.responsable || s.aperturaResponsable?.cuentaResponsable?.nombre || 'Sin identificación'
  let activo=false, carga=false, ocupado=false, listo=false, version=0, numero=1, arqueo=false, historial=false, limite=20
  let sesiones=[], resumenes=new Map(), pendiente=null, errorLocal=false
  const clave=()=> 'siven.cajas.pendiente.v1.'+contexto().cuenta?.id
  const sucursal=()=>contexto().sucursales.find(s=>s.id===el('sucursalCajas').value)
  const abierta=()=>sesiones.find(s=>!s.cierre && numeracion(s)===numero)
  const resumen=()=>resumenes.get(abierta()?.id)
  function mensaje(texto='', tipo='info') {
    el('avisoCajas').textContent=texto
    el('avisoCajas').dataset.tipo=tipo
  }
  function crear(tag, texto, clase) {
    const n=document.createElement(tag)
    if (texto!==undefined) n.textContent=texto
    if (clase) n.className=clase
    return n
  }
  function leerImporte(campo) {
    const v=campo.valueAsNumber
    const n=Math.round(v*100)
    return campo.value.trim()!=='' && campo.validity.valid && Number.isFinite(v) &&
      entero(n) && Math.abs(v*100-n)<1e-6 ? n : null
  }
  function hayVentaPendiente() {
    try { return Boolean(localStorage.getItem('siven.venta.pendiente.v1.'+contexto().cuenta?.id)) }
    catch { return true }
  }
  function limpiarPendiente() {
    localStorage.removeItem(clave())
    pendiente=null
  }
  function restaurarPendiente() {
    try {
      const t=localStorage.getItem(clave())
      pendiente=t ? JSON.parse(t) : null
      if (pendiente && (!uuid(pendiente.id) || !numeroValido(pendiente.numero) ||
          !['abrir','cerrar'].includes(pendiente.tipo) || !entero(pendiente.importe) ||
          typeof pendiente.sucursalId!=='string' || typeof pendiente.empresaId!=='string')) {
        throw Error('El registro local no es válido.')
      }
    } catch(e) {
      pendiente=null; errorLocal=true
      mensaje('No se pudo recuperar la operación local. Consulta al encargado antes de registrar otra caja.','error')
    }
  }
  function coincide(op,s) {
    if (!s || s.id!==op.id || numeracion(s)!==op.numero) return false
    return op.tipo==='abrir' ? s.saldoInicial===op.importe : Boolean(s.cierre) && s.contado===op.importe && resumenValido(s.resumen)
  }
  function confirmacion(op,s) {
    if (op.tipo==='abrir') return 'Caja N.º '+op.numero+' abierta correctamente. Saldo inicial: '+bs(s.saldoInicial)+'.'
    const esperado=s.saldoInicial+s.resumen.efectivo
    const diferencia=s.contado-esperado
    const estado=diferencia===0?'Sin diferencia.':diferencia<0?'Faltante: '+bs(-diferencia)+'.':'Sobrante: '+bs(diferencia)+'.'
    return 'Caja N.º '+op.numero+' cerrada correctamente. Efectivo contado: '+bs(s.contado)+'. '+estado
  }
  function reiniciar() {
    activo=false; carga=false; ocupado=false; listo=false; version++
    sesiones=[]; resumenes=new Map(); pendiente=null; errorLocal=false
    historial=false; arqueo=false; limite=20; numero=1
    el('cajasMovil').hidden=true
    el('panelCajaDetalle').hidden=true
    el('panelHistorialCajas').hidden=true
    el('formAbrirCaja').hidden=true
    el('formCerrarCaja').hidden=true
    el('saldoInicialCaja').value=''
    el('efectivoContadoCaja').value=''
    el('listaCajas').replaceChildren()
    mensaje()
  }
  function enProceso() { return activo && ocupado }
  function impideVentas() {
    if (contexto().modo!=='real') return false
    try {
      if (!localStorage.getItem(clave())) return false
    } catch { /* Sin almacenamiento seguro no se confirma una operación pendiente. */ }
    avisoGeneral('Existe una operación de caja pendiente. Ingresa a CAJAS y confirma su resultado antes de iniciar otra venta.')
    return true
  }
  function mostrarPendiente() {
    el('pendienteCajas').hidden=!pendiente
    if (pendiente) {
      el('detallePendienteCajas').textContent=(pendiente.tipo==='abrir'?'Apertura':'Cierre')+
        ' de Caja N.º '+pendiente.numero+' · '+bs(pendiente.importe)+'. Conserva los mismos datos al reintentar.'
    }
    el('reintentarCajas').disabled=ocupado || carga || !pendiente || errorLocal || !sucursal()
  }
  function cambiarNumero(n) {
    if (ocupado || pendiente || !listo) return
    numero=n; arqueo=false
    el('saldoInicialCaja').value=''
    el('efectivoContadoCaja').value=''
    render()
  }
  function render() {
    if (!activo) return
    const real=contexto().modo==='real' && Boolean(contexto().cuenta)
    const suc=sucursal()
    el('sucursalCajas').disabled=!real || carga || ocupado || Boolean(pendiente) || el('sucursalCajas').options.length<2
    el('actualizarCajas').disabled=!real || !suc || carga || ocupado
    el('volverMenuCajas').disabled=ocupado
    el('verHistorialCajas').disabled=!listo || ocupado
    el('verHistorialCajas').setAttribute('aria-expanded',String(historial))
    mostrarPendiente()
    const lista=el('listaCajas')
    lista.replaceChildren()
    el('panelCajaDetalle').hidden=!listo
    el('panelHistorialCajas').hidden=!listo || !historial
    if (!listo) return
    for (let n=1;n<=4;n++) {
      const s=sesiones.find(x=>!x.cierre&&numeracion(x)===n)
      const b=crear('button')
      b.type='button'
      b.setAttribute('aria-pressed',String(n===numero))
      b.disabled=ocupado || Boolean(pendiente)
      b.append(crear('strong','Caja N.º '+n),crear('small',s?(autoriza(s)?'Abierta':'Ocupada'):'Disponible'))
      b.onclick=()=>cambiarNumero(n)
      lista.append(b)
    }
    const s=abierta()
    const r=resumen()
    const permitida=s ? autoriza(s) : true
    const puedeOperar=real && !ocupado && !pendiente && !errorLocal && !carga
    const otraPropia=!esSupervisor(contexto().cuenta) && sesiones.some(x=>!x.cierre && autoriza(x))
    const estado=el('estadoCajaDetalle')
    estado.textContent=s?(permitida?'ABIERTA':'OCUPADA'):'DISPONIBLE'
    estado.className='cj-estado'+(!s?' cj-libre':!permitida?' cj-ajena':'')
    el('tituloCajaDetalle').textContent='Caja N.º '+numero
    el('responsableCajaDetalle').textContent=s?
      (permitida?nombreResponsable(s)+' · Apertura: '+fecha(s.apertura):'Esta caja corresponde a otro cajero.'):
      (otraPropia?'Ya tienes una caja abierta en esta sucursal.':'No hay un turno abierto en esta caja.')
    el('formAbrirCaja').hidden=Boolean(s) || otraPropia
    el('confirmarAbrirCaja').disabled=!puedeOperar || Boolean(s) || otraPropia
    el('saldoInicialCaja').disabled=!puedeOperar || Boolean(s) || otraPropia
    el('resumenCajaDetalle').hidden=!s || !permitida || !resumenValido(r)
    el('mostrarArqueoCaja').disabled=!puedeOperar || !s || !permitida || !resumenValido(r)
    el('mostrarArqueoCaja').hidden=arqueo
    if (s && permitida && resumenValido(r)) {
      el('efectivoEsperadoCajas').textContent=bs(s.saldoInicial+r.efectivo)
      el('saldoInicialResumenCaja').textContent=bs(s.saldoInicial)
      el('ventasEfectivoCaja').textContent=bs(r.efectivo)
      el('ventasQRCaja').textContent=bs(r.qr)
      el('ventasTarjetaCaja').textContent=bs(r.tarjeta)
      el('totalVendidoCaja').textContent=bs(r.efectivo+r.qr+r.tarjeta)
      el('cantidadVentasCaja').textContent=String(r.ventas)
    } else arqueo=false
    el('formCerrarCaja').hidden=!arqueo
    el('efectivoContadoCaja').disabled=!puedeOperar
    el('cancelarArqueoCaja').disabled=ocupado || Boolean(pendiente)
    actualizarDiferencia()
    if (historial) renderHistorial()
  }
  function actualizarDiferencia() {
    const s=abierta(), r=resumen()
    const contado=leerImporte(el('efectivoContadoCaja'))
    const esperado=s&&resumenValido(r)?s.saldoInicial+r.efectivo:null
    const d=contado!==null && entero(esperado)?contado-esperado:null
    el('etiquetaDiferenciaCaja').textContent=d===null?'Diferencia':d<0?'Faltante':d>0?'Sobrante':'Sin diferencia'
    el('diferenciaCaja').textContent=d===null?'—':bs(Math.abs(d))
    el('diferenciaCaja').parentElement.dataset.tipo=d!==null&&d<0?'error':'ok'
    el('confirmarCerrarCaja').disabled=!arqueo||!listo||ocupado||carga||Boolean(pendiente)||errorLocal||!s||!autoriza(s)||d===null
  }
  function renderHistorial() {
    const cont=el('listaHistorialCajas')
    const cerradas=sesiones.filter(s=>s.cierre && autoriza(s)).sort((a,b)=>Date.parse(b.cierre)-Date.parse(a.cierre))
    cont.replaceChildren()
    if (!cerradas.length) cont.append(crear('p','No hay turnos cerrados disponibles.','cj-muted'))
    for (const s of cerradas.slice(0,limite)) {
      const r=s.resumen
      const det=crear('details')
      det.append(crear('summary','Caja N.º '+numeracion(s)+' · '+fecha(s.cierre)))
      det.append(crear('p','Responsable de apertura: '+nombreResponsable(s)),
        crear('p','Apertura: '+fecha(s.apertura)),
        crear('p','Cierre: '+fecha(s.cierre)))
      if (s.cierreResponsable?.responsable) det.append(crear('p','Responsable de cierre: '+s.cierreResponsable.responsable))
      if (resumenValido(r) && entero(s.contado)) {
        const esperado=s.saldoInicial+r.efectivo
        const d=s.contado-esperado
        const dl=crear('dl')
        const datos=[['Saldo inicial',bs(s.saldoInicial)],['Efectivo vendido',bs(r.efectivo)],['QR',bs(r.qr)],['Tarjeta',bs(r.tarjeta)],
          ['Total vendido',bs(r.efectivo+r.qr+r.tarjeta)],['Ventas',String(r.ventas)],['Efectivo esperado',bs(esperado)],
          ['Efectivo contado',bs(s.contado)],[d<0?'Faltante':d>0?'Sobrante':'Diferencia',bs(Math.abs(d))]]
        for (const [k,v] of datos) dl.append(crear('dt',k),crear('dd',v))
        det.append(dl)
      } else det.append(crear('p','Resumen histórico no disponible.'))
      cont.append(det)
    }
    el('masHistorialCajas').hidden=cerradas.length<=limite
  }
  async function cargar({conservarMensaje=false}={}) {
    if (!activo || ocupado) return
    const suc=sucursal()
    if (contexto().modo!=='real'||!suc) { listo=false; render(); return }
    const v=++version
    carga=true; listo=false
    if (!conservarMensaje) mensaje('Consultando cajas de la sucursal…')
    render()
    try {
      const datos=await api('cajas',{sucursal:suc})
      if (!activo||v!==version||sucursal()?.id!==suc.id) return
      if (!Array.isArray(datos.sesiones)||!datos.sesiones.every(sesionValida)||!Array.isArray(datos.resumenes)) throw Error('El servidor devolvió un resumen de cajas no válido.')
      sesiones=datos.sesiones
      resumenes=new Map(datos.resumenes.filter(x=>resumenValido(x.resumen)).map(x=>[x.cajaId,x.resumen]))
      listo=true
      if (pendiente && pendiente.sucursalId===suc.id && pendiente.empresaId===suc.empresaId) {
        const op=pendiente
        const s=sesiones.find(x=>x.id===op.id)
        if (coincide(op,s)) {
          limpiarPendiente(); arqueo=false
          el('saldoInicialCaja').value=''; el('efectivoContadoCaja').value=''
          numero=op.numero
          mensaje(confirmacion(op,s),'ok')
        } else {
          mensaje('La operación aún no está confirmada. Reintenta con los mismos datos.','error')
        }
      } else if (!conservarMensaje && !errorLocal) {
        mensaje('Resumen actualizado · '+sesiones.filter(x=>!x.cierre).length+' caja(s) abierta(s).')
      }
    } catch(e) {
      if (!activo||v!==version) return
      if (e.status===401) { sesionTerminada(); return }
      listo=false
      mensaje('No se pudo consultar Caja: '+e.message,'error')
    } finally {
      if (activo&&v===version) { carga=false; render() }
    }
  }
  async function enviar(op) {
    if (ocupado || !activo || errorLocal || !op) return
    const suc=sucursal()
    if (!suc || suc.id!==op.sucursalId || suc.empresaId!==op.empresaId) {
      mensaje('Selecciona la sucursal original de la operación.','error'); return
    }
    if (hayVentaPendiente() && !pendiente) {
      mensaje('Primero confirma la venta pendiente desde el módulo VENTAS.','error'); return
    }
    const recuperada=Boolean(pendiente)
    try { localStorage.setItem(clave(),JSON.stringify(op)); pendiente=op }
    catch { mensaje('No se pudo guardar la operación localmente. No se envió a la API.','error'); return }
    ocupado=true; mensaje('Procesando operación de caja…'); render()
    let expirada=false, exito=false
    try {
      const ruta=op.tipo==='abrir'?'cajas/abrir':'cajas/'+encodeURIComponent(op.id)+'/cerrar'
      const datos=op.tipo==='abrir'?{id:op.id,numeroCaja:op.numero,saldoInicial:op.importe}:{contado:op.importe}
      const respuesta=await api(ruta,{datos,sucursal:suc})
      if (!coincide(op,respuesta.sesion)) throw Error('Respuesta de confirmación no reconocida.')
      limpiarPendiente()
      arqueo=false
      el('saldoInicialCaja').value=''; el('efectivoContadoCaja').value=''
      mensaje(confirmacion(op,respuesta.sesion),'ok')
      exito=true
    } catch(e) {
      if (e.status===401) expirada=true
      const rechazo=[400,403,409].includes(e.status) && !/No se pudo confirmar|identificador ya se usó/i.test(e.message)
      if (!recuperada && rechazo) {
        try { limpiarPendiente(); mensaje(e.message,'error') }
        catch { mensaje('No se pudo limpiar la operación local. Verifica el resumen.','error') }
      } else {
        mensaje('No se pudo confirmar la operación. Mantén los datos y pulsa Actualizar o Reintentar confirmación. '+e.message,'error')
      }
    } finally {
      ocupado=false
      if (expirada) { sesionTerminada(); return }
      if (activo) {
        render()
        await cargar({conservarMensaje:!pendiente||exito})
      }
    }
  }
  function nuevaOperacion(tipo,importe,id) {
    const s=sucursal()
    if (!s||!listo||ocupado||pendiente||errorLocal||contexto().modo!=='real') return
    if (hayVentaPendiente()) { mensaje('Primero confirma la venta pendiente desde VENTAS.','error'); return }
    let op
    try { op={tipo,id:id||crypto.randomUUID(),numero,importe,sucursalId:s.id,empresaId:s.empresaId} }
    catch { mensaje('No se pudo generar el identificador de la operación.','error'); return }
    enviar(op)
  }
  el('abrirCajas').onclick=()=>{
    if (!contexto().modo) return
    reiniciar()
    detenerEscaneo()
    activo=true
    el('menuPrincipal').hidden=true
    el('inventario').hidden=true
    el('ventas').hidden=true
    el('cajasMovil').hidden=false
    avisoGeneral()
    window.scrollTo(0,0)
    const ctx=contexto()
    if (ctx.modo!=='real'||!ctx.cuenta) {
      el('sucursalCajas').replaceChildren(new Option('Disponible en modo real',''))
      mensaje('Para abrir, consultar o cerrar cajas, ingresa con una cuenta de SIVEN.')
      render(); return
    }
    el('sucursalCajas').replaceChildren(...ctx.sucursales.map(s=>new Option(s.etiqueta,s.id)))
    if (ctx.sucursales.some(s=>s.id===sucursalInicial())) el('sucursalCajas').value=sucursalInicial()
    restaurarPendiente()
    if (pendiente) {
      const original=ctx.sucursales.find(s=>s.id===pendiente.sucursalId && s.empresaId===pendiente.empresaId)
      if (!original) { errorLocal=true; mensaje('No tienes acceso a la sucursal de la operación pendiente. Consulta al encargado.','error'); render(); return }
      el('sucursalCajas').value=original.id
      numero=pendiente.numero
    }
    if (!sucursal()) { mensaje('No tienes sucursales activas disponibles.'); render(); return }
    cargar()
  }
  el('volverMenuCajas').onclick=()=>{
    if (ocupado) return
    reiniciar()
    el('menuPrincipal').hidden=false
    avisoGeneral()
    window.scrollTo(0,0)
  }
  el('sucursalCajas').onchange=()=>{
    if (pendiente||ocupado) return
    numero=1; arqueo=false; historial=false; limite=20
    el('saldoInicialCaja').value=''; el('efectivoContadoCaja').value=''
    sesiones=[]; resumenes=new Map()
    cargar()
  }
  el('actualizarCajas').onclick=()=>cargar()
  el('verHistorialCajas').onclick=()=>{
    if (!listo||ocupado) return
    historial=!historial
    render()
    if (historial) el('panelHistorialCajas').scrollIntoView({block:'start',behavior:'smooth'})
  }
  el('masHistorialCajas').onclick=()=>{limite+=20; renderHistorial()}
  el('formAbrirCaja').onsubmit=event=>{
    event.preventDefault()
    const n=leerImporte(el('saldoInicialCaja'))
    if (n===null||abierta()||!listo||ocupado||pendiente) return
    if (!esSupervisor(contexto().cuenta) && sesiones.some(s=>!s.cierre&&autoriza(s))) return
    if (window.confirm('¿Abrir Caja N.º '+numero+' con saldo inicial de '+bs(n)+'?')) nuevaOperacion('abrir',n)
  }
  el('mostrarArqueoCaja').onclick=()=>{
    if (!listo||ocupado||pendiente||!abierta()||!autoriza(abierta())||!resumenValido(resumen())) return
    arqueo=true; el('efectivoContadoCaja').value=''
    render(); el('efectivoContadoCaja').focus()
  }
  el('efectivoContadoCaja').oninput=actualizarDiferencia
  el('cancelarArqueoCaja').onclick=()=>{if(!ocupado&&!pendiente){arqueo=false;el('efectivoContadoCaja').value='';render()}}
  el('formCerrarCaja').onsubmit=event=>{
    event.preventDefault()
    const s=abierta(), r=resumen(), n=leerImporte(el('efectivoContadoCaja'))
    if (!arqueo||!listo||ocupado||pendiente||!s||!autoriza(s)||!resumenValido(r)||n===null) return
    const d=n-(s.saldoInicial+r.efectivo)
    const texto=d<0?'Faltante: '+bs(-d):d>0?'Sobrante: '+bs(d):'Sin diferencia'
    if (window.confirm('¿Cerrar Caja N.º '+numero+'?\nEfectivo contado: '+bs(n)+'\n'+texto+'\nEl servidor recalculará las ventas al cerrar.')) nuevaOperacion('cerrar',n,s.id)
  }
  el('reintentarCajas').onclick=()=>{if(pendiente&&!carga)enviar(pendiente)}
  return {reiniciar,enProceso,impideVentas}
}
