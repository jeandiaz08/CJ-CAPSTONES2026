package courier

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/nexuswst/orders-service/internal/domain"
	"github.com/nexuswst/orders-service/internal/ports"
)

// BlueExpress - emisión de envíos por API (API Mock de Ismael, 10-11-2026):
//
//	POST {base}/cmkin/customer/corp/emission/v1/emission
//	Authorization: Bearer {token} · x-api-key: {clave}   (credenciales globales de WeStorage)
//
// Devuelve el número de seguimiento y, si el courier la entrega, la etiqueta
// (labels.contenido, en base64). Si no viene etiqueta, Nexus arma una con el
// seguimiento real. El mismo envío pedido de nuevo devuelve el mismo seguimiento.
type BlueExpressConfig struct {
	BaseURL       string
	AccessToken   string
	APIKey        string
	ClientAccount string // cuenta corriente de WeStorage en Blue Express
	CompanyID     int
	UserName      string
	// Datos fijos del retiro (bodega de WeStorage) y del servicio.
	PickupAddress, PickupDistrictID, PickupAgencyID string
	PickupStateID                                   int
	PickupContact, PickupEmail, PickupPhone         string
	ServiceType                                     string
	// Destino: Blue Express exige el código de comuna (districtId) también en la
	// entrega. Districts mapea comuna → código («Santiago=STG,Providencia=PRO»); si
	// la comuna no está, va DropoffDistrictID y, sin él, el de la bodega de retiro.
	Districts                          map[string]string
	DropoffDistrictID, DropoffAgencyID string
	HTTP                               *http.Client
}

// ParseDistricts lee «Comuna=CODIGO,Otra comuna=COD2» (BLUEXPRESS_DISTRICTS).
func ParseDistricts(s string) map[string]string {
	out := map[string]string{}
	for _, part := range strings.Split(s, ",") {
		k, v, ok := strings.Cut(part, "=")
		if k, v = normCommune(k), strings.TrimSpace(v); ok && k != "" && v != "" {
			out[k] = v
		}
	}
	return out
}

func normCommune(s string) string {
	r := strings.NewReplacer("á", "a", "é", "e", "í", "i", "ó", "o", "ú", "u", "ñ", "n", "ü", "u")
	return r.Replace(strings.ToLower(strings.TrimSpace(s)))
}

// dropoffDistrict - código de comuna y agencia para la entrega.
func (b *BlueExpress) dropoffDistrict(commune string) (string, string) {
	agency := firstNonEmpty(b.cfg.DropoffAgencyID, b.cfg.PickupAgencyID)
	if code, ok := b.cfg.Districts[normCommune(commune)]; ok {
		return code, agency
	}
	return firstNonEmpty(b.cfg.DropoffDistrictID, b.cfg.PickupDistrictID), agency
}

func firstNonEmpty(v ...string) string {
	for _, s := range v {
		if strings.TrimSpace(s) != "" {
			return strings.TrimSpace(s)
		}
	}
	return ""
}

type BlueExpress struct{ cfg BlueExpressConfig }

var _ ports.CourierGateway = (*BlueExpress)(nil)

func NewBlueExpress(cfg BlueExpressConfig) *BlueExpress {
	cfg.BaseURL = strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	if cfg.HTTP == nil {
		cfg.HTTP = &http.Client{Timeout: 20 * time.Second}
	}
	if cfg.ServiceType == "" {
		cfg.ServiceType = "PY"
	}
	return &BlueExpress{cfg: cfg}
}

// Configured: hay URL y credenciales.
func (b *BlueExpress) Configured() bool {
	return b.cfg.BaseURL != "" && b.cfg.AccessToken != "" && b.cfg.APIKey != ""
}

type bxLocation struct {
	StateID      int     `json:"stateId"`
	DistrictID   string  `json:"districtId"`
	AgencyID     string  `json:"agencyId"`
	Address      string  `json:"address"`
	StateName    *string `json:"stateName"`
	DistrictName string  `json:"districtName"`
}
type bxContact struct {
	Fullname string `json:"fullname"`
	Email    string `json:"email"`
	Phone    string `json:"phone"`
}
type bxPackage struct {
	WeightUnit string  `json:"weightUnit"`
	LengthUnit string  `json:"lengthUnit"`
	Weight     float64 `json:"weight"`
	Length     float64 `json:"length"`
	Width      float64 `json:"width"`
	Height     float64 `json:"height"`
	Quantity   int     `json:"quantity"`
}

func (b *BlueExpress) emission(o domain.Order, packages []domain.Package) map[string]any {
	ref := o.ExternalRef
	if ref == "" {
		ref = fmt.Sprintf("NX-%d", o.ID)
	}
	pk := make([]bxPackage, 0, len(packages))
	for _, p := range packages {
		pk = append(pk, bxPackage{WeightUnit: "KG", LengthUnit: "CM", Weight: orDefault(p.WeightKg, 1),
			Length: orDefault(p.LengthCm, 20), Width: orDefault(p.WidthCm, 20), Height: orDefault(p.HeightCm, 20), Quantity: 1})
	}
	if len(pk) == 0 {
		pk = append(pk, bxPackage{WeightUnit: "KG", LengthUnit: "CM", Weight: 1, Length: 20, Width: 20, Height: 20, Quantity: 1})
	}
	district, agency := b.dropoffDistrict(o.Commune)
	var tracking *string
	if o.CourierCode != "" {
		tracking = &o.CourierCode // reintento: se pide el mismo envío
	}
	return map[string]any{
		"printFormatCode": 3, "trackingNumber": tracking, "references": []string{ref},
		"serviceType": b.cfg.ServiceType, "productType": "P", "productCategory": "PAQU", "currency": "CLP",
		"shipmentCost": 0, "extendedClaim": false, "companyId": b.cfg.CompanyID, "userName": b.cfg.UserName,
		"clientPromiseDate": time.Now().UTC().Format(time.RFC3339), "clientIdentifier": fmt.Sprint(o.CompanyID),
		"pickup": map[string]any{
			"location": bxLocation{StateID: b.cfg.PickupStateID, DistrictID: b.cfg.PickupDistrictID, AgencyID: b.cfg.PickupAgencyID, Address: b.cfg.PickupAddress},
			"contact":  bxContact{Fullname: b.cfg.PickupContact, Email: b.cfg.PickupEmail, Phone: b.cfg.PickupPhone},
		},
		"dropoff": map[string]any{
			"contact": bxContact{Fullname: o.RecipientName, Email: o.RecipientEmail, Phone: o.RecipientPhone},
			"location": bxLocation{StateID: b.cfg.PickupStateID, DistrictID: district, AgencyID: agency,
				Address: strings.TrimSpace(o.AddressLine + ", " + o.Commune), DistrictName: o.Commune},
		},
		"packages": pk, "comments": nilIfEmpty(o.CustomerNotes), "clientAccount": b.cfg.ClientAccount, "parameters": nil,
	}
}

// Label emite el envío en Blue Express y devuelve la etiqueta y el seguimiento.
func (b *BlueExpress) Label(ctx context.Context, o domain.Order, packages []domain.Package, attempt int) ([]byte, string, error) {
	body, _ := json.Marshal(b.emission(o, packages))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, b.cfg.BaseURL+"/cmkin/customer/corp/emission/v1/emission", bytes.NewReader(body))
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+b.cfg.AccessToken)
	req.Header.Set("x-api-key", b.cfg.APIKey)
	res, err := b.cfg.HTTP.Do(req)
	if err != nil {
		return nil, "", fmt.Errorf("Blue Express no responde: %w", errors.Unwrap(err))
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 16<<20))
	if res.StatusCode == http.StatusUnauthorized || res.StatusCode == http.StatusForbidden {
		return nil, "", errors.New("Blue Express rechazó las credenciales (revisa BLUEXPRESS_ACCESS_TOKEN y BLUEXPRESS_API_KEY)")
	}
	if res.StatusCode >= 300 {
		var pd struct {
			Title  string `json:"title"`
			Detail string `json:"detail"`
		}
		_ = json.Unmarshal(raw, &pd)
		return nil, "", fmt.Errorf("Blue Express respondió HTTP %d: %s", res.StatusCode, strings.TrimSpace(pd.Title+" "+pd.Detail))
	}
	var out struct {
		TrackingNumber string `json:"trackingNumber"`
		Labels         struct {
			Contenido string `json:"contenido"`
		} `json:"labels"`
	}
	if err := json.Unmarshal(raw, &out); err != nil || out.TrackingNumber == "" {
		return nil, "", errors.New("Blue Express no entregó número de seguimiento")
	}
	if pdf, err := base64.StdEncoding.DecodeString(strings.TrimSpace(out.Labels.Contenido)); err == nil && bytes.HasPrefix(pdf, []byte("%PDF")) {
		return pdf, out.TrackingNumber, nil
	}
	// Sin etiqueta del courier: Nexus arma la etiqueta con el seguimiento real.
	return labelPDF(o, packages, out.TrackingNumber, "BLUE EXPRESS - Etiqueta generada por NexusWST"), out.TrackingNumber, nil
}

func orDefault(v *float64, d float64) float64 {
	if v == nil || *v <= 0 {
		return d
	}
	return *v
}

func nilIfEmpty(s string) *string {
	if strings.TrimSpace(s) == "" {
		return nil
	}
	return &s
}

// Router - elige el adaptador según el courier de la orden (PA-03 Estrategia);
// los couriers sin adaptador real usan el simulado.
type Router struct {
	byCourier map[string]ports.CourierGateway
	fallback  ports.CourierGateway
}

func NewRouter(fallback ports.CourierGateway) *Router {
	return &Router{byCourier: map[string]ports.CourierGateway{}, fallback: fallback}
}

func (r *Router) Use(courier string, g ports.CourierGateway) { r.byCourier[courier] = g }

func (r *Router) Label(ctx context.Context, o domain.Order, packages []domain.Package, attempt int) ([]byte, string, error) {
	if g, ok := r.byCourier[o.Courier]; ok {
		return g.Label(ctx, o, packages, attempt)
	}
	return r.fallback.Label(ctx, o, packages, attempt)
}
