package application

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/nexuswst/orders-service/internal/domain"
	"github.com/nexuswst/orders-service/internal/ports"
)

// DEF-PLN-020 (H-02 criterio 2): lo tomado por un usuario deshabilitado vuelve a la bandeja.

type sweepFulfillment struct {
	ports.FulfillmentRepository
	pending []domain.Order
}

func (f *sweepFulfillment) PackingClaimsOfInactiveUsers(context.Context, int) ([]domain.Order, error) {
	return f.pending, nil
}

type sweepMove struct {
	id        int64
	from, to  domain.Status
	ev        domain.Event
	actor     string
	reason    string
	claimedBy *int64
}

type sweepOrders struct {
	ports.OrderRepository
	conflict int64
	moves    []sweepMove
	changed  int
}

func (r *sweepOrders) Transition(_ context.Context, o domain.Order, from domain.Status, ev domain.Event, actor, reason string, _ ports.TransitionOpts) (domain.Order, error) {
	if o.ID == r.conflict {
		return domain.Order{}, domain.ErrConflict // otra persona la tomó antes
	}
	r.moves = append(r.moves, sweepMove{o.ID, from, o.Status, ev, actor, reason, o.ClaimedBy})
	return o, nil
}
func (r *sweepOrders) OrderChanged(context.Context, domain.Order) { r.changed++ }
func (r *sweepOrders) Notify(context.Context, ports.Notification) {}

func TestClaimSweeperReleasesInactiveClaims(t *testing.T) {
	gone, now := int64(951), time.Now()
	packing := func(id int64) domain.Order {
		return domain.Order{ID: id, Status: domain.StatusPacking, ClaimedBy: &gone, ClaimedAt: &now, Version: 3}
	}
	orders := &sweepOrders{conflict: 2}
	ful := &sweepFulfillment{pending: []domain.Order{
		packing(1),
		packing(2), // conflicto de versión: se omite sin error
		{ID: 3, Status: domain.StatusPicked, ClaimedBy: &gone}, // ya no está En empaque
	}}
	NewClaimSweeper(NewService(Deps{Orders: orders, Fulfillment: ful, Notifier: orders})).RunOnce(context.Background())

	if len(orders.moves) != 1 {
		t.Fatalf("movimientos: %+v", orders.moves)
	}
	m := orders.moves[0]
	if m.id != 1 || m.from != domain.StatusPacking || m.to != domain.StatusPicked || m.ev != domain.EvReleasePacking {
		t.Fatalf("transición: %+v", m)
	}
	if m.claimedBy != nil {
		t.Fatalf("la toma debe quedar libre: %v", *m.claimedBy)
	}
	if m.actor != "system:worker" || !strings.Contains(m.reason, "#951") || !strings.Contains(m.reason, "deshabilitado") {
		t.Fatalf("trazabilidad: %q %q", m.actor, m.reason)
	}
	if orders.changed != 1 {
		t.Fatalf("aviso en vivo: %d", orders.changed)
	}
}
