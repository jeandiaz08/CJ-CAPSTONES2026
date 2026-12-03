package wms

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/nexuswst/orders-service/internal/domain"
	"github.com/nexuswst/orders-service/internal/ports"
)

// Invas - carga de la Orden de Salida (OS) en InvasWMS al asignar la ola
// (API Mock de Ismael, 10-11-2026):
//
//	POST {base}/api/invas/rest/os/upload   (usuario y contraseña en el cuerpo; globales de WeStorage)
//
// El mock no expone stock, olas ni avance de preparación: esas consultas siguen
// en el adaptador simulado (rotulado como simulación, DAS §6.3) hasta que Invas
// entregue esos contratos (PV-03).
type InvasConfig struct {
	BaseURL  string
	User     string
	Password string
	Site     string // sitio / bodega de Invas (p. ej. CENTRAL)
	OSType   string // tipoOs (p. ej. TIENDA)
	Company  string // empresa (WESTORAGE)
	HTTP     *http.Client
}

type Invas struct {
	cfg      InvasConfig
	fallback ports.WMSGateway
	log      *slog.Logger
}

var _ ports.WMSGateway = (*Invas)(nil)

func NewInvas(cfg InvasConfig, fallback ports.WMSGateway, log *slog.Logger) *Invas {
	cfg.BaseURL = strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	if cfg.HTTP == nil {
		cfg.HTTP = &http.Client{Timeout: 30 * time.Second}
	}
	if cfg.Site == "" {
		cfg.Site = "CENTRAL"
	}
	if cfg.OSType == "" {
		cfg.OSType = "TIENDA"
	}
	if cfg.Company == "" {
		cfg.Company = "WESTORAGE"
	}
	return &Invas{cfg: cfg, fallback: fallback, log: log.With("adapter", "invas")}
}

// Configured: hay URL y credenciales.
func (v *Invas) Configured() bool {
	return v.cfg.BaseURL != "" && v.cfg.User != "" && v.cfg.Password != ""
}

func (v *Invas) GetStock(ctx context.Context, companyID int64, skus []string) (map[string]int, error) {
	return v.fallback.GetStock(ctx, companyID, skus)
}

func (v *Invas) ListWaves(ctx context.Context) ([]ports.Wave, error) {
	return v.fallback.ListWaves(ctx)
}

func (v *Invas) PickingDone(ctx context.Context, o domain.Order) (bool, error) {
	return v.fallback.PickingDone(ctx, o)
}

// OSID - identificador de la Orden de Salida de una orden de Nexus (estable: un
// reintento no crea otra OS).
func OSID(o domain.Order) string { return fmt.Sprintf("NX-%d", o.ID) }

type invasLine struct {
	Producto          string `json:"producto"`
	UnidadesOrdenadas string `json:"unidadesOrdenadas"`
	RefNbr            string `json:"refNbr,omitempty"`
	AsigParcial       string `json:"asigparcial"`
}

// AssignToWave carga la OS de la orden en Invas. Si Invas ya la tiene (409), se da
// por cargada: el trabajo se puede reintentar sin duplicarla.
func (v *Invas) AssignToWave(ctx context.Context, o domain.Order, waveID string) (string, error) {
	if len(o.Items) == 0 {
		return "", errors.New("la orden no tiene productos para cargar en Invas")
	}
	lines := make([]invasLine, 0, len(o.Items))
	for _, it := range o.Items {
		lines = append(lines, invasLine{Producto: it.SKU, UnidadesOrdenadas: strconv.Itoa(it.Quantity), RefNbr: o.ExternalRef, AsigParcial: "0"})
	}
	osID := OSID(o)
	body, _ := json.Marshal(map[string]any{
		"usuario": v.cfg.User, "password": v.cfg.Password,
		"os": map[string]any{
			"idOs": osID, "sitio": v.cfg.Site, "tipoOs": v.cfg.OSType, "medioEnvio": o.Courier,
			"fechaPactada": time.Now().Format("2006/01/02"), "cliente": fmt.Sprintf("NX%d", o.CompanyID),
			"nombreCliente": o.RecipientName, "telefonoCliente": o.RecipientPhone, "emailCliente": o.RecipientEmail,
			"direccionCliente": o.AddressLine, "ciudadCliente": o.Commune, "clienteComuna": o.Commune, "clienteRegion": o.RegionCode,
			"destino": o.ExternalRef, "prioridad": priority(o), "empresa": v.cfg.Company, "sitioDestino": v.cfg.Site,
			"checkPorAprobar": "0", "asignParcial": "0", "ola": waveID, "listaTipoInsumo": lines,
		},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, v.cfg.BaseURL+"/api/invas/rest/os/upload", bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := v.cfg.HTTP.Do(req)
	if err != nil {
		return "", fmt.Errorf("Invas no responde: %w", errors.Unwrap(err))
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	var out struct {
		Error   string `json:"error"`
		Mensaje string `json:"mensaje"`
	}
	_ = json.Unmarshal(raw, &out)
	switch {
	case res.StatusCode == http.StatusConflict:
		v.log.Info("la OS ya estaba cargada en Invas", "order_id", o.ID, "os", osID)
		return osID, nil
	case res.StatusCode == http.StatusUnauthorized:
		return "", errors.New("Invas rechazó el usuario o la contraseña (revisa INVAS_USER e INVAS_PASSWORD)")
	case res.StatusCode >= 300:
		return "", fmt.Errorf("Invas respondió HTTP %d: %s", res.StatusCode, out.Mensaje)
	case out.Error != "" && out.Error != "0":
		return "", fmt.Errorf("Invas no cargó la OS: %s", out.Mensaje)
	}
	v.log.Info("OS cargada en Invas", "order_id", o.ID, "os", osID, "wave", waveID)
	return osID, nil
}

func priority(o domain.Order) string {
	if o.Priority {
		return "1"
	}
	return "2"
}
