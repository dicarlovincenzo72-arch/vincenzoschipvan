for (const form of document.querySelectorAll('form[data-enquiry]')) {
  const submit = form.querySelector('button[type="submit"]');
  const status = form.querySelector('[data-enquiry-status]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled || !form.reportValidity()) return;
    submit.disabled = true;
    status.textContent = 'Sending your enquiry…';
    let sent = false;
    try {
      const formData = new FormData(form);
      const fields = Object.fromEntries(formData);
      if (form.dataset.enquiry === 'event') fields.contactMethod = formData.getAll('contactMethod').join(', ');
      const response = await fetch('https://vincenzoschipvan.dicarlo-vincenzo72.workers.dev/api/enquiry', {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: form.dataset.enquiry, fields }),
      });
      if (!response.ok || !(await response.json()).ok) throw new Error('Enquiry delivery failed');
      sent = true;
      status.textContent = 'Thank you. Your enquiry was sent to Vincenzo’s Fish & Chips Van.';
      form.reset();
    } catch {
      status.textContent = 'We could not send your enquiry. Your details are still here. Please try again or use WhatsApp or Copy enquiry.';
    } finally {
      if (!sent) submit.disabled = false;
    }
  });
  form.addEventListener('input', () => {
    if (submit.disabled && status.textContent.startsWith('Thank you.')) {
      submit.disabled = false;
      status.textContent = '';
    }
  });
}
