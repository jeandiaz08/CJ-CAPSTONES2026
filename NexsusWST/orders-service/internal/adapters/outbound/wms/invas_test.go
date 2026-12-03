package wms

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/nexuswst/orders-service/internal/domain"
)

func TestInvasUpload(t *testing.T) {
	loaded := map[string]bool{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/invas/rest/os/upload" {
			t.Errorf("ruta: %s", r.URL.Path)
		}
		if r.Header.Get("X-Mock-Scenario") == "server_error" {
			w.WriteHeader(500)
			fmt.Fprint(w, `{"error":"1","mensaje":"Error interno al cargar la orden de salida"}`)
			return
		}
		var body struct {
			Usuario, Password string
			OS                struct {
				IDOs            string `json:"idOs"`
				Sitio           string `json:"sitio"`
				TipoOs          string `json:"tipoOs"`
				FechaPactada    string `json:"fechaPactada"`
				ListaTipoInsumo []struct {
					Producto          string `json:"producto"`
					UnidadesOrdenadas string `json:"unidadesOrdenadas"`
				} `json:"listaTipoInsumo"`
			} `json:"os"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body.Usuario != "u" || body.Password != "p" {
			w.WriteHeader(401)
			fmt.Fprint(w, `{"error":"1","mensaje":"Usuario o password inválido"}`)
			return
		}
		if body.OS.IDOs == "" || body.OS.Sitio == "" || body.OS.TipoOs == "" || len(body.OS.FechaPactada) != 10 ||
			len(body.OS.ListaTipoInsumo) != 2 || body.OS.ListaTipoInsumo[1].UnidadesOrdenadas != "4" {
			w.WriteHeader(400)
			fmt.Fprintf(w, `{"error":"1","mensaje":"campos obligatorios: %+v"}`, body.OS)
			return
		}
		if loaded[body.OS.IDOs] {
			w.WriteHeader(409)
			fmt.Fprint(w, `{"error":"1","mensaje":"La orden de salida ya existe"}`)
			return
		}
		loaded[body.OS.IDOs] = true
		fmt.Fprint(w, `{"error":"","mensaje":"Orden de salida cargada correctamente"}`)
	}))
	defer srv.Close()
	log := slog.New(slog.DiscardHandler)
	sim := NewSimulated(log)
	o := domain.Order{ID: 77, CompanyID: 3, ExternalRef: "R-77", Courier: "blueexpress",
		Items: []domain.Item{{SKU: "SKU-1", Quantity: 1}, {SKU: "SKU-2", Quantity: 4}}}

	v := NewInvas(InvasConfig{BaseURL: srv.URL + "/", User: "u", Password: "p"}, sim, log)
	if !v.Configured() {
		t.Fatal("configurado")
	}
	ref, err := v.AssignToWave(context.Background(), o, "OLA-1")
	if err != nil || ref != "NX-77" {
		t.Fatalf("carga: %v %q", err, ref)
	}
	// Reintento del trabajo: Invas ya la tiene (409) y se da por cargada, sin duplicar.
	if ref, err = v.AssignToWave(context.Background(), o, "OLA-1"); err != nil || ref != "NX-77" {
		t.Fatalf("reintento: %v %q", err, ref)
	}
	bad := NewInvas(InvasConfig{BaseURL: srv.URL, User: "u", Password: "x"}, sim, log)
	if _, err := bad.AssignToWave(context.Background(), o, "OLA-1"); err == nil || !strings.Contains(err.Error(), "contraseña") {
		t.Errorf("credenciales: %v", err)
	}
	if _, err := v.AssignToWave(context.Background(), domain.Order{ID: 1}, "OLA-1"); err == nil {
		t.Error("sin productos no se carga")
	}
	// Stock, olas y preparación siguen en el simulado.
	if waves, err := v.ListWaves(context.Background()); err != nil || len(waves) == 0 {
		t.Errorf("olas: %v", err)
	}
	if NewInvas(InvasConfig{BaseURL: srv.URL}, sim, log).Configured() {
		t.Error("sin credenciales no está configurado")
	}
}
