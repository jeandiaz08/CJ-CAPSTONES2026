package postgres_test

// QA-07 (inspección de código, Sprint 3): pruebas de integración que respaldan
// las decisiones de IC-02 (reserva de la última unidad) e IC-04 (búsqueda con
// comodines). Usan su propia empresa y la limpian al terminar.

import (
	"context"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nexuswst/orders-service/internal/adapters/outbound/postgres"
	"github.com/nexuswst/orders-service/internal/domain"
	"github.com/nexuswst/orders-service/internal/ports"
)

func qa07DB(t *testing.T) (*pgxpool.Pool, int64) {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL habilita PostgreSQL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	var company int64
	n := time.Now().UnixNano()
	if err := db.QueryRow(ctx, `INSERT INTO companies (name, tax_id) VALUES ($1, $2) RETURNING id`,
		fmt.Sprintf("QA07 %d", n), fmt.Sprintf("QA07-%d", n)).Scan(&company); err != nil {
		db.Close()
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ids := `SELECT id FROM orders WHERE company_id=$1`
		for _, q := range []string{
			`DELETE FROM order_events WHERE order_id IN (` + ids + `)`,
			`DELETE FROM order_stock_lines WHERE order_id IN (` + ids + `)`,
			`DELETE FROM job_outbox WHERE order_id IN (` + ids + `)`,
			`DELETE FROM order_items WHERE order_id IN (` + ids + `)`,
			`DELETE FROM orders WHERE company_id=$1`,
			`DELETE FROM stock_committed WHERE company_id=$1`,
			`DELETE FROM products WHERE company_id=$1`,
			`DELETE FROM companies WHERE id=$1`,
		} {
			if _, err := db.Exec(context.Background(), q, company); err != nil {
				t.Logf("limpieza: %v", err)
			}
		}
		db.Close()
	})
	return db, company
}

func qa07Order(t *testing.T, repo *postgres.Repository, company int64, ref, recipient string, items ...domain.Item) domain.Order {
	t.Helper()
	o, err := domain.NewOrder(domain.Draft{CompanyID: company, ExternalRef: ref, Channel: "manual", Courier: "starken",
		DispatchType: "domicilio", Items: items,
		Destination: domain.Destination{RecipientName: recipient, AddressLine: "Calle QA 7", Commune: "Santiago"}}, "manual")
	if err != nil {
		t.Fatal(err)
	}
	o, err = repo.Create(context.Background(), o, "system:qa07", nil)
	if err != nil {
		t.Fatal(err)
	}
	return o
}

// IC-02: dos órdenes piden la ÚLTIMA unidad al mismo tiempo. FinishValidation
// bloquea el comprometido por SKU: solo una queda Validada y la otra Anulada
// sin stock; el comprometido no puede pasar de lo que hay en Invas.
func TestQA07LastUnitIsReservedOnce(t *testing.T) {
	db, company := qa07DB(t)
	ctx := context.Background()
	repo := postgres.NewRepository(db)
	if _, err := db.Exec(ctx, `INSERT INTO products (company_id, sku, description) VALUES ($1,'QA07-ULTIMA','Última unidad')`, company); err != nil {
		t.Fatal(err)
	}
	const rounds = 5 // se repite para que la carrera ocurra de verdad
	for r := 0; r < rounds; r++ {
		a := qa07Order(t, repo, company, fmt.Sprintf("QA07-A-%d", r), "Ana", domain.Item{SKU: "QA07-ULTIMA", Quantity: 1})
		b := qa07Order(t, repo, company, fmt.Sprintf("QA07-B-%d", r), "Beto", domain.Item{SKU: "QA07-ULTIMA", Quantity: 1})
		if _, err := db.Exec(ctx, `UPDATE orders SET status='validating' WHERE id = ANY($1)`, []int64{a.ID, b.ID}); err != nil {
			t.Fatal(err)
		}
		// Invas informa 1 unidad + lo ya comprometido por rondas anteriores.
		var committed int
		_ = db.QueryRow(ctx, `SELECT COALESCE(SUM(quantity),0) FROM stock_committed WHERE company_id=$1 AND sku='QA07-ULTIMA'`, company).Scan(&committed)
		stock := map[string]int{"QA07-ULTIMA": committed + 1}

		var wg sync.WaitGroup
		results := make([]domain.Order, 2)
		errs := make([]error, 2)
		start := make(chan struct{})
		for i, id := range []int64{a.ID, b.ID} {
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-start
				results[i], errs[i] = repo.FinishValidation(ctx, id, stock)
			}()
		}
		close(start)
		wg.Wait()
		for _, err := range errs {
			if err != nil {
				t.Fatalf("ronda %d: %v", r, err)
			}
		}
		statuses := map[domain.Status]int{}
		for _, o := range results {
			statuses[o.Status]++
		}
		if statuses[domain.StatusValidated] != 1 || statuses[domain.StatusVoided] != 1 {
			t.Fatalf("ronda %d: se esperaba 1 Validada y 1 Anulada, quedó %v", r, statuses)
		}
		var after int
		if err := db.QueryRow(ctx, `SELECT quantity FROM stock_committed WHERE company_id=$1 AND sku='QA07-ULTIMA'`, company).Scan(&after); err != nil {
			t.Fatal(err)
		}
		if after != committed+1 {
			t.Fatalf("ronda %d: comprometido %d, se esperaba %d (sobreventa)", r, after, committed+1)
		}
	}
}

// IC-04: «%» y «_» se buscan como texto, no como comodines.
func TestQA07SearchTreatsWildcardsLiterally(t *testing.T) {
	db, company := qa07DB(t)
	repo := postgres.NewRepository(db)
	item := domain.Item{SKU: "QA07-SKU", Quantity: 1}
	qa07Order(t, repo, company, "QA07_X1", "Cliente Uno", item)
	qa07Order(t, repo, company, "QA07AX1", "Cliente Dos", item)
	qa07Order(t, repo, company, "QA07-CIEN", "Pago 100% listo", item)
	count := func(q string) int {
		t.Helper()
		_, total, err := repo.List(context.Background(), ports.ListFilter{CompanyIDs: []int64{company}, Search: q, View: ports.ViewAll, Limit: 50})
		if err != nil {
			t.Fatal(err)
		}
		return total
	}
	for q, want := range map[string]int{
		"QA07_X": 1, // antes calzaba también con «QA07AX1»
		"%":      1, // antes devolvía todas las órdenes
		"100%":   1,
		"QA07":   3,
	} {
		if got := count(q); got != want {
			t.Errorf("buscar %q: %d órdenes, se esperaba %d", q, got, want)
		}
	}
}
