import { Brain } from "lucide-react";

// Figurinha dos dois comprovantes de nome parecido (2026-12-22, o usuário confundia): pistola na capacidade técnica e
// cérebro na aptidão psicológica. Os outros documentos não têm figurinha
export function IconeDocCR({ id, className = "h-4 w-4" }: { id: string; className?: string }) {
  if (id === "cap_tecnica") return (
    <svg viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" aria-hidden="true" className={`inline-block shrink-0 align-middle text-yellow-400 ${className}`}>
      <path d="M3 5h1.2V4h1.6v1H20V4h1.5v1H23v5.5h-8.2V13a3 3 0 0 1-3 3H9.6L8.4 21H2.6L4.8 11 2 9.5V6a1 1 0 0 1 1-1zm7.8 5.5L9.9 14.4h1.9a1.4 1.4 0 0 0 1.4-1.4v-2.5z" />
    </svg>
  );
  if (id === "laudo_psico") return <Brain aria-hidden="true" className={`inline-block shrink-0 align-middle text-pink-400 ${className}`} />;
  return null;
}
