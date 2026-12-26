// Productos e ingresos: API existente de SIVEN, sin cambios en base de datos.
const campos=['codigo','nombre','categoria','unidad','costo','precio','stockMinimo','activo','fotografia']
const moneda=new Intl.NumberFormat('es-BO',{minimumFractionDigits:2,maximumFractionDigits:2})
const cantidadFmt=new Intl.NumberFormat('es-BO',{maximumFractionDigits:3})
const fechaFmt=new Intl.DateTimeFormat('es-BO',{timeZone:'America/La_Paz',dateStyle:'short',timeStyle:'short'})
const bs=n=>'Bs '+moneda.format(n)
const fallo=m=>{throw Error(m)}
const idValido=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)
const fotoValida=x=>typeof x==='string'&&(x===''||(x.length<=2800000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(x)))
const tiene=(cuenta,modulo)=>Boolean(cuenta?.propietario||cuenta?.modulos?.includes(modulo))
export const puedeGestionarProductos=(cuenta)=>tiene(cuenta,'Productos')
export const puedeIngresarProductos=(cuenta)=>tiene(cuenta,'Inventario')
export function codigoInterno(id){if(!idValido(id))fallo('Identificador inválido.');return 'M-'+id.replace(/-/g,'').toUpperCase()}
function numero(v,escala,nombre,positivo=false){
  if((typeof v!=='number'&&typeof v!=='string')||String(v).trim()==='')fallo('Completa '+nombre+'.')
  const n=Number(v),r=Math.round(n*escala)
  if(!Number.isFinite(n)||!Number.isSafeInteger(r)||n<0||(positivo&&r<=0)||Math.abs(n*escala-r)>1e-6)fallo('Revisa '+nombre+'.')
  return r/escala
}
function texto(v,max,nombre,obligatorio=false){if(typeof v!=='string'||v.includes('\0')||v.trim().length>max||(obligatorio&&!v.trim()))fallo('Revisa '+nombre+'.');return v.trim()}
export function validarProducto(datos,id,anterior=null){
  if(!idValido(id))fallo('Identificador inválido.')
  const unidad=datos.unidad
  if(!['Unidad','Kilogramo'].includes(unidad)||(anterior&&anterior.unidad!==unidad))fallo('Unidad de medida inválida.')
  const fotografia=datos.fotografia??''
  if(!fotoValida(fotografia))fallo('La fotografía debe ser JPEG y estar dentro del tamaño admitido.')
  return {
    codigo:texto(datos.codigo,60,'el código')||(anterior?'':codigoInterno(id)),
    nombre:texto(datos.nombre,120,'el nombre',true),
    categoria:texto(datos.categoria,80,'la categoría'),
    unidad,
    costo:numero(datos.costo,100,'el precio de compra'),
    precio:numero(datos.precio,100,'el precio de venta',true),
    stockMinimo:numero(datos.stockMinimo,unidad==='Unidad'?1:1000,'el stock mínimo'),
    activo:anterior?anterior.activo:true,
    fotografia
  }
}
export function validarIngreso(p,c,referencia,id){
  if(!idValido(id)||!idValido(p?.id)||!p.activo||!['Unidad','Kilogramo'].includes(p.unidad))fallo('Selecciona un producto activo.')
  return {id,linea:{productoId:p.id,unidad:p.unidad,cantidad:numero(c,p.unidad==='Unidad'?1:1000,'la cantidad a ingresar',true)},referencia:texto(referencia,240,'la referencia',true)}
}
export function calcularSaldos(movimientos){
  if(!Array.isArray(movimientos))fallo('Respuesta de inventario inválida.')
  const saldos=new Map(),ids=new Set()
  for(const m of movimientos){
    const n=Math.round(m.cantidad*1000)
    if(!m.id||ids.has(m.id)||!m.productoId||typeof m.cantidad!=='number'||!Number.isSafeInteger(n)||Math.abs(m.cantidad*1000-n)>1e-6)fallo('Existen movimientos inválidos.')
    ids.add(m.id)
    const total=(saldos.get(m.productoId)??0)+n
    if(!Number.isSafeInteger(total))fallo('Existencias fuera de límite.')
    saldos.set(m.productoId,total)
  }
  return saldos
}
const equivalentes=(p,d)=>Boolean(p&&campos.every(k=>k==='fotografia'?(p[k]??'')===d[k]:p[k]===d[k]))
const normalizar=x=>String(x??'').toLocaleLowerCase().trim()
const nodo=(tag,contenido,clase)=>{const e=document.createElement(tag);if(contenido!==undefined)e.textContent=String(contenido);if(clase)e.className=clase;return e}
async function convertirFoto(file){
  if(!file||!file.type.startsWith('image/')||file.size>15*1024*1024)fallo('Selecciona una imagen de hasta 15 MB.')
  const url=URL.createObjectURL(file)
  try{
    const img=new Image()
    await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('No se pudo abrir la imagen.'));img.src=url})
    const factor=Math.min(1,1000/Math.max(img.naturalWidth,img.naturalHeight))
    const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*factor));c.height=Math.max(1,Math.round(img.naturalHeight*factor))
    const ctx=c.getContext('2d');if(!ctx)fallo('No se pudo preparar la fotografía.')
    ctx.fillStyle='#ffffff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height)
    const foto=c.toDataURL('image/jpeg',.78)
    if(!fotoValida(foto)||foto.length>1400000)fallo('La fotografía no pudo reducirse. Selecciona una imagen más pequeña.')
    return foto
  }finally{URL.revokeObjectURL(url)}
}
export function crearModuloProductos({el,api,contexto,sucursalInicial,detenerEscaneo,sesionTerminada,avisoGeneral}){
  let abierto=false,ocupado=false,cargando=false,version=0,versionFoto=0,procesandoFoto=false
  let lista=[],saldos=new Map(),seleccion=null,borrador=null,limite=25,pendiente=null,errorPendiente=false,foto='',cargado=false
  let flujo=null,lectorVersion=0,escaneando=false
  const cuenta=()=>contexto().cuenta
  const acceso=()=>contexto().modo==='real'&&puedeGestionarProductos(cuenta())
  const ingresoPermitido=()=>acceso()&&puedeIngresarProductos(cuenta())
  const sucursal=()=>contexto().sucursales.find(s=>s.id===el('sucursalProductos').value)
  const clave=()=> 'siven.productos.pendiente.v1.'+cuenta()?.id+'.'+sucursal()?.id
  const producto=()=>lista.find(p=>p.id===seleccion)
  const saldo=p=>(saldos.get(p.id)??0)/1000
  const mostrarMensaje=(m='',tipo='')=>{el('avisoProductos').textContent=m;el('avisoProductos').dataset.tipo=tipo;avisoGeneral(tipo==='error'?m:'')}
  const subir=()=>window.scrollTo(0,0)
  function enfocar(id){el(id).scrollIntoView?.({block:'start',behavior:'smooth'})}
  function controles(){
    const bloqueado=ocupado||cargando||procesandoFoto,conPendiente=Boolean(pendiente||errorPendiente), formulario=Boolean(borrador)||!el('formIngresoProducto').hidden
    el('volverMenuProductos').disabled=ocupado
    el('sucursalProductos').disabled=ocupado||formulario||contexto().sucursales.length<2
    el('nuevoProducto').disabled=bloqueado||formulario||conPendiente||!cargado
    el('actualizarProductos').disabled=ocupado||cargando
    el('buscarProductos').disabled=ocupado||formulario
    el('escanearBuscarProducto').disabled=ocupado||formulario||escaneando
    el('escanearCodigoProducto').disabled=bloqueado||escaneando||conPendiente
    el('editarProducto').disabled=bloqueado||formulario||conPendiente||!cargado
    el('abrirIngresoProducto').disabled=bloqueado||formulario||conPendiente||!ingresoPermitido()||!producto()?.activo
    el('guardarProducto').disabled=bloqueado||conPendiente
    el('guardarIngresoProducto').disabled=bloqueado||conPendiente||!ingresoPermitido()
    el('reintentarProducto').disabled=ocupado||cargando||!pendiente
    for(const id of ['nombreProducto','codigoProducto','categoriaProducto','costoProducto','precioProducto','minimoProducto','fotoProducto','fotoCamaraProducto','quitarFotoProducto','generarCodigoProducto','cantidadIngresoProducto','motivoIngresoProducto'])el(id).disabled=ocupado||conPendiente
    el('unidadProducto').disabled=ocupado||conPendiente||Boolean(borrador?.anterior)
    for(const id of ['cancelarProducto','cancelarIngresoProducto','cerrarFichaProducto'])el(id).disabled=ocupado
  }
  function detenerLector(){
    lectorVersion++;escaneando=false
    if(flujo){flujo.getTracks().forEach(t=>t.stop());flujo=null}
    el('camaraProductos').srcObject=null;el('lectorProductos').hidden=true
    controles()
  }
  function cerrarEditor(){
    detenerLector();versionFoto++;procesandoFoto=false;borrador=null;foto=''
    el('fotoProducto').value='';el('fotoCamaraProducto').value='';el('vistaFotoProducto').removeAttribute('src');el('vistaFotoProducto').hidden=true
    el('editorProducto').hidden=true;controles()
  }
  function reiniciar(){
    abierto=false;version++;ocupado=false;cargando=false;cargado=false
    cerrarEditor();lista=[];saldos=new Map();seleccion=null;pendiente=null;errorPendiente=false
    el('productosMovil').hidden=true;el('fichaProducto').hidden=true;el('pendienteProducto').hidden=true;el('formIngresoProducto').hidden=true
    el('listaProductos').replaceChildren();el('datosFichaProducto').replaceChildren();el('historialProducto').replaceChildren()
    el('avisoProductos').textContent='';el('detallePendienteProducto').textContent='';controles()
  }
  function actualizarAcceso(){el('abrirProductos').disabled=!acceso()}
  function pintarPendiente(){
    el('pendienteProducto').hidden=!pendiente&&!errorPendiente
    el('detallePendienteProducto').textContent=errorPendiente?'No se pudo recuperar la operación guardada. No registres otra hasta revisar el almacenamiento con el administrador.':pendiente?((pendiente.tipo==='entrada'?'Ingreso: ':'Producto: ')+pendiente.nombre+' · '+sucursal()?.etiqueta):''
    controles()
  }
  function recuperarPendiente(){
    pendiente=null;errorPendiente=false
    try{
      const raw=localStorage.getItem(clave())
      if(raw){
        const p=JSON.parse(raw)
        if(p.cuentaId!==cuenta().id||p.sucursalId!==sucursal().id||p.empresaId!==sucursal().empresaId||!['alta','edicion','entrada'].includes(p.tipo)||!idValido(p.id)||!p.datos||typeof p.nombre!=='string')fallo('Operación pendiente inválida.')
        if(p.tipo==='entrada'){
          if(p.datos.id!==p.id||!idValido(p.datos.linea?.productoId)||!['Unidad','Kilogramo'].includes(p.datos.linea?.unidad))fallo('Ingreso pendiente inválido.')
        }else if(p.tipo==='alta'?p.datos.id!==p.id:!Number.isInteger(p.datos.revision))fallo('Registro pendiente inválido.')
        pendiente=p
      }
    }catch{errorPendiente=true}
    pintarPendiente()
  }
  function limpiarPendiente(){
    localStorage.removeItem(clave())
    pendiente=null;pintarPendiente()
  }
  function conservar(op){
    // Persistir antes de la solicitud: mismo ID y contenido si se pierde la respuesta.
    const p={...op,cuentaId:cuenta().id,sucursalId:sucursal().id,empresaId:sucursal().empresaId}
    try{localStorage.setItem(clave(),JSON.stringify(p))}catch{fallo('No se pudo conservar la operación en el dispositivo. No se envió al servidor.')}
    pendiente=p;pintarPendiente();return p
  }
  function listar(){
    const q=normalizar(el('buscarProductos').value)
    const encontrados=lista.filter(p=>normalizar(p.nombre).includes(q)||normalizar(p.codigo).includes(q))
    el('tituloListadoProductos').textContent=cargado?'Catálogo · '+encontrados.length+' productos':'Catálogo'
    const filas=encontrados.slice(0,limite).map(p=>{
      const b=nodo('button',undefined,'pd-fila');b.type='button'
      const a=nodo('div'),d=nodo('div')
      a.append(nodo('strong',p.nombre),nodo('small',[p.codigo,p.categoria,p.activo?'':'Inactivo'].filter(Boolean).join(' · ')))
      d.append(nodo('strong',bs(p.precio)),nodo('small',cantidadFmt.format(saldo(p))+' '+p.unidad))
      b.append(a,d);b.disabled=ocupado;b.onclick=()=>abrirFicha(p.id);return b
    })
    el('listaProductos').replaceChildren(...(filas.length?filas:[nodo('p',cargado?'No se encontraron productos.':cargando?'Consultando catálogo…':'Actualiza el catálogo.','pd-nota')]))
    el('masProductos').hidden=encontrados.length<=limite
  }
  function renderFoto(){
    const img=el('vistaFotoProducto');img.hidden=!foto;el('sinFotoProducto').hidden=Boolean(foto)
    if(foto)img.src=foto;else img.removeAttribute('src')
  }
  function margen(){
    const costo=Number(el('costoProducto').value),precio=Number(el('precioProducto').value)
    el('margenProducto').textContent=precio>0&&Number.isFinite(costo)&&costo>=0&&el('costoProducto').value!==''?'Utilidad bruta unitaria: '+bs(precio-costo)+' · Margen bruto: '+moneda.format((precio-costo)/precio*100)+' %':'Introduce el costo y el precio de venta.'
  }
  function abrirFicha(id){
    if(ocupado||!cargado)return
    const p=lista.find(x=>x.id===id);if(!p)return
    cerrarEditor();seleccion=id;el('formIngresoProducto').hidden=true;el('listadoProductos').hidden=true;el('fichaProducto').hidden=false
    pintarFicha();enfocar('fichaProducto')
  }
  function pintarFicha(){
    const p=producto();if(!p)return
    el('nombreFichaProducto').textContent=p.nombre
    const contenidos=nodo('div')
    if(fotoValida(p.fotografia??'')&&p.fotografia){const img=nodo('img');img.src=p.fotografia;img.alt='Fotografía del producto';img.style.width='100%';img.style.maxHeight='170px';img.style.objectFit='contain';contenidos.append(img)}
    contenidos.append(nodo('p',[p.codigo,p.categoria,p.activo?'Activo':'Inactivo'].filter(Boolean).join(' · '),'pd-nota'))
    const d=nodo('div',undefined,'pd-datos')
    for(const [k,v] of [['Precio de venta',bs(p.precio)],['Precio de compra',bs(p.costo)],['Existencias',cantidadFmt.format(saldo(p))+' '+p.unidad],['Stock mínimo',cantidadFmt.format(p.stockMinimo)+' '+p.unidad]]){const t=nodo('div');t.append(nodo('small',k),nodo('strong',v));d.append(t)}
    contenidos.append(d);el('datosFichaProducto').replaceChildren(contenidos)
    const hist=Array.isArray(p.historial)?[...p.historial].reverse():[]
    const h=hist.slice(0,50).map(x=>{
      const d=nodo('div',undefined,'pd-evento'),dt=new Date(x.fecha),quien=typeof x.responsable==='string'?x.responsable:x.cuentaResponsable?.nombre??'Responsable no disponible'
      d.append(nodo('strong',x.accion??'Cambio'),nodo('small',(Number.isFinite(dt.getTime())?fechaFmt.format(dt):'Fecha no disponible')+' · '+quien))
      for(const [k,label]of [['precio','Precio de venta'],['costo','Precio de compra']]){
        const antes=x.anterior?.[k],despues=x.datos?.[k]
        if(typeof despues==='number'&&antes!==despues)d.append(nodo('span',label+': '+(typeof antes==='number'?bs(antes)+' → ':'')+bs(despues)))
      }
      if(Array.isArray(x.campos))d.append(nodo('small','Campos: '+x.campos.map(k=>({codigo:'Código',nombre:'Nombre',categoria:'Categoría',unidad:'Unidad',costo:'Costo',precio:'Precio',stockMinimo:'Stock mínimo',activo:'Estado',fotografia:'Foto'}[k]??k)).join(', ')))
      return d
    })
    if(hist.length>50)h.push(nodo('p','Se muestran los últimos 50 cambios.','pd-nota'))
    el('historialProducto').replaceChildren(...(h.length?h:[nodo('p','No hay cambios registrados.','pd-nota')]))
    el('abrirIngresoProducto').hidden=!ingresoPermitido()||!p.activo
    controles()
  }
  function abrirEditor(p=null){
    if(ocupado||pendiente||errorPendiente||!cargado||!acceso())return
    cerrarEditor();seleccion=p?.id??null
    borrador={id:p?.id??crypto.randomUUID(),anterior:p}
    el('fichaProducto').hidden=true;el('formIngresoProducto').hidden=true;el('listadoProductos').hidden=true;el('editorProducto').hidden=false
    el('tituloEditorProducto').textContent=p?'Modificar producto':'Registrar producto'
    el('nombreProducto').value=p?.nombre??'';el('codigoProducto').value=p?.codigo??''
    el('categoriaProducto').value=p?.categoria??'';el('unidadProducto').value=p?.unidad??'Unidad'
    el('costoProducto').value=String(p?.costo??0);el('precioProducto').value=p?String(p.precio):''
    el('minimoProducto').value=String(p?.stockMinimo??0)
    foto=p?.fotografia??'';if(!fotoValida(foto)){borrador=null;el('editorProducto').hidden=true;el('listadoProductos').hidden=false;mostrarMensaje('Fotografía existente inválida. Revisa el catálogo central.','error');return}
    el('precioAnteriorProducto').hidden=!p
    el('precioAnteriorProducto').textContent=p?'Precio vigente: '+bs(p.precio):''
    ajustarUnidad();renderFoto();margen();controles();enfocar('editorProducto')
  }
  function ajustarUnidad(){el('minimoProducto').step=el('unidadProducto').value==='Unidad'?'1':'0.001'}
  function volverLista(){cerrarEditor();el('fichaProducto').hidden=true;el('formIngresoProducto').hidden=true;el('listadoProductos').hidden=false;seleccion=null;listar();controles();enfocar('listadoProductos')}
  async function actualizar(id=null,exito='',tipo='ok'){
    if(!abierto||!acceso()||!sucursal())return
    const s=sucursal(),v=++version
    cargando=true;cargado=false;controles();mostrarMensaje('Consultando productos y existencias…')
    lista=[];saldos=new Map();listar()
    try{
      const [p,m]=await Promise.all([api('productos',{sucursal:s}),api('inventario',{sucursal:s})])
      if(v!==version||!abierto)return
      if(!Array.isArray(p.productos))fallo('Respuesta del catálogo inválida.')
      const ids=new Set()
      for(const x of p.productos){if(!idValido(x.id)||ids.has(x.id)||typeof x.nombre!=='string'||typeof x.precio!=='number'||typeof x.costo!=='number'||!Number.isInteger(x.revision))fallo('Datos del catálogo inválidos.');ids.add(x.id)}
      lista=p.productos;saldos=calcularSaldos(m.movimientos);cargado=true;limite=25
      const categorias=[...new Set(lista.map(p=>p.categoria).filter(Boolean))]
      el('categoriasProductos').replaceChildren(...categorias.map(v=>{const o=nodo('option');o.value=v;return o}))
      listar()
      if(id&&lista.some(x=>x.id===id)){seleccion=id;el('fichaProducto').hidden=false;el('listadoProductos').hidden=true;pintarFicha()}
      mostrarMensaje(exito||'Catálogo actualizado.',tipo)
    }catch(e){
      if(v!==version||!abierto)return
      if(e.status===401){sesionTerminada();return}
      mostrarMensaje((exito?exito+' ':'')+(e.message||'No se pudo actualizar el catálogo.'),'error')
      el('fichaProducto').hidden=true;el('listadoProductos').hidden=false
    }finally{if(v===version){cargando=false;controles()}}
  }
  async function ejecutar(op,reintento=false){
    if(ocupado||!abierto||!acceso()||!sucursal()||(op.tipo==='entrada'&&!ingresoPermitido()))return
    const s=sucursal(),v=version
    ocupado=true;detenerLector();controles();mostrarMensaje('Guardando en SIVEN…')
    let confirmado=false,id=op.tipo==='entrada'?op.datos.linea.productoId:op.id,exito='',tipo='ok'
    try{
      if(reintento&&op.tipo!=='entrada'){
        const cat=await api('productos',{sucursal:s})
        const p=cat.productos.find(x=>x.id===op.id)
        if(equivalentes(p,op.datos.datos))confirmado=true
        else if((op.tipo==='alta'&&p)||(op.tipo==='edicion'&&(!p||p.revision!==op.datos.revision))){
          // Nunca sobrescribir una revisión que cambió mientras la respuesta estaba perdida.
          limpiarPendiente();cerrarEditor();el('formIngresoProducto').hidden=true
          exito='El producto cambió. Revisa su historial antes de aplicar otro cambio.';tipo='error'
          return
        }
      }
      if(!confirmado){
        const r=op.tipo==='entrada'?await api('inventario/entradas',{sucursal:s,datos:op.datos}):await api(op.tipo==='alta'?'productos':'productos/'+encodeURIComponent(op.id),{sucursal:s,datos:op.datos,metodo:op.tipo==='alta'?'POST':'PUT'})
        if(op.tipo==='entrada'?r.operacionId!==op.id:!equivalentes(r.producto,op.datos.datos)||r.producto.id!==op.id)fallo('No se pudo comprobar la respuesta del servidor.')
        confirmado=true
      }
      limpiarPendiente();cerrarEditor();el('formIngresoProducto').hidden=true
      exito=op.tipo==='entrada'?'Ingreso registrado correctamente.':op.tipo==='alta'?'Producto registrado correctamente. Registra sus existencias mediante un ingreso.':'Producto actualizado correctamente.'
    }catch(e){
      if(e.status===401){sesionTerminada();return}
      // Una respuesta explícita 4xx de la primera solicitud permite corregir el formulario.
      // Si el resultado anterior fue incierto, conservar el mismo ID y no crear otra operación.
      if(!reintento&&[400,403,404,409,413,422].includes(e.status)){
        try{limpiarPendiente()}catch{errorPendiente=true}
        mostrarMensaje(e.message,'error')
      }else{mostrarMensaje((e.message||'Conexión interrumpida.')+' Operación pendiente: verifica y reintenta sin crear otra.','error');enfocar('pendienteProducto')}
    }finally{
      if(v===version&&abierto){
        ocupado=false;controles()
        if(exito){await actualizar(id,exito,tipo);if(producto())enfocar('fichaProducto')}
      }
    }
  }
  async function guardarNuevo(e){
    e.preventDefault();if(ocupado||pendiente||errorPendiente||!borrador||!cargado||procesandoFoto)return
    try{
      const b=borrador,datos=validarProducto({nombre:el('nombreProducto').value,codigo:el('codigoProducto').value,categoria:el('categoriaProducto').value,unidad:el('unidadProducto').value,costo:el('costoProducto').value,precio:el('precioProducto').value,stockMinimo:el('minimoProducto').value,fotografia:foto},b.id,b.anterior)
      el('codigoProducto').value=datos.codigo
      if(datos.codigo&&lista.some(p=>p.id!==b.id&&normalizar(p.codigo)===normalizar(datos.codigo)))fallo('Ya existe un producto con ese código.')
      if(b.anterior&&equivalentes(b.anterior,datos))fallo('No hay cambios para guardar.')
      const op={tipo:b.anterior?'edicion':'alta',id:b.id,nombre:datos.nombre,datos:b.anterior?{revision:b.anterior.revision,datos}:{id:b.id,datos}}
      if(!window.confirm((b.anterior?'Guardar cambios en ':'Registrar ')+datos.nombre+' en '+sucursal().etiqueta+'? Precio de venta: '+bs(datos.precio)))return
      await ejecutar(conservar(op))
    }catch(e){mostrarMensaje(e.message||'No se pudo preparar el guardado.','error')}
  }
  function abrirIngreso(){
    const p=producto();if(!p?.activo||!ingresoPermitido()||pendiente||errorPendiente||ocupado)return
    el('formIngresoProducto').hidden=false;el('saldoIngresoProducto').textContent='Existencias actuales: '+cantidadFmt.format(saldo(p))+' '+p.unidad
    const q=el('cantidadIngresoProducto');q.value='';q.step=p.unidad==='Unidad'?'1':'0.001';q.min=q.step
    el('motivoIngresoProducto').value=saldo(p)===0?'Stock inicial':'';controles();enfocar('formIngresoProducto')
  }
  async function guardarIngreso(e){
    e.preventDefault();if(ocupado||pendiente||errorPendiente||!ingresoPermitido()||!producto())return
    try{
      const p=producto(),datos=validarIngreso(p,el('cantidadIngresoProducto').value,el('motivoIngresoProducto').value,crypto.randomUUID())
      if(!window.confirm('Ingresar '+cantidadFmt.format(datos.linea.cantidad)+' '+p.unidad+' de '+p.nombre+' en '+sucursal().etiqueta+'?'))return
      await ejecutar(conservar({tipo:'entrada',id:datos.id,nombre:p.nombre,datos}))
    }catch(e){mostrarMensaje(e.message,'error')}
  }
  async function escanear(destino){
    if(escaneando||ocupado||!abierto||(destino==='codigo'&&(!borrador||pendiente)))return
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia||!('BarcodeDetector' in window)){mostrarMensaje('El lector requiere HTTPS y una cámara compatible. También puedes escribir el código.','error');return}
    const v=++lectorVersion;escaneando=true;controles()
    const lector=el('lectorProductos'),video=el('camaraProductos')
    const ancla=el(destino==='codigo'?'escanearCodigoProducto':'escanearBuscarProducto');(destino==='codigo'?ancla.parentElement:ancla).insertAdjacentElement('afterend',lector)
    try{
      const detector=new BarcodeDetector(),f=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false})
      if(v!==lectorVersion||!abierto){f.getTracks().forEach(t=>t.stop());return}
      flujo=f;video.srcObject=f;lector.hidden=false;await video.play()
      while(v===lectorVersion&&escaneando){
        const a=await detector.detect(video);if(v!==lectorVersion)break
        if(a.length){
          const codigo=String(a[0].rawValue).trim();detenerLector()
          if(codigo.length>60){mostrarMensaje('Código demasiado largo. Escríbelo manualmente.','error');return}
          if(destino==='codigo'&&borrador)el('codigoProducto').value=codigo
          else{el('buscarProductos').value=codigo;volverLista();limite=25;listar()}
          mostrarMensaje('Código leído: '+codigo,'ok');return
        }
        await new Promise(r=>setTimeout(r,200))
      }
    }catch(e){if(v===lectorVersion){detenerLector();mostrarMensaje('No se pudo usar la cámara. Escribe el código manualmente.','error')}}
  }
  el('abrirProductos').onclick=()=>{
    if(!acceso())return
    reiniciar();detenerEscaneo();abierto=true
    el('menuPrincipal').hidden=true;el('productosMovil').hidden=false;el('listadoProductos').hidden=false;el('buscarProductos').value=''
    const ss=contexto().sucursales;el('sucursalProductos').replaceChildren(...ss.map(s=>new Option(s.etiqueta,s.id)))
    if(ss.some(s=>s.id===sucursalInicial()))el('sucursalProductos').value=sucursalInicial()
    avisoGeneral();subir();if(!sucursal()){mostrarMensaje('No hay sucursales disponibles.','error');controles();return}
    recuperarPendiente();actualizar()
  }
  el('volverMenuProductos').onclick=()=>{if(ocupado)return;if((borrador||!el('formIngresoProducto').hidden)&&!window.confirm('¿Salir sin guardar el formulario?'))return;reiniciar();el('menuPrincipal').hidden=false;avisoGeneral();subir()}
  el('sucursalProductos').onchange=()=>{if(ocupado)return;volverLista();cargado=false;seleccion=null;el('buscarProductos').value='';recuperarPendiente();actualizar()}
  el('actualizarProductos').onclick=()=>{if(ocupado)return;if((borrador||!el('formIngresoProducto').hidden)&&!window.confirm('¿Descartar los cambios del formulario y actualizar?'))return;volverLista();recuperarPendiente();actualizar()}
  el('buscarProductos').oninput=()=>{if(ocupado)return;if(borrador||!el('formIngresoProducto').hidden)return;volverLista();limite=25;listar()}
  el('masProductos').onclick=()=>{limite+=25;listar()}
  el('nuevoProducto').onclick=()=>abrirEditor()
  el('editarProducto').onclick=()=>{const p=producto();if(p)abrirEditor(p)}
  el('cancelarProducto').onclick=()=>{if(ocupado)return;const id=borrador?.anterior?.id;cerrarEditor();if(id)abrirFicha(id);else volverLista()}
  el('cerrarFichaProducto').onclick=()=>{if(!ocupado)volverLista()}
  el('unidadProducto').onchange=ajustarUnidad
  el('costoProducto').oninput=el('precioProducto').oninput=margen
  el('generarCodigoProducto').onclick=()=>{if(borrador&&!ocupado&&!pendiente)el('codigoProducto').value=codigoInterno(borrador.id)}
  const seleccionarFoto=async(e)=>{
    if(!borrador||ocupado||pendiente)return
    const file=e.target.files?.[0];if(!file)return
    const v=++versionFoto;procesandoFoto=true;controles()
    try{const f=await convertirFoto(file);if(v===versionFoto&&borrador){foto=f;renderFoto()}}catch(e){if(v===versionFoto)mostrarMensaje(e.message,'error')}finally{if(v===versionFoto){procesandoFoto=false;controles()}}
  }
  el('fotoProducto').onchange=el('fotoCamaraProducto').onchange=seleccionarFoto
  el('quitarFotoProducto').onclick=()=>{if(ocupado||pendiente)return;versionFoto++;procesandoFoto=false;foto='';el('fotoProducto').value='';el('fotoCamaraProducto').value='';renderFoto();controles()}
  el('formProducto').onsubmit=guardarNuevo
  el('abrirIngresoProducto').onclick=abrirIngreso
  el('cancelarIngresoProducto').onclick=()=>{if(!ocupado){el('formIngresoProducto').hidden=true;controles()}}
  el('formIngresoProducto').onsubmit=guardarIngreso
  el('reintentarProducto').onclick=()=>{if(pendiente&&!ocupado)ejecutar(pendiente,true)}
  el('escanearCodigoProducto').onclick=()=>escanear('codigo')
  el('escanearBuscarProducto').onclick=()=>{if(borrador)return;escanear('buscar')}
  el('cancelarLectorProductos').onclick=detenerLector
  window.addEventListener('pagehide',detenerLector)
  return {reiniciar,actualizarAcceso,enProceso:()=>ocupado}
}
