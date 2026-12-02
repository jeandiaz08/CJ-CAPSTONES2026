package likeq

import "testing"

func TestEscape(t *testing.T) {
	for in, want := range map[string]string{
		"acme":       "acme",
		"100%":       `100\%`,
		"SKU_1":      `SKU\_1`,
		`C:\ruta`:    `C:\\ruta`,
		`%_\`:        `\%\_\\`,
		"Ñuñoa café": "Ñuñoa café",
	} {
		if got := Escape(in); got != want {
			t.Errorf("Escape(%q) = %q, se esperaba %q", in, got, want)
		}
	}
}
