const htmlEntities: Record<string, string> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};

export function escapeEmailHtml(value: string) {
  return value.replace(/[&<>"']/g, character => htmlEntities[character]!);
}

export function emailBrandHeader(origin: string, name: string) {
  const logoUrl = new URL('/tab%20bar%20logo.png', origin).href;
  return `<p style="margin:0 0 24px;color:#6936bc;font-size:20px;font-weight:bold">
    <img src="${escapeEmailHtml(logoUrl)}" width="36" height="36" alt="" style="vertical-align:middle;border:0;margin-right:8px">${escapeEmailHtml(name)}
  </p>`;
}
