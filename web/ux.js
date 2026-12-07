/* Archi UX extension. Load AFTER complete.js. Does not replace existing checkout or admin logic. */
(() => {
  'use strict';
  const tasks = {catalogo:'Encontrar un producto',carrito:'Editar el carrito',checkout:'Enviar un pedido',pedidos:'Consultar un pedido',perfil:'Actualizar mi perfil'};
  const escapeText = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const originalProfile = profilePage;
  const originalAdmin = adminPage;
  const originalCheckout = checkoutPage;
  const originalOrderPage = orderPage;
  const originalSubmit = submitOrder;

  function addToolbar(){
    const links = document.querySelector('.profile-links');
    if (links && !links.querySelector('[data-go="UX"]')) {
      links.insertAdjacentHTML('beforeend','<button class="account-row" type="button" data-go="UX"><span class="round-icon">?</span><strong>Evaluar mi experiencia</strong><span>›</span></button>');
    }
  }
  profilePage = async function(...args){await originalProfile(...args);addToolbar();};
  adminPage = async function(...args){await originalAdmin(...args);
    const h=document.querySelector('#workspace h1');
    if(h && !document.getElementById('uxAdminLink'))h.insertAdjacentHTML('afterend','<div class="ux-tools"><button id="uxAdminLink" class="ux-link" type="button" data-go="UX Reporte">Ver evaluación UX</button></div>');
  };
  checkoutPage = async function(...args){await originalCheckout(...args);
    const form=document.getElementById('checkoutForm'); if(!form)return;
    form.insertAdjacentHTML('afterbegin','<div class="ux-note" role="note"><strong>Antes de confirmar:</strong> revisa los productos, la dirección, el método de pago y el total. El envío del pedido no cobra automáticamente. La pastelería confirmará la solicitud.</div>');
    const submit=form.querySelector('button[type="submit"],button:not([type])');
    if(submit)submit.setAttribute('aria-describedby','uxCheckoutHelp');
    form.insertAdjacentHTML('beforeend','<p id="uxCheckoutHelp">Puedes regresar al carrito antes de enviar. El pago queda pendiente de verificación.</p><p id="uxCheckoutError" class="ux-error" role="alert" aria-live="assertive"></p>');
  };
  submitOrder = async function(form){
    const data=new FormData(form), mode=data.get('delivery_mode');
    const err=document.getElementById('uxCheckoutError');
    if(err)err.textContent='';
    if(mode==='delivery' && !data.get('address_id')){
      const msg='Selecciona una dirección para la entrega antes de continuar.';
      if(err)err.textContent=msg;
      const select=form.querySelector('[name="address_id"]');
      if(select){select.setAttribute('aria-invalid','true');select.focus();}
      throw Error(msg);
    }
    return originalSubmit(form);
  };
  orderPage = function(id,received){ originalOrderPage(id,received);
    const order=orders.find(o=>String(o.id)===String(id));
    const area=document.querySelector('.confirmation');if(!area||!order)return;
    const steps=['pendiente','confirmado','preparando','listo',...(order.delivery_mode==='delivery'?['en_camino']:[]),'entregado'];
    const label={pendiente:'Por confirmar',confirmado:'Confirmado',preparando:'En preparación',listo:'Listo',en_camino:'En camino',entregado:'Entregado'};
    const content=order.status==='cancelado'?'<p class="ux-note">Este pedido fue cancelado. Comunícate con Archi si necesitas ayuda.</p>':
      '<ol class="ux-step-list" aria-label="Progreso del pedido">'+steps.map((step,i)=>'<li '+(step===order.status?'aria-current="step"':'')+'>'+ (i <= steps.indexOf(order.status)?'✓ ':'')+label[step]+'</li>').join('')+'</ol>';
    area.insertAdjacentHTML('afterbegin','<section class="ux-panel"><h3>Seguimiento del pedido #A'+escapeText(order.id)+'</h3>'+content+'<p>Estado del pago: <strong>'+(order.paid?'Validado':'Pendiente de verificación')+'</strong></p></section>');
  };

  function demoStore(entry){
    let rows=[];try{rows=JSON.parse(sessionStorage.getItem('archi-ux-feedback')||'[]');}catch{}
    rows.push({...entry,id:Date.now(),created_at:new Date().toISOString()});
    sessionStorage.setItem('archi-ux-feedback',JSON.stringify(rows));
  }
  function renderForm(){
    page('Evaluación de experiencia UX',`<section class="ux-panel"><p>Esta encuesta voluntaria ayuda a mejorar Archi. No escribas DNI, dirección, número de tarjeta ni datos bancarios.</p><form id="uxForm" class="ux-form">
      <label>Tarea que realizaste<select name="task" required>${Object.entries(tasks).map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></label>
      <label>¿Lograste completar la tarea?<select name="completed" required><option value="true">Sí</option><option value="false">No</option></select></label>
      <label>Facilidad de uso (1 = muy difícil, 5 = muy fácil)<select name="difficulty" required>${[1,2,3,4,5].map(n=>`<option value="${n}">${n}</option>`).join('')}</select></label>
      <label>Satisfacción (1 = muy baja, 5 = muy alta)<select name="satisfaction" required>${[1,2,3,4,5].map(n=>`<option value="${n}">${n}</option>`).join('')}</select></label>
      <label>Tiempo en segundos (opcional; mídelo con un cronómetro)<input name="duration_seconds" type="number" min="0" max="3600" placeholder="Ej. 90"></label>
      <label>Errores observados (0 a 20)<input name="issues_count" type="number" value="0" min="0" max="20" required></label>
      <label>Comentario de mejora (opcional)<textarea name="comment" maxlength="300" rows="3" placeholder="¿Qué fue difícil o confuso?"></textarea></label>
      <button class="primary-button" type="submit">Enviar evaluación</button><output id="uxMessage" role="status" aria-live="polite"></output>
    </form></section>`);
  }
  async function renderReport(){
    if(!admin){page('Acceso restringido','<p>Solo el administrador puede consultar este reporte.</p>');return;}
    page('Resultados UX','<div class="ux-panel"><p id="uxReportLoading">Consultando evaluaciones…</p></div>');
    try{
      let rows;if(demo){rows=JSON.parse(sessionStorage.getItem('archi-ux-feedback')||'[]');}
      else {const result=await db.from('ux_feedback').select('task,completed,difficulty,satisfaction,duration_seconds,issues_count,created_at').order('created_at',{ascending:false}).limit(500);if(result.error)throw result.error;rows=result.data||[];}
      const n=rows.length,average=(field)=>n?(rows.reduce((s,r)=>s+Number(r[field]||0),0)/n).toFixed(1):'—';
      const success=n?(100*rows.filter(r=>r.completed).length/n).toFixed(1)+'%':'—';
      const timed=rows.filter(r=>r.duration_seconds!==null&&r.duration_seconds!==undefined);
      const secs=timed.length?Math.round(timed.reduce((s,r)=>s+Number(r.duration_seconds),0)/timed.length)+' s':'—';
      const cards=[['Evaluaciones',n],['Tareas completadas',success],['Facilidad (1–5)',average('difficulty')],['Satisfacción (1–5)',average('satisfaction')],['Tiempo medio reportado',secs]];
      document.querySelector('#workspace .ux-panel').innerHTML='<p>Resultados de respuestas voluntarias; no equivalen a una muestra representativa ni a un puntaje SUS.</p><div class="ux-stats">'+cards.map(([k,v])=>'<div class="ux-stat"><strong>'+escapeText(v)+'</strong><small>'+escapeText(k)+'</small></div>').join('')+'</div><h3>Evaluaciones por tarea</h3><ul>'+Object.entries(tasks).map(([code,name])=>'<li>'+escapeText(name)+': '+rows.filter(r=>r.task===code).length+'</li>').join('')+'</ul><p>Para calcular SUS usa el cuestionario de 10 ítems con usuarios y analiza sus respuestas por separado.</p>';
    }catch(e){document.getElementById('uxReportLoading').textContent='No fue posible consultar los resultados. Comprueba que ejecutaste la migración UX. '+e.message;}
  }
  const priorGo=go;
  go=async function(where,...args){
    if(where==='UX')return renderForm();
    if(where==='UX Reporte')return renderReport();
    return priorGo(where,...args);
  };
  document.addEventListener('submit',async e=>{
    if(e.target.id!=='uxForm')return;
    e.preventDefault();e.stopImmediatePropagation();
    const form=e.target,d=new FormData(form),message=document.getElementById('uxMessage');
    const button=form.querySelector('button[type="submit"]');button.disabled=true;
    const value=d.get('duration_seconds');
    const record={user_id:user.id,task:d.get('task'),completed:d.get('completed')==='true',difficulty:Number(d.get('difficulty')),satisfaction:Number(d.get('satisfaction')),duration_seconds:value===''?null:Number(value),issues_count:Number(d.get('issues_count')),comment:String(d.get('comment')||'').trim()};
    try{
      if(demo)demoStore(record);
      else{const response=await db.from('ux_feedback').insert(record);if(response.error)throw response.error;}
      message.textContent='Evaluación registrada. Gracias por participar.';form.reset();
    }catch(error){message.textContent='No se pudo guardar: '+error.message;}
    finally{button.disabled=false;}
  },true);
})();
