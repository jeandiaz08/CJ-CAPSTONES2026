package application

import (
	"context"
	"encoding/json"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/nexuswst/orders-service/internal/domain"
	"github.com/nexuswst/orders-service/internal/ports"
	"github.com/nexuswst/orders-service/internal/shared/tenant"
)

// Consulta periódica de canales (API Mock de Ismael, reunión del 12-11-2026).
//
// Shopify y Mercado Libre no avisan por webhook en el mock: Nexus va a buscar las
// órdenes pagadas de cada cliente con su token. Cada orden nueva entra por la MISMA
// bandeja que los webhooks (webhook_inbox → trabajo process_webhook), así que:
//   - no se duplica (una orden ya consultada no vuelve a entrar, y la orden tiene
//     clave única empresa + canal + referencia);
//   - pasa por la misma validación automática que cualquier orden.
// Los webhooks siguen funcionando igual.

const (
	defaultChannelSyncEvery = 5 * time.Minute
	maxAccessToken          = 500
	syncEventsLimit         = 20
)

// pollable: la conexión puede consultarse (canal con adaptador de consulta configurado).
func (s *Service) pollable(i ports.Integration) bool {
	return i.Kind == "channel" && s.Pollers != nil && s.Pollers.Supports(i.Provider)
}

func (s *Service) checkAccessToken(i ports.Integration, token string) error {
	if i.Kind != "channel" || (i.Provider != "shopify" && i.Provider != "mercadolibre") {
		return fail(domain.ErrInvalid, "El token de acceso solo aplica a los canales Shopify y Mercado Libre.")
	}
	if utf8.RuneCountInString(token) > maxAccessToken || strings.ContainsAny(token, " \t\r\n") {
		return fail(domain.ErrInvalid, "Token de acceso inválido (sin espacios, hasta %d caracteres).", maxAccessToken)
	}
	return nil
}

// SetIntegrationAccessToken guarda el token del canal del cliente ("" lo borra). Solo Administrador.
func (s *Service) SetIntegrationAccessToken(ctx context.Context, id tenant.Identity, scope []int64, integrationID int64, token string) (IntegrationWithSecret, error) {
	if !id.HasRole(tenant.RoleAdmin) {
		return IntegrationWithSecret{}, domain.ErrForbidden
	}
	in, err := s.integrationInScope(ctx, scope, integrationID)
	if err != nil {
		return IntegrationWithSecret{}, err
	}
	token = strings.TrimSpace(token)
	enc := ""
	if token != "" {
		if err := s.checkAccessToken(in, token); err != nil {
			return IntegrationWithSecret{}, err
		}
		if enc, err = s.Secrets.Seal(token); err != nil {
			return IntegrationWithSecret{}, err
		}
	}
	if err := s.Integrations.SetAccessToken(ctx, in.ID, enc); err != nil {
		return IntegrationWithSecret{}, err
	}
	in.AccessTokenEnc, in.HasAccessToken, in.LastSyncError = enc, enc != "", ""
	return s.withSecret(in, ""), nil
}

// SyncResult - resultado de una consulta al canal.
type SyncResult struct {
	NewOrders int    `json:"newOrders"`
	Seen      int    `json:"seen"`
	Error     string `json:"error,omitempty"`
}

// SyncIntegrationNow consulta el canal ahora («Sincronizar ahora»). Solo Administrador.
func (s *Service) SyncIntegrationNow(ctx context.Context, id tenant.Identity, scope []int64, integrationID int64) (SyncResult, error) {
	if !id.HasRole(tenant.RoleAdmin) {
		return SyncResult{}, domain.ErrForbidden
	}
	in, err := s.integrationInScope(ctx, scope, integrationID)
	if err != nil {
		return SyncResult{}, err
	}
	if !in.Active {
		return SyncResult{}, fail(domain.ErrConflict, "La conexión está deshabilitada.")
	}
	if !s.pollable(in) {
		return SyncResult{}, fail(domain.ErrInvalid, "Esta conexión no se consulta: recibe sus órdenes por webhook.")
	}
	if !in.HasAccessToken {
		return SyncResult{}, fail(domain.ErrInvalid, "Falta el token de acceso del canal del cliente.")
	}
	return s.syncIntegration(ctx, in), nil
}

// IntegrationEvents - últimos avisos u órdenes consultadas de la conexión (M9).
func (s *Service) IntegrationEvents(ctx context.Context, id tenant.Identity, scope []int64, integrationID int64) ([]ports.InboxEvent, error) {
	if !id.HasRole(tenant.RoleAdmin) {
		return nil, domain.ErrForbidden
	}
	if _, err := s.integrationInScope(ctx, scope, integrationID); err != nil {
		return nil, err
	}
	return s.Integrations.Events(ctx, integrationID, syncEventsLimit)
}

// syncIntegration consulta el canal y deja en la bandeja solo las órdenes nuevas.
// Nunca devuelve error: el resultado queda en la conexión (última sincronización).
func (s *Service) syncIntegration(ctx context.Context, in ports.Integration) SyncResult {
	res := SyncResult{}
	finish := func(errMsg string) SyncResult {
		res.Error = errMsg
		if err := s.Integrations.MarkSync(ctx, in.ID, res.NewOrders, errMsg); err != nil {
			s.Log.Warn("registrar sincronización", "integration_id", in.ID, "err", err)
		}
		return res
	}
	token, err := s.Secrets.Open(in.AccessTokenEnc)
	if err != nil {
		return finish("no se pudo leer el token guardado: " + err.Error())
	}
	orders, err := s.Pollers.PollOrders(ctx, in.Provider, token)
	if err != nil {
		s.Log.Warn("consulta al canal", "integration_id", in.ID, "provider", in.Provider, "err", err)
		return finish(err.Error())
	}
	res.Seen = len(orders)
	ids := make([]string, 0, len(orders))
	for _, o := range orders {
		ids = append(ids, o.ExternalID)
	}
	known, err := s.Integrations.KnownExternalIDs(ctx, in.ID, ids)
	if err != nil {
		return finish("no se pudo revisar la bandeja: " + err.Error())
	}
	var errs []string
	for _, o := range orders {
		if o.ExternalID == "" || known[o.ExternalID] {
			continue
		}
		known[o.ExternalID] = true // por si el canal repite una orden en la misma respuesta
		payload, err := json.Marshal(polledPayload(o.Draft))
		if err != nil {
			errs = append(errs, err.Error())
			continue
		}
		if _, _, err := s.Integrations.Receive(ctx, in.Provider, in.ID, o.ExternalID, string(payload)); err != nil {
			errs = append(errs, "orden "+o.ExternalID+": "+err.Error())
			continue
		}
		res.NewOrders++
	}
	if len(errs) > 0 {
		return finish(strings.Join(errs, "; "))
	}
	return finish("")
}

// polledPayload - la orden consultada en el formato de la bandeja (el mismo del webhook
// «generic»), marcada como consultada.
func polledPayload(d domain.Draft) map[string]any {
	return map[string]any{
		"source": "poll", "externalRef": d.ExternalRef, "courier": d.Courier,
		"recipientName": d.RecipientName, "recipientPhone": d.RecipientPhone, "recipientEmail": d.RecipientEmail,
		"addressLine": d.AddressLine, "commune": d.Commune, "regionCode": d.RegionCode,
		"dispatchType": d.DispatchType, "customerNotes": d.CustomerNotes, "items": d.Items,
	}
}

// ChannelSync - trabajo programado que consulta los canales con token (cada CHANNEL_SYNC_EVERY).
type ChannelSync struct{ svc *Service }

func NewChannelSync(svc *Service) *ChannelSync { return &ChannelSync{svc: svc} }

// RunOnce consulta las conexiones cuya última sincronización ya venció.
func (c *ChannelSync) RunOnce(ctx context.Context) {
	s := c.svc
	if s.Pollers == nil {
		return
	}
	every := s.ChannelSyncEvery
	if every <= 0 {
		every = defaultChannelSyncEvery
	}
	list, err := s.Integrations.List(ctx, nil)
	if err != nil {
		s.Log.Warn("listar integraciones para consultar", "err", err)
		return
	}
	now := s.now()
	for _, in := range list {
		if ctx.Err() != nil {
			return
		}
		if !in.Active || !in.HasAccessToken || !s.pollable(in) {
			continue
		}
		if in.LastSyncAt != nil && now.Sub(*in.LastSyncAt) < every {
			continue
		}
		r := s.syncIntegration(ctx, in)
		if r.NewOrders > 0 || r.Error != "" {
			s.Log.Info("canal consultado", "integration_id", in.ID, "provider", in.Provider,
				"vistas", r.Seen, "nuevas", r.NewOrders, "error", r.Error)
		}
	}
}
