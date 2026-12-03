import type { NextConfig } from "next";

// Cabeceras de seguridad de todas las respuestas del frontend (QA-06: DEF-SEG-02, -03 y -05).
// Todo es del mismo origen ('self'): sin dominios, igual con o sin Cloudflare. Keycloak tiene su
// propia política (realm) y las APIs de Go reciben las suyas en Traefik (secure-headers).
const isDev = process.env.NODE_ENV === "development";
const contentSecurityPolicy = [
  "default-src 'self'",
  // Next inserta scripts en línea para hidratar (sin nonce); next dev además necesita eval.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'", // BFF, Auth.js y WebSocket /api/orders/ws
  "frame-src 'self' blob:", // printPdf: el PDF se imprime desde un iframe oculto con URL blob:
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Genera .next/standalone: imagen de producción pequeña (sin node_modules completos)
  output: "standalone",
  // Siempre con valor: así se resuelve al compilar y las cuentas demo no entran al build.
  env: { NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS: process.env.NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS ?? "false" },
  // En dev se accede vía Traefik (http://localhost); permite el HMR por el proxy
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  poweredByHeader: false,
  devIndicators: false,
};

export default nextConfig;
