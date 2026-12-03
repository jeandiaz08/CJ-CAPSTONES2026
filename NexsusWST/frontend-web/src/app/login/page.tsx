"use client";

// Punto de redirección: el formulario es el de Keycloak (con la marca WeStorage, H-01 T07), también
// para «¿Olvidaste tu contraseña?» y Microsoft. Aquí solo se ve algo si hay un error que recuperar.
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/state/auth";

// Tope de redirecciones automáticas: si se vuelve aquí sin sesión una y otra vez (por ejemplo, la API
// rechaza un token que Keycloak sí renueva), se detiene y el usuario decide cuándo reintentar.
const ATTEMPTS_KEY = "nexus:login-attempts"; // el cierre de sesión limpia las claves «nexus:»
const MAX_ATTEMPTS = 3;
const ATTEMPTS_WINDOW_MS = 60_000;

function registerAttempt(): boolean {
  try {
    const now = Date.now();
    const recent = (JSON.parse(sessionStorage.getItem(ATTEMPTS_KEY) ?? "[]") as number[]).filter((t) => now - t < ATTEMPTS_WINDOW_MS);
    if (recent.length >= MAX_ATTEMPTS) return false;
    sessionStorage.setItem(ATTEMPTS_KEY, JSON.stringify([...recent, now]));
    return true;
  } catch {
    return false; // sin almacenamiento no se puede acotar: se ofrece el botón
  }
}

function clearAttempts() {
  try {
    sessionStorage.removeItem(ATTEMPTS_KEY);
  } catch {
    // Sin almacenamiento no hay nada que limpiar.
  }
}

function LoginInner() {
  const { login, logout, session, ready, profileError } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const started = useRef(false); // una sola llamada a signIn por carga
  const [failed, setFailed] = useState(false);
  const hasError = !!params.get("error");
  const next = params.get("next");
  const returnTo = next?.startsWith("/") && !next.startsWith("//") ? next : "/";

  const go = useCallback(async (automatic: boolean) => {
    if (started.current) return;
    started.current = true;
    try {
      if (automatic && !registerAttempt()) throw new Error("Demasiados intentos");
      await login(returnTo);
    } catch {
      started.current = false;
      setFailed(true);
    }
  }, [login, returnTo]);

  useEffect(() => {
    if (!ready) return;
    if (session) {
      clearAttempts();
      router.replace(returnTo);
    } else if (!profileError && !hasError && !failed) {
      go(true);
    }
  }, [ready, session, profileError, hasError, failed, router, returnTo, go]);

  // «Atrás» desde Keycloak puede restaurar esta página ya redirigida: se vuelve a evaluar la sesión.
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  if (!ready || session || (!profileError && !hasError && !failed)) return <p className="muted pad">Cargando…</p>;

  const retry = () => {
    clearAttempts();
    void go(false);
  };

  return (
    <main className="login">
      <div className="login-card">
        <h1>No se pudo iniciar sesión</h1>
        <p className="error" role="alert">{profileError ?? "No se pudo iniciar sesión. Vuelve a intentarlo."}</p>
        {profileError
          ? <button type="button" className="btn primary block" onClick={logout}>Volver al inicio de sesión</button>
          : <button type="button" className="btn primary block" onClick={retry}>Reintentar</button>}
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginInner />
    </Suspense>
  );
}
