// QA-07 IC-01 (Cristopher revisa a Jean): defensa de origen del BFF.
// Antes, sin APP_PUBLIC_URL, sameOrigin aceptaba cualquier origen.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next-auth/jwt", () => ({ encode: vi.fn(), getToken: vi.fn() }));
const { sameOrigin } = await import("@/server/session");

// Objeto mínimo: el Request de happy-dom descarta las cabeceras «prohibidas» (origin, host).
const req = (headers) => ({ headers: { get: (name) => headers[name] ?? null } });

afterEach(() => vi.unstubAllEnvs());

describe("sameOrigin", () => {
  it("con APP_PUBLIC_URL acepta solo ese origen", () => {
    vi.stubEnv("APP_PUBLIC_URL", "https://nexus.westorage.cl");
    expect(sameOrigin(req({ origin: "https://nexus.westorage.cl" }))).toBe(true);
    expect(sameOrigin(req({ origin: "https://otro-sitio.com" }))).toBe(false);
  });

  it("sin APP_PUBLIC_URL compara con el host de la petición (antes aceptaba cualquiera)", () => {
    vi.stubEnv("APP_PUBLIC_URL", "");
    expect(sameOrigin(req({ origin: "http://localhost", host: "localhost" }))).toBe(true);
    expect(sameOrigin(req({ origin: "https://nexus.westorage.cl", host: "nexus-frontend:3000", "x-forwarded-host": "nexus.westorage.cl" }))).toBe(true);
    expect(sameOrigin(req({ origin: "https://otro-sitio.com", host: "localhost" }))).toBe(false);
    expect(sameOrigin(req({ origin: "no es una url", host: "localhost" }))).toBe(false);
  });

  it("sin cabecera Origin (navegación o servidor) deja pasar, como antes", () => {
    vi.stubEnv("APP_PUBLIC_URL", "https://nexus.westorage.cl");
    expect(sameOrigin(req({}))).toBe(true);
  });
});
