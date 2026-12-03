// DIAGNÓSTICO Fase 3 (02-12-2026): copia de cache.js con las MISMAS etapas, pausas, timeout y umbrales.
// Solo cambia el destino: BASE (por defecto http://localhost/bff) y la credencial: SESSION_COOKIE (BFF) o
// ACCESS_TOKEN (Traefik -> Go directo, BASE=http://localhost/api). El script original no se modifica.

import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
    vus: 10,
    duration: '60s',

    thresholds: {
        http_req_failed: ['rate==0'],
        http_req_duration: ['p(95)<500'],
        checks: ['rate==1'],
    },
};

export default function () {
    const response = http.get(
        (__ENV.BASE || 'http://localhost/bff') + '/core/v1/catalogs/communes',
        {
            headers: {
                ...(__ENV.ACCESS_TOKEN ? { Authorization: `Bearer ${__ENV.ACCESS_TOKEN}` } : { Cookie: __ENV.SESSION_COOKIE }),
                Accept: 'application/json',
            },
            redirects: 0,
        }
    );

    check(response, {
        'HTTP 200': (r) => r.status === 200,
        'Respuesta JSON': (r) =>
            (r.headers['Content-Type'] || '')
                .includes('application/json'),
    });

    sleep(1);
}
