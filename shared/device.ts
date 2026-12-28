export async function deviceId(key: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))
  return Array.from(bytes.slice(0, 16), (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .replace(/^(........)(....).(...).(...)(.*)$/, '$1-$2-4$3-8$4-$5')
}
