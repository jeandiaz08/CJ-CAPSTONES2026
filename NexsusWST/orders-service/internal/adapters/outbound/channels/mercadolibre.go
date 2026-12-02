package channels

import (
	"context"
	"fmt"
	"net/url"
	"strconv"
	"strings"

	"github.com/nexuswst/orders-service/internal/domain"
	"github.com/nexuswst/orders-service/internal/ports"
)

type mlResult struct {
	ID     int64 `json:"id"`
	Config struct {
		Items []struct {
			SellerSKU string `json:"seller_sku"`
			Quantity  int    `json:"quantity"`
		} `json:"items"`
	} `json:"config"`
	Orders []struct {
		ID int64 `json:"id"`
	} `json:"orders"`
	Shipment *struct {
		ID int64 `json:"id"`
	} `json:"shipment"`
}

type mlNamed struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type mlShipment struct {
	ID             int64  `json:"id"`
	TrackingNumber string `json:"tracking_number"`
	Destination    struct {
		ReceiverName    string `json:"receiver_name"`
		ReceiverPhone   string `json:"receiver_phone"`
		ShippingAddress struct {
			AddressLine  string   `json:"address_line"`
			StreetName   string   `json:"street_name"`
			StreetNumber string   `json:"street_number"`
			Comment      string   `json:"comment"`
			City         *mlNamed `json:"city"`
			Neighborhood *mlNamed `json:"neighborhood"`
			State        *mlNamed `json:"state"`
		} `json:"shipping_address"`
	} `json:"destination"`
}

const mlPageSize = 50
const mlMaxPages = 20 // 1.000 órdenes por consulta como máximo

func (p *Poller) mercadoLibre(ctx context.Context, token string) ([]ports.PolledOrder, error) {
	auth := map[string]string{"Authorization": "Bearer " + token}
	var out []ports.PolledOrder
	for page := 0; page < mlMaxPages; page++ {
		q := url.Values{"status": {"paid"}, "offset": {strconv.Itoa(page * mlPageSize)}, "limit": {strconv.Itoa(mlPageSize)}}
		var res struct {
			Paging struct {
				Total int `json:"total"`
			} `json:"paging"`
			Results []mlResult `json:"results"`
		}
		if err := p.getJSON(ctx, p.cfg.MercadoLibreURL+"/marketplace/orders/search?"+q.Encode(), auth, &res); err != nil {
			return nil, err
		}
		for _, r := range res.Results {
			po, ok, err := p.mlOrder(ctx, auth, r)
			if err != nil {
				return nil, err
			}
			if ok {
				out = append(out, po)
			}
		}
		if len(res.Results) < mlPageSize || (page+1)*mlPageSize >= res.Paging.Total {
			break
		}
	}
	return out, nil
}

// mlOrder - una orden de Nexus por paquete. El id que se usa es results[].orders[].id
// (así lo indica el contrato); un paquete con varias órdenes usa el id del paquete.
func (p *Poller) mlOrder(ctx context.Context, auth map[string]string, r mlResult) (ports.PolledOrder, bool, error) {
	var ref string
	switch {
	case len(r.Orders) == 1 && r.Orders[0].ID != 0:
		ref = strconv.FormatInt(r.Orders[0].ID, 10)
	case r.ID != 0:
		ref = "PACK-" + strconv.FormatInt(r.ID, 10)
	default:
		return ports.PolledOrder{}, false, nil
	}
	d := domain.Draft{ExternalRef: ref, DispatchType: "domicilio", Courier: "mercadoenvios"}
	for _, it := range r.Config.Items {
		if it.Quantity > 0 {
			d.Items = append(d.Items, domain.Item{SKU: strings.TrimSpace(it.SellerSKU), Quantity: it.Quantity})
		}
	}
	if r.Shipment != nil && r.Shipment.ID != 0 {
		var sh mlShipment
		h := map[string]string{"x-format-new": "true"}
		for k, v := range auth {
			h[k] = v
		}
		if err := p.getJSON(ctx, fmt.Sprintf("%s/marketplace/shipments/%d", p.cfg.MercadoLibreURL, r.Shipment.ID), h, &sh); err != nil {
			return ports.PolledOrder{}, false, fmt.Errorf("despacho %d de la orden %s: %w", r.Shipment.ID, ref, err)
		}
		a := sh.Destination.ShippingAddress
		d.RecipientName = truncate(sh.Destination.ReceiverName, 120)
		d.RecipientPhone = sh.Destination.ReceiverPhone
		d.AddressLine = firstNonEmpty(a.AddressLine, joinNonEmpty(" ", a.StreetName, a.StreetNumber))
		if a.City != nil {
			d.Commune = a.City.Name
		}
		if d.Commune == "" && a.Neighborhood != nil {
			d.Commune = a.Neighborhood.Name
		}
		notes := []string{"Mercado Libre envío " + strconv.FormatInt(r.Shipment.ID, 10)}
		if sh.TrackingNumber != "" {
			notes = append(notes, "seguimiento "+sh.TrackingNumber)
		}
		d.CustomerNotes = truncate(joinNonEmpty(" · ", append(notes, a.Comment)...), 500)
	}
	return ports.PolledOrder{ExternalID: ref, Draft: d}, true, nil
}
