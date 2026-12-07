/* Archi: correo del comprobante elegido por el cliente al realizar el pedido.
 * Cargar después de complete.js y ux.js, antes de assistant-core.js y assistant.js.
 * La migración 20261207000200 es obligatoria para realizar pedidos reales.
 */
(() => {
  'use strict';
  if (window.__archiReceiptEmailInstalled) return;
  if (typeof checkoutPage !== 'function' || typeof submitOrder !== 'function') {
    console.error('Archi: falta cargar complete.js antes de receipt-email.js.');
    return;
  }
  window.__archiReceiptEmailInstalled = true;

  // Carga la hoja de estilos sin alterar las hojas originales.
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = new URL('receipt-email.css', document.currentScript.src).href;
  document.head.append(style);

  const cleanEmail = value => String(value ?? '').trim().toLowerCase();
  const isEmail = value => value.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);
  const html = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  const previousCheckout = checkoutPage;
  checkoutPage = async function (...args) {
    await previousCheckout(...args);
    const form = document.getElementById('checkoutForm');
    if (!form || form.querySelector('#archiReceiptEmail')) return;
    const block = `
      <fieldset class="archi-receipt-email-fields">
        <legend>¿A qué correo enviamos tu comprobante?</legend>
        <p>El administrador enviará el resumen cuando valide tu pago. Puede ser el correo de tu cuenta u otro que puedas revisar.</p>
        <label for="archiReceiptEmail">Correo electrónico para el comprobante
          <input id="archiReceiptEmail" name="receipt_email" type="email" inputmode="email"
            autocomplete="email" maxlength="254" required placeholder="cliente@correo.com">
        </label>
        <label for="archiReceiptEmailConfirm">Repite el correo electrónico
          <input id="archiReceiptEmailConfirm" name="receipt_email_confirm" type="email"
            inputmode="email" autocomplete="off" maxlength="254" required placeholder="cliente@correo.com">
        </label>
        <label class="archi-receipt-consent"><input name="receipt_email_consent" type="checkbox" required>
          Autorizo que Archi envíe el resumen de este pedido al correo indicado.</label>
        <p class="archi-receipt-email-hint">Revisa la dirección: si escribes un correo equivocado, otra persona podría recibir el resumen. No envíes datos sensibles en la nota.</p>
      </fieldset>`;
    const noteLabel = form.querySelector('textarea[name="note"]')?.closest('label');
    const summary = form.querySelector('.receipt-row');
    if (noteLabel) noteLabel.insertAdjacentHTML('afterend', block);
    else if (summary) summary.insertAdjacentHTML('beforebegin', block);
    else form.insertAdjacentHTML('beforeend', block);
    // Sin completar el correo automáticamente: el comprador lo elige y confirma.
  };

  // No se altera la lógica de checkout en demo; los pedidos de demo no envían correos.
  const originalSubmit = submitOrder;
  submitOrder = async function (form) {
    const recipientControl = form.querySelector('[name="receipt_email"]');
    const confirmationControl = form.querySelector('[name="receipt_email_confirm"]');
    const consentControl = form.querySelector('[name="receipt_email_consent"]');
    if (!recipientControl || !confirmationControl || !consentControl) {
      throw Error('No se cargó el formulario de correo. Actualiza la página e inténtalo de nuevo.');
    }
    const email = cleanEmail(recipientControl.value);
    const confirmation = cleanEmail(confirmationControl.value);
    if (!isEmail(email) || !recipientControl.checkValidity()) {
      recipientControl.focus();
      throw Error('Escribe un correo electrónico válido para recibir tu comprobante.');
    }
    if (email !== confirmation) {
      confirmationControl.setCustomValidity('Los correos no coinciden.');
      confirmationControl.reportValidity();
      confirmationControl.setCustomValidity('');
      confirmationControl.focus();
      throw Error('Los dos correos electrónicos deben ser iguales.');
    }
    if (!consentControl.checked) {
      consentControl.focus();
      throw Error('Autoriza el envío del resumen a tu correo antes de continuar.');
    }

    if (demo) {
      await originalSubmit(form);
      if (orders?.length) {
        orders[0].receipt_email = email;
        persist();
      }
      return;
    }

    // Para usuarios reales, la creación del pedido y la grabación del correo se hacen
    // en UNA TRANSACCIÓN por checkout_order_with_email, conservando la idempotencia.
    if (!user?.id || !db) throw Error('Inicia sesión para confirmar el pedido.');
    const data = new FormData(form);
    const mode = data.get('delivery_mode');
    const address = addresses.find(a => a.id == data.get('address_id'));
    if (mode === 'delivery' && !address) {
      form.querySelector('[name="address_id"]')?.focus();
      throw Error('Agrega y selecciona una dirección de entrega.');
    }
    if (!Array.isArray(cart) || !cart.length) throw Error('Tu carrito está vacío.');
    checkoutKey = checkoutKey || crypto.randomUUID();
    const id = await run(db.rpc('checkout_order_with_email', {
      lines: cart.map(item => ({ product_id: item.id, quantity: item.quantity })),
      mode,
      payment: data.get('payment_method'),
      address_key: address?.id || null,
      customer_note: data.get('note'),
      request_key: checkoutKey,
      receipt_email: email
    }));
    // Solo limpiar el carrito una vez que el servidor ha guardado también el correo.
    orders = await run(db.from('orders').select('*').order('created_at', { ascending: false }));
    cart = [];
    checkoutKey = null;
    const badge = document.getElementById('cartBadge');
    if (badge) badge.textContent = '0';
    persist();
    orderPage(id, true);
  };

  // Mostrar al cliente qué dirección eligió al revisar el pedido.
  const previousOrderPage = orderPage;
  orderPage = function (id, received = false) {
    previousOrderPage(id, received);
    const order = orders.find(row => String(row.id) === String(id));
    if (!order?.receipt_email) return;
    const receipt = document.querySelector('#workspace .confirmation .panel');
    if (receipt && !receipt.querySelector('[data-archi-receipt-destination]')) {
      receipt.insertAdjacentHTML('afterbegin', `<div class="receipt-row" data-archi-receipt-destination>
        <span>Correo para el comprobante</span><strong>${html(order.receipt_email)}</strong></div>`);
    }
  };

  // Mostrar al administrador el destinatario que se guardó, sin permitir editarlo desde el panel.
  const previousAdminPage = adminPage;
  adminPage = async function (...args) {
    await previousAdminPage(...args);
    if (!admin) return;
    const cards = Array.from(document.querySelectorAll('#workspace .order'));
    cards.forEach(card => {
      const row = card.querySelector('[data-order]');
      const order = row && orders.find(o => String(o.id) === String(row.dataset.order));
      if (!order || card.querySelector('[data-archi-receipt-admin]')) return;
      const info = document.createElement('p');
      info.dataset.archiReceiptAdmin = '';
      info.className = 'archi-receipt-admin-info';
      info.textContent = 'Correo del comprobante: ' + (order.receipt_email || 'No indicado (pedido anterior; se usará el correo de la cuenta)');
      card.append(info);
    });
  };
})();
