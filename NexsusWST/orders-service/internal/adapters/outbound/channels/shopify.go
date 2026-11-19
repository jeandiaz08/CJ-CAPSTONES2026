package channels

import (
	"context"
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/nexuswst/orders-service/internal/domain"
	"github.com/nexuswst/orders-service/internal/ports"
)

type shopifyAddress struct {
	Name         string `json:"name"`
	FirstName    string `json:"first_name"`
	LastName     string `json:"last_name"`
	Address1     string `json:"address1"`
	Address2     string `json:"address2"`
	City         string `json:"city"`
	Province     string `json:"province"`
	ProvinceCode string `json:"province_code"`
	Phone        string `json:"phone"`
}

type shopifyOrder struct {
	ID              int64  `json:"id"`
	OrderNumber     int64  `json:"order_number"`
	Name            string `json:"name"`
	FinancialStatus string `json:"financial_status"`
	Note            string `json:"note"`
	Customer        struct {
		FirstName string `json:"first_name"`
		LastName  string `json:"last_name"`
		Email     string `json:"email"`
		Phone     string `json:"phone"`
	} `json:"customer"`
	ShippingAddress *shopifyAddress `json:"shipping_address"`
	LineItems       []struct {
		SKU      string `json:"sku"`
		Quantity int    `json:"quantity"`
	} `json:"line_items"`
}

// Códigos de región de Nexus (romanos y RM). Otro valor de province_code se ignora.
var reRegion = regexp.MustCompile(`^(RM|[IVX]{1,4})$`)

func (p *Poller) shopify(ctx context.Context, token string) ([]ports.PolledOrder, error) {
	q := url.Values{"status": {"any"}, "financial_status": {"paid"}, "limit": {"250"}}
	u := fmt.Sprintf("%s/admin/api/%s/orders.json?%s", p.cfg.ShopifyURL, p.cfg.ShopifyAPIVersion, q.Encode())
	var res struct {
		Orders []shopifyOrder `json:"orders"`
	}
	if err := p.getJSON(ctx, u, map[string]string{"X-Shopify-Access-Token": token}, &res); err != nil {
		return nil, err
	}
	out := make([]ports.PolledOrder, 0, len(res.Orders))
	for _, o := range res.Orders {
		if o.ID == 0 || (o.FinancialStatus != "" && o.FinancialStatus != "paid") {
			continue
		}
		out = append(out, ports.PolledOrder{ExternalID: strconv.FormatInt(o.ID, 10), Draft: shopifyDraft(o)})
	}
	return out, nil
}

func shopifyDraft(o shopifyOrder) domain.Draft {
	a := shopifyAddress{}
	if o.ShippingAddress != nil {
		a = *o.ShippingAddress
	}
	d := domain.Draft{
		// La referencia es el id del canal: el número visible (#1001) se repite entre tiendas.
		ExternalRef: strconv.FormatInt(o.ID, 10),
		Destination: domain.Destination{
			RecipientName: truncate(firstNonEmpty(a.Name, joinNonEmpty(" ", a.FirstName, a.LastName),
				joinNonEmpty(" ", o.Customer.FirstName, o.Customer.LastName)), 120),
			RecipientPhone: firstNonEmpty(a.Phone, o.Customer.Phone),
			RecipientEmail: o.Customer.Email,
			AddressLine:    joinNonEmpty(" ", a.Address1, a.Address2),
			Commune:        a.City,
		},
		DispatchType:  "domicilio",
		CustomerNotes: truncate(joinNonEmpty(" · ", "Shopify "+firstNonEmpty(o.Name, "#"+strconv.FormatInt(o.OrderNumber, 10)), o.Note), 500),
	}
	if rc := strings.ToUpper(strings.TrimSpace(a.ProvinceCode)); reRegion.MatchString(rc) {
		d.RegionCode = rc
	}
	for _, li := range o.LineItems {
		if li.Quantity > 0 {
			d.Items = append(d.Items, domain.Item{SKU: strings.TrimSpace(li.SKU), Quantity: li.Quantity})
		}
	}
	return d
}
