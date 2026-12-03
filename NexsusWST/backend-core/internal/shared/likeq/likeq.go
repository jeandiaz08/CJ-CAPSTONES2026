// Package likeq escapa el texto de búsqueda para usarlo dentro de un patrón
// LIKE/ILIKE (QA-07 IC-04): «%», «_» y «\» del usuario se buscan tal cual en vez
// de actuar como comodines («%» devolvía todo; «_» calzaba con cualquier letra).
package likeq

import "strings"

var escaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// Escape devuelve s listo para '%' || $n || '%'.
func Escape(s string) string { return escaper.Replace(s) }
