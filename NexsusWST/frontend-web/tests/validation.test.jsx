// QA-07 · SonarQube (S8786, S2871): validaciones compartidas sin expresiones de tiempo cuadrático.
import { describe, expect, it } from "vitest";
import { EMAIL_RE, groupThousands } from "@/lib/validation";
import { actorName } from "@/features/orders/format";

describe("EMAIL_RE", () => {
  it("acepta correos válidos y rechaza los inválidos, como antes", () => {
    for (const ok of ["ana@westorage.cl", "a.b+c@sub.dominio.com", "ñandú@correo.cl"]) expect(EMAIL_RE.test(ok)).toBe(true);
    for (const bad of ["", "ana", "ana@", "ana@dominio", "ana @x.cl", "a@b@c.cl", "a@.cl", "a@b..cl", "a@b.cl."]) expect(EMAIL_RE.test(bad)).toBe(false);
  });

  it("responde rápido con un texto largo de puntos (antes retrocedía en tiempo cuadrático)", () => {
    const attack = "a@" + "a.".repeat(20_000) + " "; // con la expresión anterior: ~1,3 s bloqueando la página
    const start = performance.now();
    expect(EMAIL_RE.test(attack)).toBe(false);
    expect(performance.now() - start).toBeLessThan(50);
  });
});

describe("groupThousands", () => {
  it("agrupa de a tres desde la derecha", () => {
    expect(groupThousands("7")).toBe("7");
    expect(groupThousands("123")).toBe("123");
    expect(groupThousands("1234")).toBe("1.234");
    expect(groupThousands("76123456")).toBe("76.123.456");
  });
});

describe("actorName", () => {
  it("lee «user:{id} {nombre}» igual que antes", () => {
    expect(actorName("user:7 Ana Pérez")).toBe("Ana Pérez");
    expect(actorName("user:7")).toBe("Usuario #7");
    expect(actorName("user:7    ")).toBe("Usuario #7");
    expect(actorName("system:validador")).toBe("Sistema");
    expect(actorName("user:abc")).toBe("user:abc");
    expect(actorName("user:12Ana")).toBe("Ana");
  });
});
