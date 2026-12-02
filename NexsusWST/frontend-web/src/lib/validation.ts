// Validaciones compartidas del frontend (QA-07, SonarQube typescript:S8786).
//
// Correo: algo@dominio.ext, sin espacios. La versión anterior
// /^[^@\s]+@[^@\s]+\.[^@\s]+$/ estaba repetida en 4 formularios y retrocedía en
// tiempo cuadrático con textos largos sin punto (el dominio y la extensión
// compartían caracteres). Aquí cada parte del dominio excluye el punto.
export const EMAIL_RE = /^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/;

// Agrupa los miles con punto («76123456» → «76.123.456») sin expresiones con
// búsqueda hacia adelante anidada.
export function groupThousands(digits: string): string {
  const parts: string[] = [];
  for (let end = digits.length; end > 0; end -= 3) parts.unshift(digits.slice(Math.max(0, end - 3), end));
  return parts.join(".");
}
