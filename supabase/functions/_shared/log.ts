// Log estruturado (uma linha JSON por evento), visível em Edge Functions → Logs.
export function log(evento: string, dados: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ evento, ...dados }));
}
