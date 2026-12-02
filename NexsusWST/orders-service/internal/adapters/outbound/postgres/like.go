package postgres

// likeText(p) devuelve el parámetro p escapado para ir dentro de un patrón LIKE/ILIKE:
// «%», «_» y «\» del usuario se buscan tal cual en vez de actuar como comodines
// (QA-07 IC-04). Se escapa en SQL para que el mismo parámetro siga sirviendo en
// las comparaciones exactas de la misma condición (n° de orden, seguimiento).
func likeText(p string) string {
	return `replace(replace(replace(` + p + `::text, '\', '\\'), '%', '\%'), '_', '\_')`
}
