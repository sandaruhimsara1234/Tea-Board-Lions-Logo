export const session = {
  token: () => sessionStorage.getItem('ll_token'),
  save: t => sessionStorage.setItem('ll_token', t),
  clear: () => sessionStorage.removeItem('ll_token'),
};
async function request(method, url, body) {
  const isForm = body instanceof FormData;
  const res = await fetch('/api' + url, {
    method,
    headers: { ...(session.token() && { Authorization: 'Bearer ' + session.token() }), ...(body && !isForm && { 'Content-Type': 'application/json' }) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}
export const api = {
  get: u => request('GET', u),
  post: (u, b) => request('POST', u, b || {}),
  put: (u, b) => request('PUT', u, b),
  patch: (u, b) => request('PATCH', u, b),
};
export async function downloadDoc(id, name) {
  const res = await fetch('/api/documents/' + id, { headers: { Authorization: 'Bearer ' + session.token() } });
  const url = URL.createObjectURL(await res.blob());
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}
export const fmt = d => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const STATUS = {
  submitted: 'Awaiting compliance review', returned: 'Returned to applicant', assessment: 'Visit, sampling and testing',
  report: 'Committee report in preparation', decision: 'With the Certification Committee', approved: 'Approved, awaiting agreement',
  rejected: 'Not approved', certified: 'Certified',
};
export const TYPE = { standard: 'Standard', fast_track: 'Fast-track', renewal: 'Renewal' };