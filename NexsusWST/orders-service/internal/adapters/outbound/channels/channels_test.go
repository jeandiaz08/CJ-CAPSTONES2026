package channels

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Servidor con el contrato del API Mock de Ismael (PDF del 09-11-2026): mismas rutas,
// cabeceras y estructuras. El token válido es token_mock_cliente_16.
func mockServer(t *testing.T, mlTotal int) (*httptest.Server, *int) {
	t.Helper()
	shipmentCalls := 0
	mux := http.NewServeMux()
	mux.HandleFunc("GET /admin/api/{version}/orders.json", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Shopify-Access-Token") != "token_mock_cliente_16" {
			w.WriteHeader(401)
			fmt.Fprint(w, `{"errors":"[API] Invalid API key or access token"}`)
			return
		}
		if r.URL.Query().Get("financial_status") != "paid" || r.PathValue("version") != "2026-10" {
			t.Errorf("consulta Shopify inesperada: %s", r.URL)
		}
		fmt.Fprint(w, `{"orders":[
		  {"id":3802188688769,"order_number":1001,"name":"#1001","financial_status":"paid","note":"Dejar en conserjería",
		   "customer":{"id":1,"first_name":"Ana","last_name":"Pérez","email":"ana@example.test"},
		   "shipping_address":{"name":"Ana Pérez","address1":"Calle de Prueba 101","address2":"Depto 5","city":"Santiago","province_code":"RM","phone":"+56911112222"},
		   "line_items":[{"id":1,"sku":"SKU-001","quantity":3,"price":"25000.00"},{"id":2,"sku":"SKU-002","quantity":0}]},
		  {"id":3802188688770,"order_number":1002,"name":"#1002","financial_status":"pending","line_items":[{"sku":"SKU-003","quantity":1}]}
		]}`)
	})
	mux.HandleFunc("GET /marketplace/orders/search", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer token_mock_cliente_16" {
			w.WriteHeader(401)
			fmt.Fprint(w, `{"message":"invalid_token","error":"unauthorized"}`)
			return
		}
		offset := 0
		fmt.Sscan(r.URL.Query().Get("offset"), &offset)
		var res []string
		for i := offset; i < mlTotal && i < offset+50; i++ {
			res = append(res, fmt.Sprintf(`{"id":%d,"config":{"items":[{"id":"MLC1","seller_sku":"SKU-00%d","quantity":1,"unit_price":15990}]},
			  "orders":[{"id":%d}],"shipment":{"id":%d}}`, 4519331662000+i, i%9+1, 3089645469700+i, 6872442424400+i))
		}
		fmt.Fprintf(w, `{"paging":{"total":%d,"offset":%d,"limit":50},"results":[%s]}`, mlTotal, offset, strings.Join(res, ","))
	})
	mux.HandleFunc("GET /marketplace/shipments/{id}", func(w http.ResponseWriter, r *http.Request) {
		shipmentCalls++
		if r.Header.Get("x-format-new") != "true" {
			t.Error("falta x-format-new")
		}
		fmt.Fprintf(w, `{"id":%s,"status":"ready_to_ship","tracking_number":"ML0%s",
		  "destination":{"type":"buying_address","receiver_name":"Cliente de prueba","receiver_phone":"+56933334444",
		    "shipping_address":{"address_line":"Calle de Prueba 101","city":{"id":"CL-RM-SCL","name":"Providencia"}}}}`, r.PathValue("id"), r.PathValue("id"))
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv, &shipmentCalls
}

func TestShopifyPoll(t *testing.T) {
	srv, _ := mockServer(t, 0)
	p := New(Config{ShopifyURL: srv.URL + "/"})
	if !p.Supports("shopify") || p.Supports("mercadolibre") || p.Supports("generic") {
		t.Fatal("Supports: solo los canales con URL")
	}
	got, err := p.PollOrders(context.Background(), "shopify", "token_mock_cliente_16")
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 {
		t.Fatalf("solo la orden pagada: %d", len(got))
	}
	o := got[0]
	d := o.Draft
	if o.ExternalID != "3802188688769" || d.ExternalRef != "3802188688769" {
		t.Errorf("referencia: %q / %q", o.ExternalID, d.ExternalRef)
	}
	if d.RecipientName != "Ana Pérez" || d.AddressLine != "Calle de Prueba 101 Depto 5" || d.Commune != "Santiago" ||
		d.RegionCode != "RM" || d.RecipientPhone != "+56911112222" || d.RecipientEmail != "ana@example.test" {
		t.Errorf("destino: %+v", d.Destination)
	}
	if len(d.Items) != 1 || d.Items[0].SKU != "SKU-001" || d.Items[0].Quantity != 3 {
		t.Errorf("productos (sin las líneas en 0): %+v", d.Items)
	}
	if !strings.Contains(d.CustomerNotes, "Shopify #1001") || !strings.Contains(d.CustomerNotes, "conserjería") {
		t.Errorf("notas: %q", d.CustomerNotes)
	}
	if _, err := p.PollOrders(context.Background(), "shopify", "token_invalido"); !errors.Is(err, ErrUnauthorized) {
		t.Errorf("token inválido: %v", err)
	}
	if _, err := p.PollOrders(context.Background(), "shopify", " "); err == nil {
		t.Error("sin token debe fallar sin llamar al canal")
	}
}

func TestMercadoLibrePoll(t *testing.T) {
	srv, calls := mockServer(t, 120) // tres páginas de 50
	p := New(Config{MercadoLibreURL: srv.URL})
	got, err := p.PollOrders(context.Background(), "mercadolibre", "token_mock_cliente_16")
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 120 || *calls != 120 {
		t.Fatalf("órdenes %d, despachos consultados %d; se esperaban 120", len(got), *calls)
	}
	d := got[0].Draft
	if got[0].ExternalID != "3089645469700" || d.ExternalRef != "3089645469700" || d.Courier != "mercadoenvios" {
		t.Errorf("referencia o courier: %q %q %q", got[0].ExternalID, d.ExternalRef, d.Courier)
	}
	if d.RecipientName != "Cliente de prueba" || d.AddressLine != "Calle de Prueba 101" || d.Commune != "Providencia" || d.RecipientPhone != "+56933334444" {
		t.Errorf("destino desde el despacho: %+v", d.Destination)
	}
	if len(d.Items) != 1 || d.Items[0].SKU != "SKU-001" {
		t.Errorf("productos: %+v", d.Items)
	}
	if !strings.Contains(d.CustomerNotes, "seguimiento ML06872442424400") {
		t.Errorf("notas: %q", d.CustomerNotes)
	}
	if _, err := p.PollOrders(context.Background(), "mercadolibre", "otro"); !errors.Is(err, ErrUnauthorized) {
		t.Errorf("token inválido: %v", err)
	}
}

func TestChannelErrorsDoNotLeakToken(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(500)
		fmt.Fprint(w, `{"error":{"status":500,"detail":"falla"}}`)
	}))
	defer srv.Close()
	_, err := New(Config{ShopifyURL: srv.URL}).PollOrders(context.Background(), "shopify", "secreto-123")
	if err == nil || strings.Contains(err.Error(), "secreto-123") || !strings.Contains(err.Error(), "HTTP 500") {
		t.Fatalf("error: %v", err)
	}
}
