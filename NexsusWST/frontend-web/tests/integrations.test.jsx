import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { PROVIDERS, supportedProviders } from '@/features/integrations/providers';

// Tarea 10: Integraciones (tarjetas por proveedor, conexiones por empresa, conectar y rotar).
const h = vi.hoisted(() => ({ calls: [], integrations: [], events: {}, fail: null, failCreate: null }));
vi.mock('@/state/auth', () => ({ ROLE_LABELS: {}, useAuth: () => ({ session: { user: { id: 1, role: 'admin', permissions: [], name: 'X' } }, companyId: null, logout: () => {} }) }));
vi.mock('@/components/NotificationBell', () => ({ NotificationBell: () => null }));
vi.mock('@/services/api', () => {
  class ApiError extends Error { constructor(m, status, code, fields = []) { super(m); this.status = status; this.code = code; this.fields = fields; } }
  return {
    ApiError, apiErrorMessage: (e) => e.message, withCompany: (p) => p, downloadFile: async () => {},
    api: async (service, path, init) => {
      h.calls.push([init?.method ?? 'GET', path, init?.body ? JSON.parse(init.body) : undefined]);
      if (h.fail) throw h.fail;
      if (path === '/v1/integrations' && !init?.method) return { data: h.integrations };
      if (path === '/v1/clients') return { data: [{ id: 1, name: 'Andes Outdoor SpA', active: true }, { id: 2, name: 'Casa Bella Ltda', active: true }, { id: 3, name: 'Montaña Sur', active: false }] };
      if (path === '/v1/catalogs/couriers') return { data: [{ code: 'starken', name: 'Starken' }, { code: 'recibelo', name: 'Recíbelo' }] };
      if (init?.method === 'POST' && path === '/v1/integrations') {
        if (h.failCreate) throw h.failCreate;
        const body = JSON.parse(init.body);
        const created = conn(50, { ...body, channel: body.provider, defaultCourier: body.defaultCourier ?? '' });
        h.integrations = [...h.integrations, created];
        return { ...created, secret: 'SECRETO-NUEVO-50' };
      }
      const ev = path.match(/^\/v1\/integrations\/(\d+)\/events$/);
      if (ev) return { data: h.events[ev[1]] ?? [] };
      if (path.match(/^\/v1\/integrations\/\d+\/sync$/)) return { newOrders: 2, seen: 3 };
      const tok = path.match(/^\/v1\/integrations\/(\d+)\/access-token$/);
      if (tok) {
        const has = !!JSON.parse(init.body).accessToken;
        h.integrations = h.integrations.map((i) => (i.id === Number(tok[1]) ? { ...i, hasAccessToken: has, syncMode: has ? 'poll' : 'webhook' } : i));
        return h.integrations.find((i) => i.id === Number(tok[1]));
      }
      const rot = path.match(/^\/v1\/integrations\/(\d+)\/rotate-secret$/);
      if (rot) return { ...h.integrations.find((i) => i.id === Number(rot[1])), secret: 'SECRETO-ROTADO-' + rot[1] };
      const m = path.match(/^\/v1\/integrations\/(\d+)\/(enable|disable)$/);
      if (m) { h.integrations = h.integrations.map((i) => (i.id === Number(m[1]) ? { ...i, active: m[2] === 'enable' } : i)); return undefined; }
      return { data: [] };
    },
  };
});

const conn = (id, extra = {}) => ({ id, companyId: 1, provider: 'mercadolibre', kind: 'channel', channel: 'mercadolibre', defaultCourier: '', active: true,
  createdBy: 'user:7 Ana Pérez', createdAt: '2026-11-02T13:00:00Z', webhookPath: `/webhooks/${extra.provider ?? 'mercadolibre'}/${id}`,
  syncMode: 'webhook', hasAccessToken: false, lastSyncAt: null, lastSyncNew: null, lastEventAt: null, events24h: 0, errors24h: 0, ...extra });
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); };
const click = async (e) => { expect(e, 'no encontrado').toBeTruthy(); await act(async () => e.click()); await settle(); };
const setValue = async (el, v) => {
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); });
};
const button = (root, text) => [...root.querySelectorAll('button, a')].find((b) => b.textContent.trim() === text);
const card = (root, name) => [...root.querySelectorAll('.integration-card')].find((c) => c.querySelector('h3').textContent === name);

describe('Lista única de proveedores', () => {
  it('los soportados son los que acepta el backend (Shopify por consulta del API Mock)', () => {
    expect(supportedProviders('channel').map((p) => p.code)).toEqual(['shopify', 'mercadolibre', 'generic']);
    expect(supportedProviders('courier').map((p) => p.code).sort()).toEqual(['blueexpress', 'chilexpress', 'generic', 'starken']);
    expect(PROVIDERS.find((p) => p.code === 'shopify').status).toBe('supported');
    expect(PROVIDERS.find((p) => p.code === 'woocommerce').status).toBe('soon');
  });
});

describe('Integraciones', () => {
  let root, host;
  const mount = async (search = '') => {
    globalThis.__nav = { params: new URLSearchParams(search), calls: [], pathname: '/integraciones' };
    const { IntegrationsView } = await import('@/features/integrations');
    await act(async () => root.render(<IntegrationsView />));
    await settle();
  };
  const remount = async (search) => { await act(async () => root.unmount()); root = createRoot(host); await mount(search); };
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    h.calls.length = 0; h.fail = null; h.failCreate = null;
    h.integrations = [
      conn(1), conn(2, { companyId: 2 }), conn(3, { companyId: 2, active: false }),
      conn(4, { provider: 'generic', channel: 'generic', defaultCourier: 'starken' }),
      conn(5, { provider: 'blueexpress', kind: 'courier', channel: 'blueexpress' }),
      conn(6, { provider: 'generic', kind: 'courier', channel: 'generic', companyId: 2 }),
    ];
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); document.body.innerHTML = ''; });

  it('tarjetas: secciones, un badge por estado y resumen por proveedor', async () => {
    await mount();
    expect([...host.querySelectorAll('.view-tabs a')].map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([['Integraciones', 'page'], ['Clientes', null]]);
    expect([...host.querySelectorAll('section[aria-label]')].map((s) => s.getAttribute('aria-label'))).toEqual(['Canales', 'Couriers', 'Integraciones']);
    const badge = (name) => card(host, name).querySelector('.badge').textContent;
    expect(['Shopify', 'WooCommerce', 'Mercado Libre', 'API Nexus', 'Chilexpress', 'Mercado Envíos', 'Recíbelo', 'Invas WMS'].map(badge))
      .toEqual(['Disponible', 'Próximamente', 'Disponible', 'Disponible', 'Disponible', 'Sin integración', 'Sin integración', 'Disponible']);
    expect(host.textContent).not.toContain('API mock');
    expect(card(host, 'Courier genérico')).toBeUndefined();

    const ml = card(host, 'Mercado Libre');
    expect(ml.querySelector('footer').textContent).toContain('2 conexiones activas · 1 inactiva');
    expect(button(ml, 'Ver conexiones').getAttribute('href')).toBe('/integraciones?tab=clientes&tipo=channel&proveedor=mercadolibre');
    // «generic» de canal y de courier no se mezclan.
    expect(card(host, 'API Nexus').querySelector('footer').textContent).toContain('1 conexión activa');
    expect(card(host, 'Chilexpress').querySelector('footer').textContent).toContain('Sin conexiones');
    expect(ml.querySelector('footer').textContent).toContain('Sincronizado: —');

    // Tarjetas fijas: sin enlace, sin interruptor ni engranaje.
    expect(card(host, 'Recíbelo').querySelector('footer').textContent).toBe('Buscar en oficina');
    expect(card(host, 'Mercado Envíos').querySelector('footer').textContent).toBe('Llega por el canal Mercado Libre');
    expect(card(host, 'Invas WMS').textContent).toContain('estados de preparación');
    expect(card(host, 'Invas WMS').querySelector('footer').textContent).toContain('Configurado en el servidor');
    expect(card(host, 'WooCommerce').classList.contains('is-soon')).toBe(true);
    expect(host.querySelectorAll('.integration-card button, .integration-card input').length).toBe(0);
    expect(button(card(host, 'WooCommerce'), 'Ver conexiones')).toBeUndefined();
    expect(button(card(host, 'Shopify'), 'Ver conexiones')).toBeTruthy();
  });

  it('tarjetas: buscar por nombre', async () => {
    await mount();
    await setValue(host.querySelector('.orders-search input'), 'star');
    expect([...host.querySelectorAll('.integration-card h3')].map((x) => x.textContent)).toEqual(['Starken']);
  });

  it('clientes: columnas (con «Último evento» y «Errores 24 h») y filas', async () => {
    h.integrations[0] = { ...h.integrations[0], lastEventAt: '2026-11-18T15:30:00Z', events24h: 5, errors24h: 2 };
    await mount('tab=clientes');
    expect([...host.querySelectorAll('.connections-list th')].map((t) => t.textContent)).toEqual(['Empresa', 'Tipo', 'Proveedor', 'Estado', 'Último evento', 'Errores 24 h', 'Creada']);
    const rows = [...host.querySelectorAll('.connections-list tbody tr')].map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent));
    expect(rows.length).toBe(6);
    expect(rows[0].slice(0, 4)).toEqual(['Andes Outdoor SpA', 'Canal', 'Mercado Libre', 'Activa']);
    expect(rows[0][4]).toBe('18/11/2026 12:30 hrs');
    expect(rows[0][5]).toBe('2');
    expect(rows[1].slice(4, 6)).toEqual(['—', '0']);
    expect(rows[0][6]).toContain('Ana Pérez');
    expect(rows[0][6]).not.toContain('user:');
    expect(rows[2].slice(0, 4)).toEqual(['Casa Bella Ltda', 'Canal', 'Mercado Libre', 'Inactiva']);
    expect(rows[5].slice(1, 3)).toEqual(['Courier', 'Courier genérico']);
    expect(button(host, 'Conectar cliente')).toBeTruthy();
  });

  it('clientes: ?empresa= sin pestaña abre Clientes filtrada; ?proveedor=, tipo, estado y búsqueda', async () => {
    await mount('empresa=2');
    expect(host.querySelector('.view-tabs a[aria-current]').textContent).toBe('Clientes');
    expect(host.querySelectorAll('.connections-list tbody tr').length).toBe(3);
    expect(button(host, 'Filtros (1)')).toBeTruthy();
    await remount('tab=clientes&tipo=channel&proveedor=generic');
    expect([...host.querySelectorAll('.connections-list tbody tr')].map((r) => r.querySelectorAll('td')[2].textContent)).toEqual(['API Nexus']);
    await remount('tab=clientes&estado=inactive');
    expect(host.querySelectorAll('.connections-list tbody tr').length).toBe(1);
    await remount('tab=clientes&q=casa');
    expect(host.querySelectorAll('.connections-list tbody tr').length).toBe(3);
    await remount('tab=clientes&q=blue');
    expect(host.querySelectorAll('.connections-list tbody tr').length).toBe(1);
    await remount('tab=clientes&empresa=1&proveedor=starken');
    expect(host.querySelector('.connections-list').textContent).toContain('Ninguna conexión coincide con los filtros');
  });

  it('clientes: aplicar filtros y limpiar escriben la URL', async () => {
    await mount('tab=clientes');
    await click(button(host, 'Filtros'));
    const selects = [...document.querySelectorAll('.filters-modal select')];
    await setValue(selects[0], '2'); await setValue(selects[1], 'courier'); await setValue(selects[3], 'active');
    expect([...selects[2].options].map((o) => o.textContent)).toEqual(['Todos', 'Chilexpress', 'BlueExpress', 'Starken', 'Courier genérico']);
    await click(button(document.body, 'Aplicar filtros'));
    const pushed = new URLSearchParams(globalThis.__nav.calls.at(-1)[1].split('?')[1]);
    expect(Object.fromEntries(pushed)).toEqual({ tab: 'clientes', empresa: '2', tipo: 'courier', estado: 'active' });
    await click(button(host, 'Limpiar filtros'));
    expect(globalThis.__nav.calls.at(-1)).toEqual(['push', '/integraciones?tab=clientes']);
  });

  it('panel: datos, URL completa del webhook, secreto enmascarado y solo el botón que corresponde', async () => {
    const copied = [];
    Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { copied.push(t); } } });
    await mount('tab=clientes&conexion=4');
    const panel = host.querySelector('.clients-panel');
    expect(panel.querySelector('h2').textContent).toBe('Andes Outdoor SpA · API Nexus');
    expect(panel.textContent).toContain('Courier por defecto');
    expect(panel.textContent).toContain('starken');
    const url = window.location.origin + '/webhooks/generic/4';
    expect(panel.querySelector('.secret-row code').textContent).toBe(url);
    await click(button(panel, 'Copiar'));
    expect(copied).toEqual([url]);
    expect(panel.querySelector('code[aria-label="Secreto oculto"]').textContent).toMatch(/^•+$/);
    expect(panel.textContent).toContain('Últimos eventos');
    expect(panel.textContent).toContain('Sin eventos todavía.');
    expect(panel.textContent).not.toContain('Consulta de órdenes'); // API Nexus llega por webhook
    expect(button(panel, 'Desactivar')).toBeTruthy();
    expect(button(panel, 'Activar')).toBeUndefined();
    await remount('tab=clientes&conexion=3');
    expect(button(host.querySelector('.clients-panel'), 'Activar')).toBeTruthy();
    expect(button(host.querySelector('.clients-panel'), 'Desactivar')).toBeUndefined();
    await remount('tab=clientes&conexion=99');
    expect(host.querySelector('.clients-panel').textContent).toContain('Esta conexión no existe.');
  });

  it('desactivar y activar: con confirmación, llama al endpoint y recarga', async () => {
    await mount('tab=clientes&conexion=1');
    await click(button(host.querySelector('.clients-panel'), 'Desactivar'));
    expect(h.calls.some(([m]) => m === 'POST')).toBe(false); // todavía no: falta confirmar
    expect(document.body.textContent).toContain('Desactivar conexión Andes Outdoor SpA · Mercado Libre');
    await click([...document.querySelectorAll('.form-modal button')].find((b) => b.textContent.trim() === 'Desactivar'));
    expect(h.calls.filter(([m]) => m === 'POST')).toEqual([['POST', '/v1/integrations/1/disable', undefined]]);
    const panel = host.querySelector('.clients-panel');
    expect(panel.querySelector('.badge').textContent).toBe('Inactiva');
    await click(button(panel, 'Activar'));
    await click([...document.querySelectorAll('.form-modal button')].find((b) => b.textContent.trim() === 'Activar'));
    expect(h.calls.filter(([m]) => m === 'POST').at(-1)).toEqual(['POST', '/v1/integrations/1/enable', undefined]);
    expect(host.querySelector('.clients-panel .badge').textContent).toBe('Activa');
  });

  it('403 del servidor: se muestra el error y no hay filas', async () => {
    h.fail = new Error('Sin permiso para realizar esta acción.');
    await mount('tab=clientes');
    expect(host.querySelector('.connections-list [role="alert"]').textContent).toContain('Sin permiso');
    expect(host.querySelectorAll('.connections-list tbody tr').length).toBe(0);
  });

  const modalButton = (text) => [...document.querySelectorAll('.form-modal button')].find((b) => b.textContent.trim() === text);
  const storageDump = () => JSON.stringify([Object.entries(globalThis.localStorage ?? {}), Object.entries(globalThis.sessionStorage ?? {})]);

  it('Conectar cliente: valida, solo proveedores del backend y muestra secreto y URL una sola vez', async () => {
    const copied = [];
    Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { copied.push(t); } } });
    await mount('tab=clientes');
    await click(button(host, 'Conectar cliente'));
    const fields = () => [...document.querySelectorAll('.form-modal select')];
    expect([...fields()[0].options].map((o) => o.textContent)).toEqual(['Selecciona una empresa', 'Andes Outdoor SpA', 'Casa Bella Ltda']); // sin la inactiva
    expect([...fields()[2].options].map((o) => o.textContent)).toEqual(['Selecciona un proveedor', 'Shopify', 'Mercado Libre', 'API Nexus']); // sin WooCommerce
    await click(modalButton('Conectar'));
    expect(document.querySelector('.form-modal').textContent).toContain('Elige la empresa.');
    expect(document.querySelector('.form-modal').textContent).toContain('Elige el proveedor.');
    expect(h.calls.some(([m]) => m === 'POST')).toBe(false);

    await setValue(fields()[1], 'courier');
    expect([...fields()[2].options].map((o) => o.textContent)).toEqual(['Selecciona un proveedor', 'Chilexpress', 'BlueExpress', 'Starken', 'Courier genérico']);
    expect(fields().length).toBe(3); // un courier no lleva «Courier por defecto»
    await setValue(fields()[1], 'channel');
    await setValue(fields()[0], '2'); await setValue(fields()[2], 'generic'); await setValue(fields()[3], 'starken');
    await click(modalButton('Conectar'));
    expect(h.calls.find(([m, p]) => m === 'POST' && p === '/v1/integrations')[2]).toEqual({ companyId: 2, kind: 'channel', provider: 'generic', defaultCourier: 'starken' });

    const dialog = document.querySelector('.form-modal');
    expect(dialog.textContent).toContain('Conexión creada');
    expect(dialog.textContent).toContain('Casa Bella Ltda · API Nexus');
    expect([...dialog.querySelectorAll('.secret-row code')].map((c) => c.textContent)).toEqual([window.location.origin + '/webhooks/generic/50', 'SECRETO-NUEVO-50']);
    expect(dialog.textContent).toContain('se muestra una sola vez');
    await click(dialog.querySelector('button[aria-label="Copiar secreto"]'));
    await click(dialog.querySelector('button[aria-label="Copiar url del webhook"]'));
    expect(copied).toEqual(['SECRETO-NUEVO-50', window.location.origin + '/webhooks/generic/50']);
    expect(globalThis.__nav.calls.at(-1)[1]).toContain('conexion=50'); // queda abierta en el panel

    // Al cerrar, el secreto desaparece de la pantalla y no quedó guardado en ninguna parte.
    await click(modalButton('Listo'));
    expect(document.body.textContent).not.toContain('SECRETO-NUEVO-50');
    expect(storageDump()).not.toContain('SECRETO-NUEVO-50');
    expect(host.querySelectorAll('.connections-list tbody tr').length).toBe(7);
  });

  it('Conectar cliente: toma empresa, tipo y proveedor de los filtros; el error del servidor queda en el formulario', async () => {
    h.failCreate = new Error('El courier recibelo no existe o está inactivo.');
    await mount('tab=clientes&empresa=1&tipo=courier&proveedor=starken');
    await click(button(host, 'Conectar cliente'));
    expect([...document.querySelectorAll('.form-modal select')].map((x) => x.value)).toEqual(['1', 'courier', 'starken']);
    await click(modalButton('Conectar'));
    expect(document.querySelector('.form-modal-error').textContent).toContain('no existe o está inactivo');
    expect(document.querySelector('.form-modal').textContent).toContain('Conectar cliente'); // sigue abierto
  });

  it('Rotar secreto: con confirmación; el secreto nuevo se muestra una sola vez', async () => {
    await mount('tab=clientes&conexion=1');
    const panel = host.querySelector('.clients-panel');
    await click(button(panel, 'Rotar'));
    expect(h.calls.some(([m]) => m === 'POST')).toBe(false);
    expect(document.querySelector('.form-modal').textContent).toContain('Rotar secreto de Andes Outdoor SpA · Mercado Libre');
    expect(document.querySelector('.form-modal').textContent).toContain('deja de funcionar de inmediato');
    await click(modalButton('Rotar secreto'));
    expect(h.calls.filter(([m]) => m === 'POST')).toEqual([['POST', '/v1/integrations/1/rotate-secret', undefined]]);
    const dialog = document.querySelector('.form-modal');
    expect(dialog.textContent).toContain('Secreto nuevo');
    expect([...dialog.querySelectorAll('.secret-row code')].map((c) => c.textContent)).toEqual([window.location.origin + '/webhooks/mercadolibre/1', 'SECRETO-ROTADO-1']);
    await click(modalButton('Listo'));
    expect(document.body.textContent).not.toContain('SECRETO-ROTADO-1');
    expect(storageDump()).not.toContain('SECRETO-ROTADO-1');
    expect(host.querySelector('.clients-panel code[aria-label="Secreto oculto"]').textContent).toMatch(/^•+$/);
  });

  it('Shopify por consulta: token al conectar, sin guardarlo en el navegador', async () => {
    await mount('tab=clientes');
    await click(button(host, 'Conectar cliente'));
    const fields = () => [...document.querySelectorAll('.form-modal select')];
    await setValue(fields()[0], '1'); await setValue(fields()[2], 'shopify');
    const token = document.querySelector('.form-modal input[type="password"]');
    expect(token, 'campo del token').toBeTruthy();
    await setValue(token, ' token_mock_cliente_16 ');
    await click(modalButton('Conectar'));
    expect(h.calls.find(([m, p]) => m === 'POST' && p === '/v1/integrations')[2]).toEqual({ companyId: 1, kind: 'channel', provider: 'shopify', accessToken: 'token_mock_cliente_16' });
    expect(storageDump()).not.toContain('token_mock_cliente_16');
    // API Nexus no pide token.
    await click(modalButton('Listo'));
    await click(button(host, 'Conectar cliente'));
    await setValue(fields()[2], 'generic');
    expect(document.querySelector('.form-modal input[type="password"]')).toBeNull();
  });

  it('panel de una conexión consultada: última consulta, sincronizar ahora, token y últimos eventos', async () => {
    h.integrations.push(conn(7, { provider: 'shopify', channel: 'shopify', syncMode: 'poll', hasAccessToken: true,
      lastSyncAt: '2026-11-18T15:00:00Z', lastSyncNew: 3, lastSyncError: 'el canal rechazó el token de acceso', events24h: 4, errors24h: 1 }));
    h.events['7'] = [
      { id: 2, externalId: '3802188688770', status: 'error', error: 'la comuna es obligatoria', orderId: null, attempts: 1, receivedAt: '2026-11-18T15:00:01Z', processedAt: '2026-11-18T15:00:02Z' },
      { id: 1, externalId: '3802188688769', status: 'processed', orderId: 41, attempts: 1, receivedAt: '2026-11-18T15:00:01Z', processedAt: '2026-11-18T15:00:02Z' },
    ];
    await mount('tab=clientes&conexion=7');
    const panel = host.querySelector('.clients-panel');
    expect(panel.textContent).toContain('Nexus consulta el canal cada pocos minutos');
    expect(panel.textContent).toContain('18/11/2026 12:00 hrs · 3 nuevas');
    expect(panel.textContent).toContain('el canal rechazó el token de acceso');
    expect(panel.textContent).toContain('Últimas 24 h: 4 eventos · 1 con error');
    expect([...panel.querySelectorAll('.connection-events .badge')].map((b) => b.textContent)).toEqual(['Error', 'Orden creada']);
    expect(panel.textContent).toContain('la comuna es obligatoria');
    expect(panel.querySelector('.connection-events a').getAttribute('href')).toBe('/ordenes/41');

    await click(button(panel, 'Sincronizar ahora'));
    expect(h.calls.filter(([m]) => m === 'POST')).toEqual([['POST', '/v1/integrations/7/sync', undefined]]);
    expect(panel.textContent).toContain('2 órdenes nuevas de 3 pagadas.');

    await setValue(panel.querySelector('input[type="password"]'), 'token_nuevo');
    await click(button(panel, 'Guardar'));
    expect(h.calls.filter(([m]) => m === 'PUT')).toEqual([['PUT', '/v1/integrations/7/access-token', { accessToken: 'token_nuevo' }]]);
    expect(panel.querySelector('input[type="password"]').value).toBe('');
    await click(button(host.querySelector('.clients-panel'), 'Quitar'));
    expect(h.calls.filter(([m]) => m === 'PUT').at(-1)).toEqual(['PUT', '/v1/integrations/7/access-token', { accessToken: '' }]);
    expect(storageDump()).not.toContain('token_nuevo');
  });
});
