// DIAGNÓSTICO Fase 3 (02-12-2026): copia de estres.js con las MISMAS etapas, pausas, timeout y umbrales.
// Solo cambia el destino: BASE (por defecto http://localhost/bff) y la credencial: SESSION_COOKIE (BFF) o
// ACCESS_TOKEN (Traefik -> Go directo, BASE=http://localhost/api). El script original no se modifica.

import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
    stages: [
        { duration: '1m', target: 20 },
        { duration: '1m', target: 40 },
        { duration: '1m', target: 80 },
        { duration: '30s', target: 5 },
        { duration: '1m', target: 5 },
        { duration: '30s', target: 0 },
    ],

    thresholds: {
        http_req_failed: ['rate<0.01'],
        http_req_duration: ['p(95)<2000'],
        checks: ['rate>0.99'],
        'http_req_duration{fase:recuperacion}': ['p(95)<2000'],
        'http_req_failed{fase:recuperacion}': ['rate<0.01'],
    },
};

export default function () {
    const url =
        (__ENV.BASE || 'http://localhost/bff') + '/orders/v1/orders?limit=20&offset=0';

    const elapsed = Date.now() - startTime;

    const fase = elapsed >= 210000
        ? 'recuperacion'
        : 'estres';

    const response = http.get(url, {
        headers: {
            ...(__ENV.ACCESS_TOKEN ? { Authorization: `Bearer ${__ENV.ACCESS_TOKEN}` } : { Cookie: __ENV.SESSION_COOKIE }),
            Accept: 'application/json',
        },
        tags: { fase: fase },
        redirects: 0,
        timeout: '10s',
    });

    check(response, {
        'Estado HTTP 200': (r) => r.status === 200,
        'Respuesta JSON': (r) =>
            (r.headers['Content-Type'] || '')
                .includes('application/json'),
    });

    sleep(1);
}

const startTime = Date.now();
