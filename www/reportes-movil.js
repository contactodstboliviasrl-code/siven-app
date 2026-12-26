// REPORTES: consulta de solo lectura a las rutas existentes de SIVEN.
const zona = 'America/La_Paz'
const fechaBolivia = new Intl.DateTimeFormat('en-CA', {timeZone:zona, year:'numeric', month:'2-digit', day:'2-digit'})
const formatoFecha = new Intl.DateTimeFormat('es-BO', {timeZone:zona, dateStyle:'short', timeStyle:'short'})
const moneda = new Intl.NumberFormat('es-BO',{minimumFractionDigits:2,maximumFractionDigits:2})
const cantidad = new Intl.NumberFormat('es-BO',{maximumFractionDigits:3})
const pago = {Efectivo:'efectivo', QR:'qr', Tarjeta:'tarjeta'}
const entero = n => Number.isSafeInteger(n) && n >= 0
const error = texto => {throw Error(texto)}
const suma = (a,b) => entero(a+b) ? a+b : error('Importes fuera del límite admitido.')
const bs = n => 'Bs '+moneda.format(n/100)
const fecha = v => formatoFecha.format(new Date(v))
const arreglo = (x,nombre) => Array.isArray(x) ? x : error('Respuesta inválida de '+nombre+'.')
export const supervisorReportes = c => Boolean(c?.propietario || ['ROOT','Administrador','Encargado'].includes(c?.perfil))
export function diaBolivia(valor = Date.now()) {
  if(valor===null||valor===undefined||valor==='')error('Hay una fecha inválida en los registros.')
  const d = new Date(valor)
  if (!Number.isFinite(d.getTime())) error('Hay una fecha inválida en los registros.')
  const p=Object.fromEntries(fechaBolivia.formatToParts(d).map(v=>[v.type,v.value]))
  return p.year+'-'+p.month+'-'+p.day
}
function fechaValida(d) {
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d+'T00:00:00Z')) &&
    new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d
}
function escala(n, factor) {
  const r=Math.round(n*factor)
  if(typeof n!=='number'||!Number.isSafeInteger(r)||Math.abs(n*factor-r)>1e-6) error('Cantidad o importe inválido en los registros.')
  return r
}
function importe(m) {
  const n=escala(-m.cantidad,1000), p=escala(m.precioVenta,100)
  if(n<=0||!entero(p))error('Venta con cantidad o precio inválido.')
  const v=Number((BigInt(n)*BigInt(p)+500n)/1000n)
  return entero(v)?v:error('Importe fuera del límite admitido.')
}
export function calcularVentas(movimientos, desde, hasta, medio='todos') {
  if(!fechaValida(desde)||!fechaValida(hasta)||desde>hasta) error('Selecciona un intervalo de fechas válido.')
  const grupos=new Map(), ids=new Set()
  for(const m of arreglo(movimientos,'inventario')) {
    if(!m.ventaId)continue
    const dia=diaBolivia(m.fecha)
    if(dia<desde||dia>hasta)continue
    if(!m.id||ids.has(m.id)||!Object.hasOwn(pago,m.medioPago)||!m.cajaId) error('Hay ventas duplicadas o incompletas. Revisa los registros.')
    ids.add(m.id)
    const g=grupos.get(m.ventaId)??{id:m.ventaId,fecha:m.fecha,medio:m.medioPago,cajaId:m.cajaId,numeroCaja:m.numeroCaja,total:0,lineas:[]}
    if(g.fecha!==m.fecha||g.medio!==m.medioPago||g.cajaId!==m.cajaId)error('Hay líneas de venta incoherentes.')
    const valor=importe(m)
    g.total=suma(g.total,valor)
    g.lineas.push({nombre:m.nombre||'Producto',cantidad:-m.cantidad,unidad:m.unidad,valor})
    grupos.set(m.ventaId,g)
  }
  const detalle=[...grupos.values()].filter(g=>medio==='todos'||g.medio===medio).sort((a,b)=>Date.parse(b.fecha)-Date.parse(a.fecha))
  const r={total:0,efectivo:0,qr:0,tarjeta:0,ventas:detalle.length,detalle}
  for(const g of r.detalle){r.total=suma(r.total,g.total);r[pago[g.medio]]=suma(r[pago[g.medio]],g.total)}
  return r
}
export function calcularCajas(sesiones, desde, hasta) {
  const r={abiertas:0,aperturas:0,cierres:0,faltantes:0,sobrantes:0,detalle:[]}
  const ids=new Set()
  for(const s of arreglo(sesiones,'cajas')){
    if(!s.id||ids.has(s.id))error('Hay sesiones de caja duplicadas o incompletas.')
    ids.add(s.id)
    const apertura=diaBolivia(s.apertura)
    if(apertura>=desde&&apertura<=hasta)r.aperturas++
    if(!s.cierre){r.abiertas++;continue}
    const dia=diaBolivia(s.cierre)
    if(dia<desde||dia>hasta)continue
    const x=s.resumen
    if(!x||![s.saldoInicial,s.contado,x.efectivo,x.qr,x.tarjeta,x.ventas].every(entero))error('Existe un cierre de caja sin importes válidos.')
    const esperado=suma(s.saldoInicial,x.efectivo), diferencia=s.contado-esperado
    const total=suma(suma(x.efectivo,x.qr),x.tarjeta)
    r.cierres++
    if(diferencia<0)r.faltantes=suma(r.faltantes,-diferencia)
    else r.sobrantes=suma(r.sobrantes,diferencia)
    r.detalle.push({numero:s.numeroCaja??1,apertura:s.apertura,cierre:s.cierre,saldo:s.saldoInicial,esperado,contado:s.contado,diferencia,total,...x})
  }
  r.detalle.sort((a,b)=>Date.parse(b.cierre)-Date.parse(a.cierre))
  return r
}
export function calcularInventario(productos,movimientos){
  const saldos=new Map(), ids=new Set()
  for(const m of arreglo(movimientos,'inventario')){
    if(!m.id||ids.has(m.id)||!m.productoId)error('Hay movimientos de inventario duplicados o incompletos.')
    ids.add(m.id)
    const n=(saldos.get(m.productoId)??0)+escala(m.cantidad,1000)
    if(!Number.isSafeInteger(n))error('Existencias fuera del límite admitido.')
    saldos.set(m.productoId,n)
  }
  const r={activos:0,agotados:0,bajos:0,disponibles:0,detalle:[]}
  for(const p of arreglo(productos,'productos')){
    if(!p.activo)continue
    const n=saldos.get(p.id)??0, minimo=escala(p.stockMinimo,1000)
    if(minimo<0)error('Stock mínimo inválido.')
    const estado=n<=0?'agotado':n<minimo?'bajo':'disponible'
    r.activos++
    if(estado==='agotado')r.agotados++;else if(estado==='bajo')r.bajos++;else r.disponibles++
    r.detalle.push({nombre:p.nombre,codigo:p.codigo,unidad:p.unidad,saldo:n/1000,minimo:minimo/1000,estado})
  }
  r.detalle.sort((a,b)=>['agotado','bajo','disponible'].indexOf(a.estado)-['agotado','bajo','disponible'].indexOf(b.estado)||String(a.nombre).localeCompare(String(b.nombre),'es'))
  return r
}
export function crearModuloReportes({el,api,contexto,sucursalInicial,detenerEscaneo,sesionTerminada,avisoGeneral}){
  let activo=false,tipo='resumen',version=0,resultado=null,limite=20
  const root=()=>el('resultadoReportes')
  const tabs=()=>[...el('tabsReportes').querySelectorAll('[data-reporte]')]
  const acceso=()=>contexto().modo==='real'&&supervisorReportes(contexto().cuenta)
  const sucursal=()=>contexto().sucursales.find(s=>s.id===el('sucursalReportes').value)
  function nodo(tag,texto,clase){const n=document.createElement(tag);if(texto!==undefined)n.textContent=String(texto);if(clase)n.className=clase;return n}
  function panel(titulo){const p=nodo('div',undefined,'panel rp-resultado');p.append(nodo('h2',titulo));root().append(p);return p}
  function nota(p,texto){p.append(nodo('p',texto,'rp-nota'))}
  function principal(p,titulo,valor){const n=nodo('div',undefined,'rp-principal');n.append(nodo('span',titulo),nodo('strong',valor));p.append(n)}
  function tarjetas(p,datos){const g=nodo('div',undefined,'rp-metricas');for(const [k,v] of datos){const n=nodo('div');n.append(nodo('span',k),nodo('strong',v));g.append(n)}p.append(g)}
  function detalle(p,datos){const dl=nodo('dl',undefined,'rp-detalle');for(const [k,v]of datos)dl.append(nodo('dt',k),nodo('dd',v));p.append(dl)}
  function mensaje(t='',tipo='info'){el('avisoReportes').textContent=t;el('avisoReportes').dataset.tipo=tipo}
  function limpiar(){version++;resultado=null;limite=20;root().replaceChildren();root().hidden=true;el('masReportes').hidden=true;el('consultarReportes').disabled=false}
  function reiniciar(){activo=false;limpiar();el('reportesMovil').hidden=true;el('sucursalReportes').replaceChildren();mensaje()}
  function actualizarAcceso(){el('abrirReportes').disabled=!acceso();el('abrirReportes').querySelector('small').textContent=acceso()?'Consultar indicadores':'Solo supervisores'}
  function rangoHoy(mes=false){const hoy=diaBolivia();el('desdeReportes').value=mes?hoy.slice(0,7)+'-01':hoy;el('hastaReportes').value=hoy}
  function ajustarTipo(n){tipo=n;for(const b of tabs())b.setAttribute('aria-pressed',String(b.dataset.reporte===tipo));const inv=tipo==='inventario';el('fechasReportes').hidden=inv;for(const id of ['desdeReportes','hastaReportes'])el(id).disabled=inv;el('filtroStockReportes').hidden=!inv;el('filtroPagoReportes').hidden=tipo!=='ventas'}
  function ventasVista(v,lista){
    const p=panel('Ventas del período')
    principal(p,'Total vendido',bs(v.total))
    tarjetas(p,[['Cantidad de ventas',v.ventas],['Promedio por venta',bs(v.ventas?Math.round(v.total/v.ventas):0)],['Efectivo',bs(v.efectivo)],['Pago QR',bs(v.qr)],['Tarjeta',bs(v.tarjeta)]])
    if(v.total>0){const g=nodo('div',undefined,'rp-barra');for(const [n,c]of [['efectivo','#024092'],['qr','#548bd4'],['tarjeta','#a8bfdc']]){if(v[n]>0){const b=nodo('span');b.style.width=(v[n]/v.total*100)+'%';b.style.background=c;g.append(b)}}g.setAttribute('aria-hidden','true');p.append(g);nota(p,[['efectivo','Efectivo'],['qr','QR'],['tarjeta','Tarjeta']].filter(([k])=>v[k]>0).map(([k,n])=>n+' '+Math.round(v[k]/v.total*100)+'%').join(' · '))}
    if(!lista)return
    const l=panel('Detalle de ventas')
    if(!v.detalle.length)nota(l,'No se registraron ventas en el período.')
    for(const x of v.detalle.slice(0,limite)){
      const d=nodo('details',undefined,'rp-fila'),s=nodo('summary',fecha(x.fecha)+' · '+x.medio+' · '+bs(x.total));d.append(s)
      nota(d,'N.º '+x.id+(x.numeroCaja?' · Caja '+x.numeroCaja:''))
      detalle(d,x.lineas.map(m=>[m.nombre+' × '+cantidad.format(m.cantidad)+' '+(m.unidad||''),bs(m.valor)]))
      l.append(d)
    }
    el('masReportes').hidden=v.detalle.length<=limite
  }
  function cajasVista(c,lista){
    const p=panel('Cajas y arqueos')
    tarjetas(p,[['Aperturas del período',c.aperturas],['Cierres del período',c.cierres],['Abiertas actualmente',c.abiertas],['Faltantes acumulados',bs(c.faltantes)],['Sobrantes acumulados',bs(c.sobrantes)]])
    nota(p,'Los cierres se agrupan por fecha de cierre. Las cajas abiertas muestran el estado actual.')
    if(!lista)return
    const l=panel('Detalle de cierres')
    if(!c.detalle.length)nota(l,'No hay cierres en el período.')
    for(const x of c.detalle.slice(0,limite)){
      const d=nodo('details',undefined,'rp-fila');d.append(nodo('summary','Caja '+x.numero+' · '+fecha(x.cierre)))
      nota(d,'Apertura: '+fecha(x.apertura))
      detalle(d,[['Saldo inicial',bs(x.saldo)],['Total vendido',bs(x.total)],['Ventas',x.ventas],['Efectivo vendido',bs(x.efectivo)],['QR',bs(x.qr)],['Tarjeta',bs(x.tarjeta)],['Efectivo esperado',bs(x.esperado)],['Efectivo contado',bs(x.contado)],[x.diferencia<0?'Faltante':x.diferencia>0?'Sobrante':'Sin diferencia',bs(Math.abs(x.diferencia))]])
      l.append(d)
    }
    el('masReportes').hidden=c.detalle.length<=limite
  }
  function inventarioVista(i,lista){
    const p=panel('Inventario actual');tarjetas(p,[['Productos activos',i.activos],['Disponibles',i.disponibles],['Stock bajo',i.bajos],['Agotados',i.agotados]])
    nota(p,'Existencias al momento de la consulta, no al cierre del período.')
    if(!lista)return
    const filtro=el('estadoStockReportes').value
    const datos=i.detalle.filter(x=>filtro==='todos'||x.estado===filtro)
    const l=panel('Existencias · '+datos.length+' productos')
    if(!datos.length)nota(l,'No se encontraron productos con ese estado.')
    for(const x of datos.slice(0,limite)){
      const fila=nodo('div',undefined,'rp-stock'), izq=nodo('div'),der=nodo('div')
      izq.append(nodo('strong',x.nombre),nodo('small',[x.codigo,'Mínimo: '+cantidad.format(x.minimo)].filter(Boolean).join(' · ')))
      der.append(nodo('strong',cantidad.format(x.saldo)+' '+x.unidad),nodo('small',{agotado:'Agotado',bajo:'Stock bajo',disponible:'Disponible'}[x.estado],'rp-'+x.estado))
      fila.append(izq,der);l.append(fila)
    }
    el('masReportes').hidden=datos.length<=limite
  }
  function render(){
    if(!resultado||!activo||!acceso())return
    root().replaceChildren();root().hidden=false
    const {v,c,i}=resultado
    if(tipo==='resumen'||tipo==='ventas')ventasVista(v,tipo==='ventas')
    if(tipo==='resumen'||tipo==='cajas')cajasVista(c,tipo==='cajas')
    if(tipo==='resumen'||tipo==='inventario')inventarioVista(i,tipo==='inventario')
  }
  async function consultar(){
    limpiar();if(!activo||!acceso())return
    const s=sucursal(), desde=el('desdeReportes').value,hasta=el('hastaReportes').value
    if(!s){mensaje('No hay una sucursal disponible.','error');return}
    if(tipo!=='inventario'&&(!fechaValida(desde)||!fechaValida(hasta)||desde>hasta)){mensaje('Selecciona fechas válidas. La fecha inicial no puede superar la final.','error');return}
    const vigente=version,t=tipo
    el('consultarReportes').disabled=true;mensaje('Consultando información del servidor…')
    try{
      const usaV=t==='resumen'||t==='ventas', usaC=t==='resumen'||t==='cajas', usaI=t==='resumen'||t==='inventario'
      const [m,c,p]=await Promise.all([usaV||usaI?api('inventario',{sucursal:s}):null,usaC?api('cajas',{sucursal:s}):null,usaI?api('productos',{sucursal:s}):null])
      if(vigente!==version||!activo||!acceso())return
      resultado={v:usaV?calcularVentas(m.movimientos,desde,hasta,t==='ventas'?el('medioPagoReportes').value:'todos'):null,c:usaC?calcularCajas(c.sesiones,desde,hasta):null,i:usaI?calcularInventario(p.productos,m.movimientos):null}
      render();mensaje('Actualizado: '+fecha(Date.now())+'.','ok')
    }catch(e){
      if(vigente!==version||!activo)return
      resultado=null;root().hidden=true
      if(e.status===401){sesionTerminada();return}
      mensaje(e.status===403?'No tienes autorización para consultar estos datos.':e.message||'No se pudo consultar el reporte.','error')
    }finally{if(vigente===version)el('consultarReportes').disabled=false}
  }
  el('abrirReportes').onclick=()=>{
    if(!acceso())return
    reiniciar();detenerEscaneo();activo=true
    el('menuPrincipal').hidden=true;el('inventario').hidden=true;el('ventas').hidden=true;el('cajasMovil').hidden=true;el('reportesMovil').hidden=false
    avisoGeneral();window.scrollTo(0,0)
    const lista=contexto().sucursales
    el('sucursalReportes').replaceChildren(...lista.map(s=>new Option(s.etiqueta,s.id)))
    if(lista.some(s=>s.id===sucursalInicial()))el('sucursalReportes').value=sucursalInicial()
    el('sucursalReportes').disabled=lista.length<2
    rangoHoy();ajustarTipo('resumen');el('estadoStockReportes').value='todos';el('medioPagoReportes').value='todos';consultar()
  }
  el('volverMenuReportes').onclick=()=>{reiniciar();el('menuPrincipal').hidden=false;avisoGeneral();window.scrollTo(0,0)}
  for(const b of tabs())b.onclick=()=>{ajustarTipo(b.dataset.reporte);consultar()}
  el('sucursalReportes').onchange=consultar
  for(const id of ['desdeReportes','hastaReportes'])el(id).oninput=()=>{limpiar();mensaje('Presiona Consultar reporte para aplicar las fechas.')}
  el('medioPagoReportes').onchange=consultar
  el('estadoStockReportes').onchange=()=>{limite=20;if(resultado)render();else consultar()}
  el('hoyReportes').onclick=()=>{rangoHoy();consultar()}
  el('mesReportes').onclick=()=>{rangoHoy(true);consultar()}
  el('filtrosReportes').onsubmit=e=>{e.preventDefault();consultar()}
  el('masReportes').onclick=()=>{limite+=20;render()}
  return {reiniciar,actualizarAcceso}
}
