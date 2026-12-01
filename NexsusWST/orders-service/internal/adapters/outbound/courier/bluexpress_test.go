package courier

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/nexuswst/orders-service/internal/domain"
)

func bxServer(t *testing.T, labelB64 string, status int) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/cmkin/customer/corp/emission/v1/emission" || r.Method != http.MethodPost {
			t.Errorf("ruta: %s %s", r.Method, r.URL.Path)
		}
		if r.Header.Get("Authorization") != "Bearer tok" || r.Header.Get("x-api-key") != "key" {
			w.WriteHeader(401)
			fmt.Fprint(w, `{"status":401,"title":"Unauthorized","detail":"Invalid credentials"}`)
			return
		}
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		refs, _ := body["references"].([]any)
		if len(refs) != 1 || refs[0] != "REF-9" || body["clientAccount"] != "96787360-1-8" {
			t.Errorf("cuerpo: references=%v clientAccount=%v", body["references"], body["clientAccount"])
		}
		// Como el mock: districtId obligatorio en retiro y entrega.
		for _, side := range []string{"pickup", "dropoff"} {
			loc, _ := body[side].(map[string]any)["location"].(map[string]any)
			if loc["districtId"] == "" || loc["districtId"] == nil {
				w.WriteHeader(400)
				fmt.Fprintf(w, `{"title":"Bad Request","status":400,"detail":"%s.Location.DistrictID required"}`, side)
				return
			}
		}
		if pk, _ := body["packages"].([]any); len(pk) != 2 {
			t.Errorf("un paquete por bulto: %v", body["packages"])
		}
		if status != 201 {
			w.WriteHeader(status)
			fmt.Fprint(w, `{"title":"Internal Server Error","status":500,"detail":"Error sending message to endpoint"}`)
			return
		}
		w.WriteHeader(201)
		fmt.Fprintf(w, `{"trackingNumber":"7108580658","labels":{"contenido":%q}}`, labelB64)
	}))
	t.Cleanup(srv.Close)
	return srv
}

func bxOrder() (domain.Order, []domain.Package) {
	o := domain.Order{ID: 9, CompanyID: 1, ExternalRef: "REF-9", Courier: "blueexpress",
		Destination: domain.Destination{RecipientName: "Ana", AddressLine: "Calle 1 123", Commune: "Santiago"}}
	return o, []domain.Package{{Code: "NX-9-1"}, {Code: "NX-9-2"}}
}

func TestBlueExpressLabel(t *testing.T) {
	o, pk := bxOrder()
	cfg := BlueExpressConfig{AccessToken: "tok", APIKey: "key", ClientAccount: "96787360-1-8", PickupDistrictID: "ZLY", PickupAgencyID: "41"}

	// Sin etiqueta del courier (como el mock): Nexus arma la etiqueta con el seguimiento real.
	cfg.BaseURL = bxServer(t, "", 201).URL
	pdf, tracking, err := NewBlueExpress(cfg).Label(context.Background(), o, pk, 1)
	if err != nil || tracking != "7108580658" || !bytes.HasPrefix(pdf, []byte("%PDF")) || !bytes.Contains(pdf, []byte("7108580658")) {
		t.Fatalf("sin etiqueta: %v %q", err, tracking)
	}
	if bytes.Contains(pdf, []byte("SIMULACION")) {
		t.Error("la etiqueta con seguimiento real no debe decir SIMULACION")
	}

	// Con etiqueta del courier: se usa tal cual.
	courierPDF := []byte("%PDF-1.4 etiqueta del courier")
	cfg.BaseURL = bxServer(t, base64.StdEncoding.EncodeToString(courierPDF), 201).URL
	pdf, _, err = NewBlueExpress(cfg).Label(context.Background(), o, pk, 1)
	if err != nil || !bytes.Equal(pdf, courierPDF) {
		t.Fatalf("con etiqueta: %v %q", err, pdf)
	}

	// Errores: credenciales y caída del courier (el reintento de etiquetas lo vuelve a pedir).
	cfg.BaseURL = bxServer(t, "", 500).URL
	if _, _, err := NewBlueExpress(cfg).Label(context.Background(), o, pk, 1); err == nil || !strings.Contains(err.Error(), "HTTP 500") {
		t.Errorf("500: %v", err)
	}
	bad := cfg
	bad.APIKey = "otra"
	if _, _, err := NewBlueExpress(bad).Label(context.Background(), o, pk, 1); err == nil || !strings.Contains(err.Error(), "credenciales") {
		t.Errorf("401: %v", err)
	}
}

func TestRouter(t *testing.T) {
	sim := NewSimulated(0)
	r := NewRouter(sim)
	cfg := BlueExpressConfig{AccessToken: "tok", APIKey: "key", ClientAccount: "96787360-1-8", PickupDistrictID: "ZLY", BaseURL: bxServer(t, "", 201).URL}
	r.Use("blueexpress", NewBlueExpress(cfg))
	o, pk := bxOrder()
	if _, tr, err := r.Label(context.Background(), o, pk, 1); err != nil || tr != "7108580658" {
		t.Fatalf("blueexpress va por la API: %v %q", err, tr)
	}
	o.Courier = "starken"
	if pdf, tr, err := r.Label(context.Background(), o, pk, 1); err != nil || !strings.HasPrefix(tr, "SIM") || !bytes.Contains(pdf, []byte("SIMULACION")) {
		t.Fatalf("starken sigue simulado: %v %q", err, tr)
	}
}

func TestBlueExpressDropoffDistrict(t *testing.T) {
	b := NewBlueExpress(BlueExpressConfig{PickupDistrictID: "ZLY", PickupAgencyID: "41",
		Districts: ParseDistricts(" Ñuñoa = NUN , Santiago=STG,mala")})
	cases := map[string][2]string{"Ñuñoa": {"NUN", "41"}, "nunoa": {"NUN", "41"}, "SANTIAGO": {"STG", "41"}, "Maipú": {"ZLY", "41"}}
	for commune, want := range cases {
		if d, a := b.dropoffDistrict(commune); d != want[0] || a != want[1] {
			t.Errorf("%s: %s/%s, se esperaba %v", commune, d, a, want)
		}
	}
	b.cfg.DropoffDistrictID, b.cfg.DropoffAgencyID = "DEF", "9"
	if d, a := b.dropoffDistrict("Maipú"); d != "DEF" || a != "9" {
		t.Errorf("por defecto: %s/%s", d, a)
	}
}
