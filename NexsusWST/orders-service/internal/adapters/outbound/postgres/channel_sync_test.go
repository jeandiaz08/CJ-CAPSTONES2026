package postgres_test

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nexuswst/orders-service/internal/adapters/outbound/postgres"
	"github.com/nexuswst/orders-service/internal/application"
	"github.com/nexuswst/orders-service/internal/domain"
	"github.com/nexuswst/orders-service/internal/ports"
	"github.com/nexuswst/orders-service/internal/shared/tenant"
)

type quietNotifier struct{}

func (quietNotifier) OrderChanged(context.Context, domain.Order)           {}
func (quietNotifier) Notify(context.Context, ports.Notification)           {}
func (quietNotifier) Send(context.Context, []string, string, string) error { return nil }

// fakeShop - el canal: devuelve las órdenes pagadas del momento.
type fakeShop struct {
	orders []ports.PolledOrder
	err    error
	token  string
}

func (f *fakeShop) Supports(p string) bool { return p == "shopify" }
func (f *fakeShop) PollOrders(_ context.Context, _, token string) ([]ports.PolledOrder, error) {
	f.token = token
	return f.orders, f.err
}

func shopOrder(ref string) ports.PolledOrder {
	return ports.PolledOrder{ExternalID: ref, Draft: domain.Draft{ExternalRef: ref, DispatchType: "domicilio",
		Destination: domain.Destination{RecipientName: "Ana Pérez", AddressLine: "Calle de Prueba 101", Commune: "Santiago"},
		Items:       []domain.Item{{SKU: "SKU-001", Quantity: 2}}}}
}

// Consulta periódica de Shopify de punta a punta en PostgreSQL: token cifrado, solo
// órdenes nuevas a la bandeja, la orden se crea con el canal y el courier de la
// conexión, una segunda consulta no duplica y la pantalla ve la actividad (M9).
func TestChannelSyncEndToEnd(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL habilita PostgreSQL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var company int64
	if err := db.QueryRow(ctx, `SELECT id FROM companies ORDER BY id LIMIT 1`).Scan(&company); err != nil {
		t.Skip("sin empresas en la base: " + err.Error())
	}
	box, err := application.NewSecretBox(strings.Repeat("ab", 32))
	if err != nil {
		t.Fatal(err)
	}
	integ := postgres.NewIntegrationRepository(db)
	shop := &fakeShop{orders: []ports.PolledOrder{shopOrder("SYNC-T-1"), shopOrder("SYNC-T-2"), shopOrder("SYNC-T-1")}}
	svc := application.NewService(application.Deps{
		Orders: postgres.NewRepository(db), Integrations: integ, Catalog: postgres.NewCatalogReader(db),
		Notifications: postgres.NewNotificationRepository(db), Notifier: quietNotifier{}, Mailer: quietNotifier{},
		Pollers: shop, Secrets: box,
	})
	admin := tenant.Identity{Profile: tenant.Profile{UserID: 1, Role: tenant.RoleAdmin, AllCompanies: true}}

	cleanup := func(id int64) {
		_, _ = db.Exec(ctx, `DELETE FROM job_outbox WHERE type='process_webhook' AND (payload->>'inbox_id')::bigint IN (SELECT id FROM webhook_inbox WHERE integration_id=$1)`, id)
		_, _ = db.Exec(ctx, `DELETE FROM order_events WHERE order_id IN (SELECT id FROM orders WHERE company_id=$1 AND external_ref LIKE 'SYNC-T-%')`, company)
		_, _ = db.Exec(ctx, `DELETE FROM job_outbox WHERE order_id IN (SELECT id FROM orders WHERE company_id=$1 AND external_ref LIKE 'SYNC-T-%')`, company)
		_, _ = db.Exec(ctx, `DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE company_id=$1 AND external_ref LIKE 'SYNC-T-%')`, company)
		_, _ = db.Exec(ctx, `DELETE FROM orders WHERE company_id=$1 AND external_ref LIKE 'SYNC-T-%'`, company)
		_, _ = db.Exec(ctx, `DELETE FROM webhook_inbox WHERE integration_id=$1`, id)
		_, _ = db.Exec(ctx, `DELETE FROM integrations WHERE id=$1`, id)
	}
	cleanup(0)

	// El token solo se acepta en Shopify y Mercado Libre.
	if _, err := svc.CreateIntegration(ctx, admin, ports.Integration{CompanyID: company, Provider: "generic", Kind: "channel"}, "tok"); !errors.Is(err, domain.ErrInvalid) {
		t.Fatalf("token en generic: %v", err)
	}
	created, err := svc.CreateIntegration(ctx, admin, ports.Integration{CompanyID: company, Provider: "shopify", Kind: "channel", DefaultCourier: "starken"}, "token_mock_cliente_16")
	if err != nil {
		t.Fatal(err)
	}
	defer cleanup(created.ID)
	if created.SyncMode != "poll" || !created.HasAccessToken || created.Secret == "" {
		t.Fatalf("conexión creada: %+v", created)
	}
	var stored string
	_ = db.QueryRow(ctx, `SELECT access_token_enc FROM integrations WHERE id=$1`, created.ID).Scan(&stored)
	if stored == "" || strings.Contains(stored, "token_mock") {
		t.Fatalf("el token debe quedar cifrado: %q", stored)
	}

	res, err := svc.SyncIntegrationNow(ctx, admin, nil, created.ID)
	if err != nil || res.Error != "" || res.NewOrders != 2 || res.Seen != 3 || shop.token != "token_mock_cliente_16" {
		t.Fatalf("primera consulta: %+v %v (token %q)", res, err, shop.token)
	}
	events, err := svc.IntegrationEvents(ctx, admin, nil, created.ID)
	if err != nil || len(events) != 2 {
		t.Fatalf("bandeja: %v %+v", err, events)
	}
	for _, e := range events {
		if err := svc.ProcessInbox(ctx, e.ID); err != nil {
			t.Fatal(err)
		}
	}
	var n int
	var channel, courier, src string
	_ = db.QueryRow(ctx, `SELECT count(*), min(channel), min(courier), min(source) FROM orders WHERE company_id=$1 AND external_ref LIKE 'SYNC-T-%'`, company).
		Scan(&n, &channel, &courier, &src)
	if n != 2 || channel != "shopify" || courier != "starken" || src != "webhook" {
		t.Fatalf("órdenes: %d canal=%s courier=%s origen=%s", n, channel, courier, src)
	}

	// Segunda consulta con una orden más: solo entra la nueva.
	shop.orders = append(shop.orders, shopOrder("SYNC-T-3"))
	if res, err = svc.SyncIntegrationNow(ctx, admin, nil, created.ID); err != nil || res.NewOrders != 1 {
		t.Fatalf("segunda consulta: %+v %v", res, err)
	}

	// Error del canal: queda en la conexión y no se pierde lo anterior.
	shop.err = errors.New("el canal rechazó el token de acceso")
	if res, _ = svc.SyncIntegrationNow(ctx, admin, nil, created.ID); res.Error == "" {
		t.Fatal("el error del canal debe informarse")
	}
	list, err := svc.ListIntegrations(ctx, admin, nil)
	if err != nil {
		t.Fatal(err)
	}
	var got application.IntegrationWithSecret
	for _, i := range list {
		if i.ID == created.ID {
			got = i
		}
	}
	if got.LastSyncAt == nil || !strings.Contains(got.LastSyncError, "rechazó") || got.Events24h != 3 || got.LastEventAt == nil || got.Secret != "" {
		t.Fatalf("pantalla: %+v", got)
	}

	// Quitar el token: deja de consultarse.
	if w, err := svc.SetIntegrationAccessToken(ctx, admin, nil, created.ID, ""); err != nil || w.SyncMode != "webhook" || w.HasAccessToken {
		t.Fatalf("quitar token: %+v %v", w, err)
	}
	if _, err := svc.SyncIntegrationNow(ctx, admin, nil, created.ID); !errors.Is(err, domain.ErrInvalid) {
		t.Fatalf("sin token no se consulta: %v", err)
	}
	// Solo Administrador.
	jefe := tenant.Identity{Profile: tenant.Profile{UserID: 2, Role: tenant.RoleJefeOps, AllCompanies: true}}
	if _, err := svc.SyncIntegrationNow(ctx, jefe, nil, created.ID); !errors.Is(err, domain.ErrForbidden) {
		t.Fatalf("jefe: %v", err)
	}
}
