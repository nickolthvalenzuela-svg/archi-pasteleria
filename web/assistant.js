/* Complemento aditivo: requiere script.js y complete.js. No modifica pedidos. */
(function(){
'use strict';
const core=window.ArchiAssistantCore;
if(!core||typeof orderPage!=='function'||window.__archiAssistantInstalled)return;
window.__archiAssistantInstalled=true;
const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('assistant.css',document.currentScript.src).href;document.head.append(css);
const shell=document.createElement('aside');shell.id='archi-assistant';
shell.innerHTML=`<button id="ar-toggle" aria-expanded="false" aria-controls="ar-chat">✦ Ayuda Archi</button><section id="ar-chat" hidden role="dialog" aria-label="Asistente de Archi"><header><div><strong>Tu asistente Archi</strong><small>Productos, consultas y pedidos</small></div><button id="ar-close" aria-label="Cerrar asistente">×</button></header><div id="ar-messages" role="log" aria-live="polite" aria-relevant="additions"></div><div class="ar-suggestions">${['Productos','Horarios','Entrega','Pagos','Mis pedidos','Comprobante','Contacto'].map(v=>`<button data-ar-ask="${v}">${v}</button>`).join('')}</div><form id="ar-form"><label class="ar-sr" for="ar-input">Tu consulta</label><input id="ar-input" maxlength="250" placeholder="Ej. torta de mango" required autocomplete="off"><button type="submit">Enviar</button></form><p class="ar-hint">No escribas contraseñas ni datos de tarjetas.</p></section>`;
document.body.append(shell);
const get=id=>document.getElementById(id);let pending=false,identity=null,epoch=0,lastFocus=null;
function actor(){return (demo?'demo:':'real:')+(user?.id||'guest');}
function message(text,own=false){const p=document.createElement('p');p.className=own?'ar-message ar-own':'ar-message';p.textContent=text;get('ar-messages').append(p);p.scrollIntoView({block:'nearest'});}
function reset(){identity=actor();epoch++;get('ar-messages').replaceChildren();message('Hola, soy el asistente de Archi. Consulta productos, entrega, pagos y el estado de tus pedidos.'+(demo?' Estás en modo demostración; los datos son de ejemplo.':''));closeReceipt();}
function sync(){if(identity!==actor())reset();}
function toggle(open){sync();get('ar-chat').hidden=!open;get('ar-toggle').setAttribute('aria-expanded',String(open));if(open)get('ar-input').focus();else get('ar-toggle').focus();}
async function ask(text){
 sync();if(pending||!text.trim())return;pending=true;const token=epoch,who=actor(),uid=user?.id;
 get('ar-form').querySelector('button').disabled=true;message(text,true);get('ar-input').value='';
 try{
  const kind=core.intent(text);let data={userId:uid};
  if(kind==='orders'||kind==='receipt'){
   data.orders=!uid?[]:demo?orders:await run(db.from('orders').select('id,user_id,total,status,paid,created_at').eq('user_id',uid).order('created_at',{ascending:false}).limit(5));
  }else if(demo){data.settings=settings;data.products=products;}
  else{
   if(!db)throw Error('Sin conexión configurada');
   if(kind==='products')data.products=await run(db.from('products').select('id,name,category,price,active').eq('active',true).order('name'));
   else data.settings=await run(db.from('shop_settings').select('*').eq('id',1).single());
  }
  if(token===epoch&&who===actor())message(core.answer(text,data));
 }catch(err){if(token===epoch&&who===actor())message('No pude consultar los datos. Revisa tu conexión e inténtalo nuevamente. No se ha modificado ningún pedido.');}
 finally{pending=false;get('ar-form').querySelector('button').disabled=false;}
}
function closeReceipt(){const el=get('archi-receipt');if(!el)return;el.remove();document.body.classList.remove('ar-receipt-open');if(lastFocus?.isConnected)lastFocus.focus();}
async function openReceipt(id,button){
 sync();if(!user){toast('Inicia sesión para consultar el comprobante.');return;}
 const who=actor();button.disabled=true;
 try{
  const o=demo?orders.find(v=>String(v.id)===String(id)):await run(db.from('orders').select('*').eq('id',id).single());
  if(who!==actor())return;
  if(!o||(!admin&&o.user_id!==user.id))throw Error('No puedes consultar este pedido.');
  const shop=demo?settings:await run(db.from('shop_settings').select('*').eq('id',1).single());
  if(who!==actor())return;
  const html=core.receipt(o,shop,o.user_id===user.id?(profile.full_name||'Cliente del pedido'):'Cliente del pedido');
  closeReceipt();lastFocus=button;
  const dialog=document.createElement('dialog');dialog.id='archi-receipt';dialog.setAttribute('aria-label','Comprobante de demostración');
  dialog.dataset.orderId=String(o.id);
  const mailButton=!demo&&admin&&o.paid&&o.status!=='cancelado'?'<button id="ar-email" type="button">Enviar al correo del pedido</button>':'';
  dialog.innerHTML='<div class="ar-tools"><button id="ar-print" type="button">Imprimir / Guardar PDF</button>'+mailButton+'<button id="ar-receipt-close" type="button">Cerrar</button></div>'+(mailButton?'<p id="ar-email-status" role="status" aria-live="polite" style="padding:0 22px;font-size:13px;">El administrador enviará el resumen al correo indicado en el pedido (o al de la cuenta en pedidos anteriores).</p>':'')+'<article>'+html+'</article>';
  document.body.append(dialog);dialog.addEventListener('cancel',e=>{e.preventDefault();closeReceipt();});dialog.showModal();document.body.classList.add('ar-receipt-open');
 }catch(err){toast(err.message==='Los importes del pedido no coinciden. Revisa el pedido antes de imprimir.'?err.message:'No se pudo generar el comprobante. Revisa la conexión y los datos del pedido.');}
 finally{button.disabled=false;}
}
async function sendReceiptEmail(button,orderId){
 const dialog=get('archi-receipt');
 const status=button.closest('.order')?.querySelector('[data-ar-email-status]')||get('ar-email-status');
 const report=text=>{if(status)status.textContent=text;else toast(text);};
 if(!admin||demo||!user||!db){report('Esta función requiere una sesión real de administrador.');return;}
 const id=String(orderId||dialog?.dataset.orderId||'');
 if(!/^\d{1,18}$/.test(id)){report('No se pudo identificar el pedido.');return;}
 const selectedOrder=orders.find(o=>String(o.id)===id);
 if(selectedOrder&&(!selectedOrder.paid||selectedOrder.status==='cancelado')){
  report('Solo puedes enviar un comprobante cuando el pago está validado y el pedido no está cancelado.');return;
 }
 if(!confirm('¿Enviar el comprobante del pedido #A'+id+' al correo indicado en el pedido?'))return;
 button.disabled=true;
 const label=button.textContent;
 button.textContent='Enviando…';
 report('Solicitando el envío seguro del comprobante…');
 try{
  const {data,error}=await db.functions.invoke('enviar-comprobante-admin',{body:{order_id:id}});
  if(error){
   let detail=error.message||'No se pudo enviar el correo.';
   if(error.context?.json){try{const body=await error.context.json();detail=body.error||body.message||detail;}catch{}}
   throw Error(detail);
  }
  if(!data?.ok)throw Error(data?.error||'El servicio no confirmó la solicitud.');
  report('Resend aceptó el mensaje para el correo del cliente. Comprueba el estado de entrega en Resend.');
  toast('Solicitud de envío aceptada por el proveedor.');
 }catch(error){report('No se pudo enviar: '+(error.message||'Error de conexión'));}
 finally{button.disabled=false;button.textContent=label;}
}
function addButton(container,id){if(!container||container.querySelector('[data-ar-receipt]'))return;const b=document.createElement('button');b.type='button';b.className='ar-receipt-button';b.dataset.arReceipt=id;b.textContent='Comprobante de demostración';container.append(b);}
const previousOrderPage=orderPage;orderPage=function(id,received){previousOrderPage(id,received);addButton(document.querySelector('#workspace .confirmation'),id);};
const previousAdminPage=adminPage;
adminPage=async function(...args){
 await previousAdminPage(...args);
 if(!admin)return;
 document.querySelectorAll('[data-order]').forEach(select=>{
  const card=select.closest('.order'),id=select.dataset.order;
  if(!card)return;
  addButton(card,id);
  if(demo||card.querySelector('[data-ar-send]'))return;
  const o=orders.find(row=>String(row.id)===String(id));
  const disabled=!o||!o.paid||o.status==='cancelado';
  const button=document.createElement('button');
  button.type='button';button.className='ar-receipt-button';
  button.dataset.arSend=id;
  button.textContent='Enviar comprobante al cliente';
  button.disabled=disabled;
  if(disabled)button.title='Primero valida el pago. No se envían comprobantes de pedidos cancelados.';
  card.append(button);
  const feedback=document.createElement('p');feedback.dataset.arEmailStatus='';
  feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
  feedback.style.fontSize='13px';
  if(disabled)feedback.textContent='Valida el pago para habilitar el envío por correo.';
  card.append(feedback);
 });
};
const previousShow=show;show=function(id){previousShow(id);sync();};
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 const owned=shell.contains(b)||b.hasAttribute('data-ar-receipt')||b.hasAttribute('data-ar-send')||get('archi-receipt')?.contains(b);if(!owned)return;
 e.stopImmediatePropagation();
 if(b.id==='ar-toggle')toggle(get('ar-chat').hidden);
 else if(b.id==='ar-close')toggle(false);
 else if(b.dataset.arAsk)ask(b.dataset.arAsk);
 else if(b.dataset.arReceipt)openReceipt(b.dataset.arReceipt,b);
 else if(b.id==='ar-receipt-close')closeReceipt();
 else if(b.id==='ar-print')window.print();
 else if(b.id==='ar-email')sendReceiptEmail(b);
 else if(b.dataset.arSend)sendReceiptEmail(b,b.dataset.arSend);
},true);
document.addEventListener('submit',e=>{if(e.target.id!=='ar-form')return;e.preventDefault();e.stopImmediatePropagation();ask(get('ar-input').value);},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!get('ar-chat').hidden&&!get('archi-receipt'))toggle(false);});
reset();
})();
