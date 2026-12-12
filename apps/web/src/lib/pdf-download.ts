export async function pdfResponse(response: Response): Promise<Blob> {
  if (response.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/pdf') throw new Error('The server did not return a PDF.');
  return response.blob();
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportApplicationTailoredCv(id: string): Promise<Blob> {
  const response = await fetch(`/api/v1/applications/${encodeURIComponent(id)}/tailored-cv/export`);
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    throw new Error(body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string' ? body.detail : 'The application CV could not be exported.');
  }
  return pdfResponse(response);
}
