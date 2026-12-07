/* Archi: funciones sin conexión, compartidas por interfaz y pruebas. */
(function(root){
'use strict';
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const cash=v=>'S/ '+Number(v).toFixed(2);
const states={pendiente:'Por confirmar',confirmado:'Confirmado',preparando:'En preparación',listo:'Listo para recoger',en_camino:'En camino',entregado:'Entregado',cancelado:'Cancelado'};
function intent(text){const q=norm(text);if(/factura|boleta|comprobante|recibo/.test(q))return 'receipt';if(/pedido|estado/.test(q))return 'orders';if(/horario|abren|cierran/.test(q))return 'hours';if(/direccion|ubicacion|contacto|telefono|local/.test(q))return 'contact';if(/delivery|domicilio|entrega|recojo/.test(q))return 'delivery';if(/pago|yape|efectivo|tarjeta/.test(q))return 'payment';return 'products';}
function answer(text,data){
 const kind=intent(text),s=data.settings||{},q=norm(text);
 if(kind==='hours')return s.hours?'Nuestro horario: '+s.hours:'El negocio todavía no registró su horario. Consulta con la pastelería.';
 if(kind==='contact')return [s.shop_address&&'Dirección: '+s.shop_address,s.phone&&'Teléfono: '+s.phone].filter(Boolean).join('\n')||'El negocio todavía no registró sus datos de contacto.';
 if(kind==='delivery')return s.delivery_enabled?'Hay entrega a domicilio. Costo configurado: '+cash(s.delivery_fee)+'. Agrega tu dirección en Perfil → Mis direcciones y selecciona entrega a domicilio al finalizar tu pedido. Consulta con el local si atiende tu zona.':'Actualmente está habilitado el recojo en tienda. La entrega a domicilio no está habilitada.';
 if(kind==='payment')return 'Puedes pagar en efectivo al recibir.'+(s.yape_number&&s.yape_owner?' También con Yape al '+s.yape_number+', a nombre de '+s.yape_owner+'.':' Yape todavía no está configurado por el negocio.')+' El administrador verifica el pago; el bot no cobra ni valida pagos.';
 if(kind==='orders'||kind==='receipt'){
  if(!data.userId)return 'Inicia sesión para consultar tus pedidos y sus comprobantes.';
  const list=(data.orders||[]).filter(o=>o.user_id===data.userId).slice(0,5);
  if(!list.length)return 'No tienes pedidos registrados.';
  return (kind==='receipt'?'Abre Mis pedidos → Ver detalle → Comprobante de demostración. Puedes imprimirlo o guardarlo como PDF. No tiene validez tributaria.\n\n':'Tus pedidos recientes:\n')+list.map(o=>'#A'+o.id+' · '+(states[o.status]||'Estado pendiente de consulta')+' · '+cash(o.total)+' · '+(o.paid?'pago validado':'pago por validar')).join('\n');
 }
 const words=q.split(/\s+/).filter(w=>w.length>2&&!['quiero','tienen','tienes','precio','precios','del','las','los','una','unos','unas','por','favor','ver','hay','cuanto','cuesta','comprar','catalogo','productos','mostrar','muestra','que'].includes(w));
 const list=(data.products||[]).filter(p=>p.active&&(words.length===0||words.some(w=>norm(p.name+' '+p.category).includes(w)))).slice(0,6);
 return list.length?'Productos del catálogo:\n'+list.map(p=>p.name+' · '+cash(p.price)).join('\n')+'\nAbre Productos para ver el detalle y agregar al carrito.':'No encuentro productos para esa consulta. Puedo ayudarte con productos, horarios, entrega, pagos y tus pedidos. No puedo confirmar ingredientes o alergias que no estén indicados en el catálogo.';
}
function receipt(o,s={},customer='Cliente del pedido'){
 if(!o||!Array.isArray(o.items)||!o.items.length)throw Error('El pedido no contiene productos.');
 const cents=v=>{const n=Number(v);if(!Number.isFinite(n)||n<0)throw Error('El pedido contiene importes inválidos.');return Math.round(n*100);};
 const subtotal=o.items.reduce((sum,i)=>{if(!Number.isInteger(Number(i.quantity))||Number(i.quantity)<1)throw Error('Cantidad inválida.');return sum+cents(i.price)*Number(i.quantity);},0),total=cents(o.total);
 const fee=o.delivery_fee==null?total-subtotal:cents(o.delivery_fee);
 if(fee<0||subtotal+fee!==total)throw Error('Los importes del pedido no coinciden. Revisa el pedido antes de imprimir.');
 const date=new Date(o.created_at);if(Number.isNaN(date.getTime()))throw Error('Fecha del pedido inválida.');
 return `<header><p>ARCHI · PASTELERÍA</p><h1>Comprobante de demostración</h1><strong class="ar-warning">SIN VALIDEZ TRIBUTARIA</strong><p>Referencia DEMO-A${escape(o.id)} · Pedido #A${escape(o.id)}</p></header><p>${escape(s.shop_address||'')}${s.phone?' · Tel. '+escape(s.phone):''}</p><p><b>Cliente:</b> ${escape(customer)}<br><b>Fecha del pedido:</b> ${escape(date.toLocaleString('es-PE',{timeZone:'America/Lima'}))}<br><b>Estado:</b> ${escape(states[o.status]||o.status)}<br><b>Pago:</b> ${o.paid?'Validado por la pastelería':'Pendiente de validación'}<br><b>Método:</b> ${escape(o.payment_method||'efectivo')}</p>${o.status==='cancelado'?'<p class="ar-warning">PEDIDO CANCELADO</p>':''}<p><b>Entrega:</b> ${o.delivery_mode==='delivery'?escape(o.delivery_address||'Dirección no registrada'):'Recojo en tienda'}</p><table><thead><tr><th>Producto</th><th>Cant.</th><th>Precio</th><th>Importe</th></tr></thead><tbody>${o.items.map(i=>`<tr><td>${escape(i.name)}</td><td>${escape(i.quantity)}</td><td>${cash(i.price)}</td><td>${cash(cents(i.price)*Number(i.quantity)/100)}</td></tr>`).join('')}</tbody></table><div class="ar-totals"><p>Productos: ${cash(subtotal/100)}</p><p>Entrega: ${cash(fee/100)}</p><h2>Total: ${cash(total/100)}</h2></div>${o.note?'<p>Nota: '+escape(o.note)+'</p>':''}<footer>Documento de demostración basado en el estado actual del pedido. No es una factura ni boleta electrónica y no acredita por sí solo el pago. No se envía a SUNAT.</footer>`;
}
const api={escape,norm,intent,answer,receipt};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ArchiAssistantCore=api;
})(typeof window!=='undefined'?window:globalThis);
