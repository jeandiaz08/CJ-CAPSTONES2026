// Package channels - consulta de órdenes pagadas de los canales con el token del
// cliente (PA-01 Adaptador, PA-03 Estrategia: uno por proveedor).
//
// Contrato: API Mock de Integraciones de WeStorage (Ismael, 10-11-2026), que
// conserva las rutas, cabeceras y estructuras de cada proveedor:
//   - Shopify:       GET {base}/admin/api/{versión}/orders.json  (X-Shopify-Access-Token)
//   - Mercado Libre: GET {base}/marketplace/orders/search         (Authorization: Bearer)
//     y el despacho de cada una en GET {base}/marketplace/shipments/{id}
//
// Solo lectura (DAS §5.4): Nexus nunca escribe en el canal.
package channels

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/nexuswst/orders-service/internal/ports"
)

// Config - URL base de cada canal (sin «/» al final). Vacía = canal sin consulta.
type Config struct {
	ShopifyURL        string
	ShopifyAPIVersion string // p. ej. 2026-10
	MercadoLibreURL   string
	HTTP              *http.Client
}

type Poller struct {
	cfg  Config
	http *http.Client
}

var _ ports.ChannelPoller = (*Poller)(nil)

func New(cfg Config) *Poller {
	cfg.ShopifyURL = strings.TrimRight(strings.TrimSpace(cfg.ShopifyURL), "/")
	cfg.MercadoLibreURL = strings.TrimRight(strings.TrimSpace(cfg.MercadoLibreURL), "/")
	if cfg.ShopifyAPIVersion == "" {
		cfg.ShopifyAPIVersion = "2026-10"
	}
	c := cfg.HTTP
	if c == nil {
		c = &http.Client{Timeout: 20 * time.Second}
	}
	return &Poller{cfg: cfg, http: c}
}

func (p *Poller) Supports(provider string) bool {
	switch provider {
	case "shopify":
		return p.cfg.ShopifyURL != ""
	case "mercadolibre":
		return p.cfg.MercadoLibreURL != ""
	}
	return false
}

func (p *Poller) PollOrders(ctx context.Context, provider, token string) ([]ports.PolledOrder, error) {
	if strings.TrimSpace(token) == "" {
		return nil, errors.New("la conexión no tiene token de acceso")
	}
	switch provider {
	case "shopify":
		if p.cfg.ShopifyURL != "" {
			return p.shopify(ctx, token)
		}
	case "mercadolibre":
		if p.cfg.MercadoLibreURL != "" {
			return p.mercadoLibre(ctx, token)
		}
	}
	return nil, fmt.Errorf("el proveedor %s no tiene consulta configurada", provider)
}

// ErrUnauthorized - el canal rechazó el token (401/403). No sirve reintentar.
var ErrUnauthorized = errors.New("el canal rechazó el token de acceso")

// getJSON hace un GET y decodifica la respuesta; los errores no incluyen el token.
func (p *Poller) getJSON(ctx context.Context, rawURL string, headers map[string]string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := p.http.Do(req)
	if err != nil {
		var ue *url.Error
		if errors.As(err, &ue) {
			return fmt.Errorf("sin respuesta del canal: %v", ue.Err)
		}
		return err
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	switch {
	case res.StatusCode == http.StatusUnauthorized || res.StatusCode == http.StatusForbidden:
		return ErrUnauthorized
	case res.StatusCode == http.StatusTooManyRequests:
		return errors.New("el canal limitó las consultas (429); se reintenta en la próxima vuelta")
	case res.StatusCode >= 300:
		return fmt.Errorf("el canal respondió HTTP %d: %s", res.StatusCode, short(body))
	}
	if err := json.Unmarshal(body, out); err != nil {
		return fmt.Errorf("respuesta del canal no es JSON válido: %v", err)
	}
	return nil
}

func short(b []byte) string {
	s := strings.Join(strings.Fields(string(b)), " ")
	if len(s) > 200 {
		s = s[:200] + "…"
	}
	return s
}

func joinNonEmpty(sep string, parts ...string) string {
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return strings.Join(out, sep)
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v = strings.TrimSpace(v); v != "" {
			return v
		}
	}
	return ""
}

func truncate(s string, n int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) > n {
		return string(r[:n])
	}
	return string(r)
}
