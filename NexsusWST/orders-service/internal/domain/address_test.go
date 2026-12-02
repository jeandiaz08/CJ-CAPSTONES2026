package domain

import (
	"strings"
	"testing"
)

// DEF-PLN-040 (ING_20): largo máximo de «Calle y número».
func TestAddressLineMax(t *testing.T) {
	addr := func(n int) string { return "Ñuñoa 1234 " + strings.Repeat("á", n-11) } // n caracteres, más bytes
	hasError := func(err error) bool {
		return err != nil && strings.Contains(err.Error(), "addressLine: máximo 200 caracteres")
	}
	for _, tc := range []struct {
		source string
		n      int
		reject bool
	}{
		{"manual", 20, false}, {"manual", 200, false}, {"manual", 201, true}, {"manual", 1005, true},
		{"bulk", 200, false}, {"bulk", 201, true},
		{"webhook", 201, false}, {"webhook", 1005, false}, // los canales no cambian
	} {
		d := validDraft()
		d.AddressLine = addr(tc.n)
		o, err := NewOrder(d, tc.source)
		if hasError(err) != tc.reject || (err == nil) == tc.reject {
			t.Errorf("%s %d: %v", tc.source, tc.n, err)
		}
		if err == nil && o.AddressLine != addr(tc.n) {
			t.Errorf("%s %d: la dirección cambió", tc.source, tc.n)
		}
	}
	d := validDraft()
	d.DispatchType, d.AddressLine = "retiro_oficina", addr(201)
	if _, err := NewOrder(d, "manual"); !hasError(err) {
		t.Errorf("retiro en oficina: %v", err)
	}

	// Una orden de canal con dirección larga se puede editar mientras no se cambie la dirección.
	d = validDraft()
	d.AddressLine = addr(300)
	o, err := NewOrder(d, "webhook")
	if err != nil {
		t.Fatal(err)
	}
	notes, long, ok := "nota", addr(201), addr(200)
	if _, _, err := o.ApplyChanges(Changes{CustomerNotes: &notes}); err != nil {
		t.Errorf("otro campo: %v", err)
	}
	same := o.Destination
	same.RecipientName = "Otra persona"
	if _, _, err := o.ApplyChanges(Changes{Destination: &same}); err != nil {
		t.Errorf("destino con la misma dirección: %v", err)
	}
	o.Status, o.PrevStatus = StatusIncident, StatusValidated
	if _, _, err := o.ApplyCorrections(Corrections{AddressLine: &long}); !hasError(err) {
		t.Errorf("corrección de 201: %v", err)
	}
	if _, _, err := o.ApplyCorrections(Corrections{AddressLine: &ok}); err != nil {
		t.Errorf("corrección de 200: %v", err)
	}
}
