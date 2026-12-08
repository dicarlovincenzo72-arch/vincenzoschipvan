const recipient = 'info@vincenzosfishandchips.com';
const sender = 'enquiries@forms.vincenzoschipvan.com';
const schemas = {
  event: {
    required: ['name', 'eventType', 'date', 'venue', 'guests'],
    fields: { name: 'Name', landline: 'Landline', phone: 'Mobile', email: 'Email', contactMethod: 'Preferred contact methods', eventType: 'Event type', date: 'Event date', time: 'Preferred serving time', venue: 'Venue / location', postcode: 'Postcode', guests: 'Estimated guests', details: 'Additional information' },
  },
  contact: {
    required: ['name', 'email', 'subject', 'message'],
    fields: { name: 'Name', phone: 'Phone', email: 'Email', subject: 'Subject', message: 'Message' },
  },
};

const allowedOrigins = new Set(['https://www.vincenzoschipvan.com', 'https://vincenzoschipvan.com']);

export async function submitEnquiry(request, env, url) {
  const origin = request.headers.get('Origin');
  const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' };
  const respond = (status) => Response.json({ ok: status === 200 }, { status, headers });
  if (request.method !== 'POST' && request.method !== 'OPTIONS') return respond(405);
  if (!allowedOrigins.has(origin) && origin !== url.origin) return respond(403);
  headers['Access-Control-Allow-Origin'] = origin;
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: {
      ...headers, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type',
    } });
  }
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return respond(415);
  if (!env.ENQUIRY_EMAIL || !env.ENQUIRY_LIMIT) return respond(503);

  const client = request.headers.get('CF-Connecting-IP') || 'unknown';
  const { success } = await env.ENQUIRY_LIMIT.limit({ key: client });
  if (!success) return respond(429);

  const reader = request.body?.getReader();
  if (!reader) return respond(400);
  let body = '';
  let size = 0;
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16_384) {
        await reader.cancel();
        return respond(413);
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } catch {
    return respond(400);
  }

  let data;
  try { data = JSON.parse(body); } catch { return respond(400); }
  const schema = data?.kind === 'event' ? schemas.event : data?.kind === 'contact' ? schemas.contact : null;
  if (!schema || !data.fields || data.fields.website) return respond(400);

  const fields = {};
  for (const key of Object.keys(schema.fields)) {
    const value = data.fields[key] ?? '';
    const multiline = key === 'message' || key === 'details';
    if (typeof value !== 'string' || value.length > (multiline ? 6000 : 250)) return respond(400);
    fields[key] = (multiline ? value : value.replace(/[\r\n]/g, ' ')).trim();
  }
  if (schema.required.some(key => !fields[key])) return respond(400);
  if (fields.email && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(fields.email)) return respond(400);
  if (data.kind === 'event') {
    const methods = fields.contactMethod ? fields.contactMethod.split(',').map(method => method.trim()) : [];
    if (methods.some(method => !['Phone call', 'SMS', 'WhatsApp', 'Email'].includes(method))) return respond(400);
    if ((!methods.length || methods.includes('Phone call')) && !fields.landline && !fields.phone) return respond(400);
    if ((methods.includes('SMS') || methods.includes('WhatsApp')) && !fields.phone) return respond(400);
    if (methods.includes('Email') && !fields.email) return respond(400);
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(fields.date);
    const date = match && new Date(`${match[3]}-${match[2]}-${match[1]}T00:00:00Z`);
    if (!date || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== `${match[3]}-${match[2]}-${match[1]}`) return respond(400);
    if (!/^\d{1,6}$/.test(fields.guests) || Number(fields.guests) < 1) return respond(400);
    if (fields.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(fields.time)) return respond(400);
  }

  const subject = data.kind === 'event'
    ? `Website event enquiry — ${fields.eventType} — ${fields.date}`
    : `Website contact enquiry — ${fields.subject}`;
  const text = Object.entries(schema.fields).map(([key, label]) => `${label}: ${fields[key] || 'Not provided'}`).join('\n');
  try {
    await env.ENQUIRY_EMAIL.send({ from: sender, to: recipient, subject, text, ...(fields.email ? { replyTo: fields.email } : {}) });
    return respond(200);
  } catch (error) {
    console.error('Website enquiry delivery failed', error?.code || 'unknown');
    return respond(502);
  }
}
